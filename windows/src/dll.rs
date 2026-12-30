//! Loads Windows system DLLs strictly from System32 and restricts the process DLL search order.

#[cfg(any(windows, test))]
fn is_valid_dll_name(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains(['\\', '/', ':', '\0'])
}

#[cfg(any(windows, test))]
fn join_system_dll(dir: &[u16], name: &str) -> Option<Vec<u16>> {
    if dir.is_empty() || !is_valid_dll_name(name) {
        return None;
    }
    let mut path = Vec::with_capacity(dir.len() + 1 + name.len() + 1);
    path.extend_from_slice(dir);
    if path.last() != Some(&(b'\\' as u16)) {
        path.push(b'\\' as u16);
    }
    path.extend(name.encode_utf16());
    path.push(0);
    Some(path)
}

#[cfg(windows)]
mod win {
    use super::{is_valid_dll_name, join_system_dll};
    use std::mem::transmute;
    use windows_sys::Win32::{
        Foundation::{GetLastError, BOOL, ERROR_INVALID_PARAMETER, HMODULE},
        System::{
            LibraryLoader::{
                GetModuleHandleW, GetProcAddress, LoadLibraryExW, SetDllDirectoryW,
                LOAD_LIBRARY_FLAGS, LOAD_LIBRARY_SEARCH_SYSTEM32, LOAD_WITH_ALTERED_SEARCH_PATH,
            },
            SystemInformation::GetSystemDirectoryW,
        },
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    fn system_dir() -> Option<Vec<u16>> {
        let mut buf = vec![0u16; 260];
        for _ in 0..2 {
            let n = unsafe { GetSystemDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
            if n == 0 {
                return None;
            }
            if n < buf.len() {
                buf.truncate(n);
                return Some(buf);
            }
            buf.resize(n + 1, 0);
        }
        None
    }

    /// Locks down the process default DLL search order to System32, falling back to removing the
    /// current working directory on unpatched Windows 7 installations without KB2533623.
    pub unsafe fn lock_search() {
        let k32 = GetModuleHandleW(wide("kernel32.dll").as_ptr());
        if k32 != 0 {
            if let Some(f) = GetProcAddress(k32, b"SetDefaultDllDirectories\0".as_ptr()) {
                let f: unsafe extern "system" fn(LOAD_LIBRARY_FLAGS) -> BOOL = transmute(f);
                if f(LOAD_LIBRARY_SEARCH_SYSTEM32) != 0 {
                    return;
                }
            }
        }
        SetDllDirectoryW([0u16].as_ptr());
    }

    /// Loads a Windows system DLL strictly from System32.
    pub unsafe fn system(name: &str) -> HMODULE {
        if !is_valid_dll_name(name) {
            return 0;
        }
        let w = wide(name);
        let m = LoadLibraryExW(w.as_ptr(), 0, LOAD_LIBRARY_SEARCH_SYSTEM32);
        if m != 0 || GetLastError() != ERROR_INVALID_PARAMETER {
            return m;
        }
        // Unpatched Windows 7 without KB2533623 does not support LOAD_LIBRARY_SEARCH_SYSTEM32.
        let Some(dir) = system_dir() else { return 0 };
        let Some(full) = join_system_dll(&dir, name) else { return 0 };
        LoadLibraryExW(full.as_ptr(), 0, LOAD_WITH_ALTERED_SEARCH_PATH)
    }

    /// Resolves a procedure from a Windows system DLL loaded strictly from System32.
    pub unsafe fn proc(dll: &str, name: &[u8]) -> Option<unsafe extern "system" fn() -> isize> {
        let m = system(dll);
        if m == 0 {
            None
        } else {
            GetProcAddress(m, name.as_ptr())
        }
    }
}

#[cfg(windows)]
pub use win::{lock_search, proc, system};

#[cfg(test)]
mod tests {
    use super::join_system_dll;
    use std::{fs, path::Path};

    fn utf16(s: &str) -> Vec<u16> {
        s.encode_utf16().collect()
    }

    #[test]
    fn joins_system32_path() {
        let joined = join_system_dll(&utf16(r"C:\Windows\System32"), "dwmapi.dll").unwrap();
        assert_eq!(joined, utf16(r"C:\Windows\System32\dwmapi.dll").into_iter().chain([0]).collect::<Vec<_>>());

        let joined_slash = join_system_dll(&utf16(r"C:\Windows\System32\"), "mfplat.dll").unwrap();
        assert_eq!(joined_slash, utf16(r"C:\Windows\System32\mfplat.dll").into_iter().chain([0]).collect::<Vec<_>>());
    }

    #[test]
    fn rejects_invalid_system_dll_names() {
        let dir = utf16(r"C:\Windows\System32");
        assert!(join_system_dll(&[], "dwmapi.dll").is_none());
        assert!(join_system_dll(&dir, "").is_none());
        assert!(join_system_dll(&dir, ".").is_none());
        assert!(join_system_dll(&dir, "..").is_none());
        assert!(join_system_dll(&dir, r"..\evil.dll").is_none());
        assert!(join_system_dll(&dir, "sub/evil.dll").is_none());
        assert!(join_system_dll(&dir, "C:evil.dll").is_none());
        assert!(join_system_dll(&dir, "dwmapi.dll\0extra").is_none());
    }

    fn collect_rs_files(dir: &Path, out: &mut Vec<std::path::PathBuf>) {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                collect_rs_files(&path, out);
            } else if path.extension().and_then(|e| e.to_str()) == Some("rs") {
                out.push(path);
            }
        }
    }

    #[test]
    fn no_bare_load_library_or_static_default_dll_dirs() {
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut files = Vec::new();
        collect_rs_files(&src, &mut files);
        assert!(!files.is_empty());

        for path in files {
            let raw = fs::read_to_string(&path).unwrap();
            let body = if path.file_name().and_then(|n| n.to_str()) == Some("dll.rs") {
                raw.split("#[cfg(test)]").next().unwrap_or(&raw)
            } else {
                &raw
            };
            for (idx, line) in body.lines().enumerate() {
                let code = line.split("//").next().unwrap_or("");
                assert!(
                    !code.contains("LoadLibraryA") && !code.contains("LoadLibraryW"),
                    "{}:{}: bare LoadLibraryA/LoadLibraryW is forbidden: {}",
                    path.display(),
                    idx + 1,
                    line.trim()
                );
                assert!(
                    !code.contains("SetDefaultDllDirectories("),
                    "{}:{}: SetDefaultDllDirectories must be resolved dynamically for Windows 7 compatibility: {}",
                    path.display(),
                    idx + 1,
                    line.trim()
                );
            }
        }
    }
}

// Builds the shared C++ core and, for Windows, the icon and manifest.
use std::{env, path::Path, process::Command};

/// Packs the files that travel inside the program, or it would be too large for the site to hand out.
fn pack(root: &Path) {
    let models = root.join("web/models");
    let out = env::var("OUT_DIR").unwrap();
    let wide = env::var("CARGO_CFG_TARGET_POINTER_WIDTH").unwrap() == "64";
    let library: [&str; 2] = if wide { ["pdf/x64.dll", "pdf/x64-old.dll"] } else { ["pdf/x86.dll", "pdf/x86-old.dll"] };
    for name in ["voice/frontend.json", "voice/en_lexicon.bin", "keys/vocab.json", "keys/config.json", "keys/lex_ne.tsv", "keys/direct_ne.tsv", "dict/words.tsv"].iter().chain(&library) {
        let data = std::fs::read(models.join(name)).expect(name);
        std::fs::write(Path::new(&out).join(name.replace('/', "-")), miniz_oxide::deflate::compress_to_vec(&data, 9)).unwrap();
        println!("cargo:rerun-if-changed={}", models.join(name).display());
    }
}

fn main() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
    let core = root.join("core");
    pack(&root);
    let target = env::var("TARGET").unwrap();
    let windows = target.contains("windows");
    let gcc = if target.starts_with("i686") { "i686-w64-mingw32" } else { "x86_64-w64-mingw32" };
    let setup = |cpp: bool| {
        let mut b = cc::Build::new();
        b.cpp(cpp).include(core.join("include")).include(core.join("src")).include(core.join("third_party")).include(core.join("third_party/quickjs")).include(&core)
            .opt_level(3).define("_GNU_SOURCE", None).define("NDEBUG", None).warnings(false).flag("-w").flag("-ffunction-sections").flag("-fdata-sections");
        if windows {
            // The posix flavour has std::thread
            b.compiler(format!("{gcc}-{}-posix", if cpp { "g++" } else { "gcc" }));
            b.define("_WIN32_WINNT", "0x0601");
            // Windows keeps the stack at 16 bytes and the assembler must not assume more
            b.flag("-Wa,-muse-unaligned-vector-move");
        }
        if target.starts_with("i686") { b.flag("-msse2").flag("-mfpmath=sse").flag("-mstackrealign"); }
        b
    };
    let mut cpp = setup(true);
    cpp.flag("-std=c++17");
    if windows { cpp.cpp_link_stdlib(None); }
    for f in ["core", "voice", "ear", "eye", "keys", "translate", "paper", "ending", "mind"] { cpp.file(core.join(format!("src/{f}.cpp"))); }
    cpp.compile("aangan_core");
    let mut c = setup(false);
    c.flag("-std=gnu11");
    for f in ["quickjs", "libregexp", "libunicode", "cutils", "libbf"] { c.file(core.join(format!("third_party/quickjs/{f}.c"))); }
    c.file(core.join("src/scripts.S"));
    c.compile("aangan_c");
    if windows {
        // Inside the program, so that it is one file that starts anywhere
        println!("cargo:rustc-link-arg=-Wl,-Bstatic");
        println!("cargo:rustc-link-lib=static:-bundle,+verbatim=libstdc++.a");
        println!("cargo:rustc-link-lib=static:-bundle,+verbatim=libwinpthread.a");
        for lib in ["libstdc++.a", "libwinpthread.a"] {
            let out = Command::new(format!("{gcc}-g++-posix")).arg(format!("-print-file-name={lib}")).output().expect("mingw g++");
            let p = String::from_utf8(out.stdout).unwrap();
            println!("cargo:rustc-link-search=native={}", Path::new(p.trim()).parent().unwrap().display());
        }
        let res = Path::new(&env::var("OUT_DIR").unwrap()).join("aangan.res.o");
        let ok = Command::new(format!("{gcc}-windres")).current_dir("res").args(["aangan.rc", "-O", "coff", "-o"]).arg(&res).status().expect("windres");
        assert!(ok.success());
        println!("cargo:rustc-link-arg-bins={}", res.display());
    }
    println!("cargo:rerun-if-changed={}", core.display());
    println!("cargo:rerun-if-changed=res");
    println!("cargo:rerun-if-changed=build.rs");
}

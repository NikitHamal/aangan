//! Packs are ZIP files whose entries are stored as they are, because pictures and sound are already small.
use std::io;

fn bad() -> io::Error { io::Error::new(io::ErrorKind::InvalidData, "not a pack") }

pub struct Zip { data: Vec<u8>, entries: Vec<(String, usize, usize)> }

impl Zip {
    pub fn read(data: Vec<u8>) -> io::Result<Zip> {
        let u16_at = |i: usize| data.get(i..i + 2).map(|b| u16::from_le_bytes([b[0], b[1]]) as usize).ok_or_else(bad);
        let u32_at = |i: usize| data.get(i..i + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize).ok_or_else(bad);
        let end = (0..=data.len().checked_sub(22).ok_or_else(bad)?).rev().take(65_558).find(|&i| data[i..].starts_with(b"PK\x05\x06")).ok_or_else(bad)?;
        let mut at = u32_at(end + 16)?;
        let mut entries = Vec::new();
        for _ in 0..u16_at(end + 10)? {
            if u32_at(at)? != 0x0201_4B50 { return Err(bad()) }
            let (method, size, name, extra, note, local) = (u16_at(at + 10)?, u32_at(at + 24)?, u16_at(at + 28)?, u16_at(at + 30)?, u16_at(at + 32)?, u32_at(at + 42)?);
            let title = String::from_utf8(data.get(at + 46..at + 46 + name).ok_or_else(bad)?.to_vec()).map_err(|_| bad())?;
            at += 46 + name + extra + note;
            if title.ends_with('/') { continue }
            if method != 0 { return Err(bad()) }
            let from = local.checked_add(30).ok_or_else(bad)? + u16_at(local + 26)? + u16_at(local + 28)?;
            if from.checked_add(size).ok_or_else(bad)? > data.len() { return Err(bad()) }
            entries.push((title, from, size));
        }
        Ok(Zip { data, entries })
    }
    pub fn get(&self, name: &str) -> Option<&[u8]> { self.entries.iter().find(|e| e.0 == name).map(|e| &self.data[e.1..e.1 + e.2]) }
    pub fn all(&self) -> impl Iterator<Item = (&str, &[u8])> { self.entries.iter().map(|e| (e.0.as_str(), &self.data[e.1..e.1 + e.2])) }
}

fn crc32(data: &[u8]) -> u32 {
    let mut table = [0u32; 256];
    for (i, t) in table.iter_mut().enumerate() { *t = (0..8).fold(i as u32, |c, _| if c & 1 == 1 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 }) }
    !data.iter().fold(!0u32, |c, b| table[((c ^ u32::from(*b)) & 255) as usize] ^ (c >> 8))
}

pub fn write(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let (mut out, mut list) = (Vec::new(), Vec::new());
    for (name, data) in entries {
        let at = out.len() as u32;
        // Version 2.0, UTF-8 names, stored, 1 January 1980
        let mut head = Vec::new();
        for v in [20u16, 0x0800, 0, 0, 33] { head.extend(v.to_le_bytes()) }
        for v in [crc32(data), data.len() as u32, data.len() as u32] { head.extend(v.to_le_bytes()) }
        head.extend((name.len() as u16).to_le_bytes());
        head.extend([0, 0]);
        out.extend(b"PK\x03\x04"); out.extend(&head); out.extend(name.as_bytes()); out.extend(data);
        list.extend(b"PK\x01\x02\x14\x00"); list.extend(&head); list.extend([0u8; 10]); list.extend(at.to_le_bytes()); list.extend(name.as_bytes());
    }
    let (at, n) = (out.len() as u32, entries.len() as u16);
    out.extend(&list);
    out.extend(b"PK\x05\x06\0\0\0\0"); out.extend(n.to_le_bytes()); out.extend(n.to_le_bytes()); out.extend((list.len() as u32).to_le_bytes()); out.extend(at.to_le_bytes()); out.extend([0, 0]);
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_what_it_writes() {
        let files = vec![("layer.json".to_string(), b"{}".to_vec()), ("p01.wav".to_string(), vec![7; 3000])];
        let z = super::Zip::read(super::write(&files)).unwrap();
        assert_eq!(z.all().map(|(n, d)| (n.to_string(), d.to_vec())).collect::<Vec<_>>(), files);
        assert_eq!(super::crc32(b"123456789"), 0xCBF4_3926);
        assert!(super::Zip::read(b"hello".to_vec()).is_err());
    }
}

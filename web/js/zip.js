// Packs are ZIP files whose entries are stored, not compressed: reading one is a table lookup.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = data => { let c = ~0; for (const b of data) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };

/** Map of name to bytes. Throws when the file is not a stored ZIP. */
export function unpack(buffer) {
  const v = new DataView(buffer), files = new Map(), text = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a pack');
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    if (v.getUint32(at, true) !== 0x02014b50 || v.getUint16(at + 10, true) !== 0) throw new Error('not a pack');
    const size = v.getUint32(at + 24, true), n = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
    const name = text.decode(new Uint8Array(buffer, at + 46, n));
    const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    files.set(name, new Uint8Array(buffer, from, size));
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}

/** The reverse: [[name, bytes]] to one stored ZIP. */
export function pack(entries) {
  const utf8 = new TextEncoder(), parts = [], table = [];
  let at = 0;
  for (const [name, data] of entries) {
    const n = utf8.encode(name), head = new DataView(new ArrayBuffer(30)), row = new DataView(new ArrayBuffer(46)), sum = crc(data);
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x800, true); head.setUint16(12, 33, true);
    row.setUint32(0, 0x02014b50, true); row.setUint16(4, 20, true); row.setUint16(6, 20, true); row.setUint16(8, 0x800, true); row.setUint16(14, 33, true);
    for (const [view, o] of [[head, 14], [row, 16]]) { view.setUint32(o, sum, true); view.setUint32(o + 4, data.length, true); view.setUint32(o + 8, data.length, true); view.setUint16(o + 12, n.length, true); }
    row.setUint32(42, at, true);
    parts.push(head, n, data); table.push(row, n);
    at += 30 + n.length + data.length;
  }
  const size = table.reduce((a, p) => a + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...table, end], { type: 'application/zip' });
}

const encoder = new TextEncoder();
const table = new Uint32Array(256);
for (let i = 0; i < table.length; i++) {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  table[i] = value;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function record(size, signature) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, signature, true);
  return { bytes, view };
}

export async function zipEntry(name, blob) {
  return { name, blob, crc: crc32(new Uint8Array(await blob.arrayBuffer())) };
}

export function makeZip(entries) {
  const files = [];
  const index = [];
  let offset = 0;
  let indexSize = 0;
  for (const { name, blob, crc } of entries) {
    const title = encoder.encode(name);
    const file = record(30, 0x04034b50);
    file.view.setUint16(4, 20, true);
    file.view.setUint16(6, 0x0800, true);
    file.view.setUint16(12, 33, true);
    file.view.setUint32(14, crc, true);
    file.view.setUint32(18, blob.size, true);
    file.view.setUint32(22, blob.size, true);
    file.view.setUint16(26, title.length, true);
    files.push(file.bytes, title, blob);

    const entry = record(46, 0x02014b50);
    entry.view.setUint16(4, 20, true);
    entry.view.setUint16(6, 20, true);
    entry.view.setUint16(8, 0x0800, true);
    entry.view.setUint16(14, 33, true);
    entry.view.setUint32(16, crc, true);
    entry.view.setUint32(20, blob.size, true);
    entry.view.setUint32(24, blob.size, true);
    entry.view.setUint16(28, title.length, true);
    entry.view.setUint32(42, offset, true);
    index.push(entry.bytes, title);
    indexSize += entry.bytes.length + title.length;
    offset += file.bytes.length + title.length + blob.size;
  }
  const end = record(22, 0x06054b50);
  end.view.setUint16(8, entries.length, true);
  end.view.setUint16(10, entries.length, true);
  end.view.setUint32(12, indexSize, true);
  end.view.setUint32(16, offset, true);
  return new Blob([...files, ...index, end.bytes], { type: "application/zip" });
}

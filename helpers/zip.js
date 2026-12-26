// Reads and writes ZIP files. Writing doesn't compress, as rooms are nearly all images, which already are.
let MAX = 256 * 1024 * 1024; // bytes unpacked, so that a small malicious file can't fill the memory

let TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});

function crc32(bytes) {
  let crc = -1;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ TABLE[(crc ^ bytes[i]) & 255];
  return ~crc >>> 0;
}

// files: [[path, Uint8Array or string], ...]
export function zip(files) {
  let now = new Date(), parts = [], list = [], at = 0;
  let time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  let date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let record = fields => {
    let out = new Uint8Array(fields.reduce((n, [size]) => n + size, 0)), view = new DataView(out.buffer), i = 0;
    for (let [size, n] of fields) {
      if (size === 2) view.setUint16(i, n, true);
      else view.setUint32(i, n, true);
      i += size;
    }
    return out;
  };
  for (let [path, bytes] of files) {
    if (typeof bytes === 'string') bytes = new TextEncoder().encode(bytes);
    let name = new TextEncoder().encode(path);
    // Version 2.0, UTF-8 names, not compressed
    let about = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc32(bytes)], [4, bytes.length], [4, bytes.length], [2, name.length], [2, 0]];
    let head = record([[4, 0x04034b50], ...about]);
    parts.push(head, name, bytes);
    list.push(record([[4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name);
    at += head.length + name.length + bytes.length;
  }
  let size = list.reduce((n, x) => n + x.length, 0);
  let end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]]);
  return new Blob([...parts, ...list, end], { type: 'application/zip' });
}

// Gives a Map of path to a function that unpacks that file, as a Uint8Array. Errors are for users to read.
export async function unzip(blob) {
  let bytes = new Uint8Array(await blob.arrayBuffer()), view = new DataView(bytes.buffer), left = MAX, files = new Map();
  let bad = () => { throw new Error("it isn't a ZIP file, or it's damaged"); };
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 22 - 65536 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) bad();
  try {
    let at = view.getUint32(end + 16, true);
    for (let n = view.getUint16(end + 10, true); n > 0; n--) {
      if (view.getUint32(at, true) !== 0x02014b50) bad();
      let u16 = i => view.getUint16(at + i, true), u32 = i => view.getUint32(at + i, true);
      let locked = u16(8) & 1, method = u16(10), crc = u32(16), packed = u32(20), size = u32(24), start = u32(42);
      let path = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + u16(28))).replaceAll('\\', '/');
      at += 46 + u16(28) + u16(30) + u16(32);
      if (path.endsWith('/')) continue;
      files.set(path, async () => {
        if (locked) throw new Error('it has a password');
        if (![0, 8].includes(method)) throw new Error("it's packed in a way that this page can't read");
        if ((left -= size) < 0) throw new Error("it's too big");
        if (start + 30 > bytes.length || view.getUint32(start, true) !== 0x04034b50) bad();
        let from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
        let data = bytes.subarray(from, from + packed);
        if (method === 8) data = await inflate(data, size).catch(bad);
        if (data.length !== size || crc32(data) !== crc) bad();
        return data;
      });
    }
  } catch (err) {
    if (err instanceof RangeError) bad(); // it points outside the file
    throw err;
  }
  return files;
}

async function inflate(data, size) {
  let out = new Uint8Array(size), at = 0;
  let reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  for (;;) {
    let { done, value } = await reader.read();
    if (done) return out.subarray(0, at);
    out.set(value, at); // throws if it's more than it said
    at += value.length;
  }
}

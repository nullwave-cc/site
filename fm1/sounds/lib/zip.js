// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// Zip files for .fm1pack, with nothing to install: zip() writes the entries stored (no compression; sounds are small),
// unzip() reads them back, stored or deflated (deflated ones through the platform's DecompressionStream, in browsers
// and in Node 18 and later). Names in UTF-8, CRC-32 as zlib's.

const enc = new TextEncoder(), dec = new TextDecoder();
const u16 = (v) => [v & 0xff, (v >>> 8) & 0xff];
const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
let table;
export function crc32(b) {
  if (!table) table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xffffffff;
  for (const x of b) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** [{ name, data: Uint8Array | string }] -> a zip */
export function zip(entries, when = new Date(1980, 0, 1)) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((Math.max(1980, when.getFullYear()) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts = [], central = [];
  let at = 0;
  for (const e of entries) {
    const n = enc.encode(e.name), data = typeof e.data === "string" ? enc.encode(e.data) : e.data, crc = crc32(data);
    const common = [...u16(0x0800), ...u16(0), ...u16(time), ...u16(date), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(n.length), ...u16(0)];
    const local = Uint8Array.from([...u32(0x04034b50), ...u16(10), ...common]);
    central.push(Uint8Array.from([...u32(0x02014b50), ...u16(10), ...u16(10), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(at)]), n);
    parts.push(local, n, data);
    at += local.length + n.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const end = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length), ...u32(size), ...u32(at), ...u16(0)]);
  const out = new Uint8Array(at + size + end.length);
  let k = 0;
  for (const p of [...parts, ...central, end]) { out.set(p, k); k += p.length; }
  return out;
}

async function inflate(b) {
  const s = new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** a zip -> [{ name, data }] (folders left out) */
export async function unzip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip (no end record)");
  const count = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("a zip with a broken directory");
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true);
    const xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith("/")) continue;
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), raw = b.subarray(start, start + csize);
    if (method === 0) out.push({ name, data: raw.slice() });
    else if (method === 8) out.push({ name, data: await inflate(raw) });
    else throw new Error(`${name}: compressed in a way this reader does not know (${method})`);
  }
  return out;
}

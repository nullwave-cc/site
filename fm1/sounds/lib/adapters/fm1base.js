// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// fm1-base's companion services, written from its public docs/COMPANION.md: the update's SysEx framing
//   F0 pack7(00 59 cmd len24 body ~sum8(body)) F7
// (pack7: the 8-bit bytes as a stream of 7-bit MIDI data bytes, low bits first; numbers little-endian), the
// capability query (0x60) and the files (0x61). Only the companion's requests are ever sent here: never an update.
import { crc32 } from "../zip.js";

export const CMD = { CAPS: 0x60, FILES: 0x61, PARAMS: 0x62 };
export const FILE_STATUS = ["ok", "busy (stop the FM-1 first)", "no such file", "not allowed", "out of range", "CRC-32 mismatch",
  "the flash refused", "out of order", "malformed", "unknown operation"];

export function pack7(data) {
  const out = [];
  let acc = 0, nb = 0;
  for (const x of data) {
    acc |= (x & 0xff) << nb; nb += 8;
    while (nb >= 7) { out.push(acc & 0x7f); acc >>= 7; nb -= 7; }
  }
  if (nb) out.push(acc & 0x7f);
  return out;
}

export function unpack7(s) {
  const out = [];
  let acc = 0, nb = 0;
  for (const x of s) {
    acc |= (x & 0x7f) << nb; nb += 7;
    while (nb >= 8) { out.push(acc & 0xff); acc >>= 8; nb -= 8; }
  }
  return Uint8Array.from(out);
}

const sum8 = (b) => { let s = 0; for (const x of b) s += x; return ~s & 0xff; };
const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
export const le = { u16, u32, i16: (v) => u16(v & 0xffff), i32: (v) => u32(v >>> 0) };

/** a companion request: F0 pack7(00 59 cmd len24 body ~sum8(body)) F7 */
export function frame(cmd, body) {
  const raw = [0x00, 0x59, cmd, body.length & 0xff, (body.length >> 8) & 0xff, (body.length >> 16) & 0xff, ...body, sum8(body)];
  return Uint8Array.from([0xf0, ...pack7(raw), 0xf7]);
}

/** a message -> { cmd, body } when it is a whole, checked companion frame, else null */
export function unframe(msg) {
  if (msg[0] !== 0xf0 || msg[msg.length - 1] !== 0xf7) return null;
  const u = unpack7(msg.subarray(1, msg.length - 1));
  if (u.length < 7 || u[0] !== 0x00 || u[1] !== 0x59) return null;
  const n = u[3] | (u[4] << 8) | (u[5] << 16);
  if (u.length < 7 + n) return null;
  const body = u.subarray(6, 6 + n);
  if (sum8(body) !== u[6 + n]) return null;
  return { cmd: u[2], body };
}

export class Reader {
  constructor(b, at = 0) { this.b = b; this.at = at; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  get left() { return this.b.length - this.at; }
  u8() { return this.b[this.at++]; }
  u16() { const x = this.v.getUint16(this.at, true); this.at += 2; return x; }
  i16() { const x = this.v.getInt16(this.at, true); this.at += 2; return x; }
  u32() { const x = this.v.getUint32(this.at, true); this.at += 4; return x; }
  i32() { const x = this.v.getInt32(this.at, true); this.at += 4; return x; }
  bytes(n) { const x = this.b.subarray(this.at, this.at + n); this.at += n; return x; }
  cstr() { let e = this.b.indexOf(0, this.at); if (e < 0) e = this.b.length; const s = new TextDecoder().decode(this.b.subarray(this.at, e)); this.at = e + 1; return s; }
}

/** the companion over a Link: ask(cmd, body, match?) -> the answer's body */
export class Companion {
  constructor(link) { this.link = link; }

  ask(cmd, body, ok = () => true, opts) {
    return this.link.request(frame(cmd, body), (m) => { const f = unframe(m); return f && f.cmd === cmd && ok(f.body) ? f.body : undefined; }, opts);
  }

  /** 0x60 -> { version, services, readChunk, writeChunk, files, params, identity, name, appVersion, extras: {k: v}, cmds } */
  async caps({ timeout = 600 } = {}) {
    const b = await this.ask(CMD.CAPS, [], () => true, { timeout });
    const r = new Reader(b);
    const out = { version: r.u8(), services: r.u32(), readChunk: r.u16(), writeChunk: r.u16(), files: r.u16(), params: r.u16() };
    out.identity = r.cstr(); out.name = r.cstr(); out.appVersion = r.cstr();
    out.extras = Object.fromEntries(r.cstr().split(";").filter(Boolean).map((kv) => { const i = kv.indexOf("="); return i < 0 ? [kv, ""] : [kv.slice(0, i), kv.slice(i + 1)]; }));
    out.cmds = {};
    if (out.version >= 2 && r.left >= 6) { r.bytes(4); r.u16(); r.cstr(); }
    if (out.version >= 3 && r.left >= 1) { const n = r.u8(); for (let i = 0; i < n && r.left >= 2; i++) out.cmds[r.u8()] = r.u8(); }
    return out;
  }

  fileOp(op, rest) {
    return this.ask(CMD.FILES, [op, ...rest], (b) => b[0] === op).then((b) => {
      const r = new Reader(b);
      r.u8();
      const status = r.u8(), index = r.u16();
      return { status, index, r };
    });
  }

  /** every file: [{ index, kind, flags, size, room, name }] */
  async files() {
    const out = [];
    for (let i = 0, count = 1; i < count; i++) {
      const { status, r } = await this.fileOp(0, u16(i));
      count = r.u16();
      if (status !== 0 || i >= count) break;
      out.push({ index: i, kind: r.u8(), flags: r.u8(), size: r.u32(), room: r.u32(), name: r.cstr() });
    }
    return out;
  }

  async read(index, size, chunk = 256) {
    const out = new Uint8Array(size);
    for (let at = 0; at < size;) {
      const { status, r } = await this.fileOp(1, [...u16(index), ...u32(at), ...u16(Math.min(chunk, size - at))]);
      if (status !== 0) throw new Error(`reading file ${index}: ${FILE_STATUS[status] ?? status}`);
      r.u32();
      const got = r.bytes(r.left);
      if (!got.length) break;
      out.set(got, at); at += got.length;
    }
    return out;
  }

  /** a whole file written: begin (size, CRC-32), data in order, commit (the device checks the CRC-32) */
  async write(index, data, chunk = 512) {
    let { status, r } = await this.fileOp(3, [...u16(index), ...u32(data.length), ...u32(crc32(data))]);
    if (status !== 0) throw new Error(`writing file ${index}: ${FILE_STATUS[status] ?? status}`);
    let next = r.u32();
    while (next < data.length) {
      ({ status, r } = await this.fileOp(4, [...u16(index), ...u32(next), ...data.subarray(next, next + chunk)]));
      if (status !== 0) throw new Error(`writing file ${index}: ${FILE_STATUS[status] ?? status}`);
      next = r.u32();
    }
    ({ status } = await this.fileOp(5, u16(index)));
    if (status !== 0) throw new Error(`writing file ${index}: ${FILE_STATUS[status] ?? status}`);
  }
}

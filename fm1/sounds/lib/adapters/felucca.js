// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// Felucca (and firmwares that speak its editor protocol), written in our own words from Felucca's public
// web/EDITOR_PROTOCOL.md: no code of Felucca's (GPL-3.0) is used. Requests are F0 7D 46 4C <cmd> <args> F7, each
// answered with the same header and cmd; values are v14 (two 7-bit bytes, LSB first, value + 8192); strings end with 0.
//
//   detect(link)        INFO: the firmware's version, engines, P_COUNT and P_E0
//   backup(link)        every used user preset (UP_LIST, UP_GET) as a sound with a native.felucca block (exact)
//   load(link, plan)    each sound's native.felucca block written to a user preset slot (UP_PUT)
// Only cmds 1 (INFO), 16 (UP_LIST), 17 (UP_GET) and 18 (UP_PUT) are ever sent.
//
// Not yet tried on a real Felucca: the page keeps it behind ?labs=1 until it is.

export const ID = "felucca";
export const CMD = { INFO: 1, UP_LIST: 16, UP_GET: 17, UP_PUT: 18 };
export const SLOTS = 32;
const HEAD = [0xf0, 0x7d, 0x46, 0x4c];
// a user preset's category (1.2) -> the standard's, and back
const CATS = [null, "bass", "lead", "pad", "pluck", "keys", "drums", "fx", "other"];

export class FeluccaError extends Error {}

export const v14 = (v) => { const x = Math.max(0, Math.min(16383, Math.round(v) + 8192)); return [x & 0x7f, x >> 7]; };
export const req = (cmd, args = []) => Uint8Array.from([...HEAD, cmd, ...args, 0xf7]);
const str = (s) => [...Array.from(String(s), (c) => c.charCodeAt(0) & 0x7f), 0];

class R {
  constructor(b) { this.b = b; this.at = 5; }
  get left() { return this.b.length - 1 - this.at; }
  u7() { return this.b[this.at++]; }
  v14() { const lo = this.b[this.at++], hi = this.b[this.at++]; return (lo | (hi << 7)) - 8192; }
  s() { let e = this.b.indexOf(0, this.at); if (e < 0 || e >= this.b.length - 1) e = this.b.length - 1; const x = String.fromCharCode(...this.b.subarray(this.at, e)); this.at = e + 1; return x; }
}
const reply = (cmd) => (m) => (m.length > 5 && m[1] === 0x7d && m[2] === 0x46 && m[3] === 0x4c && m[4] === cmd && m.at(-1) === 0xf7 ? m : undefined);

/** INFO's answer -> { version, engines, pCount, gCount, nStep, pE0, tracks, tags: { 0x41: [...] } } */
export function parseInfo(m) {
  const r = new R(m);
  const out = { version: r.s() };
  const nEngines = r.u7();
  Object.assign(out, { pCount: r.u7(), gCount: r.u7(), nStep: r.u7(), pE0: r.u7() });
  out.engines = Array.from({ length: nEngines }, () => r.s());
  out.tags = {};
  if (r.left > 0) out.tracks = r.u7();
  if (r.left > 0) out.chainRows = r.u7();
  while (r.left >= 2) { const tag = r.u7(), n = r.u7(); out.tags[tag] = Array.from({ length: n }, () => r.u7()); }
  out.categories = 0x41 in out.tags || 0x54 in out.tags;     // (1.2: categories came with FUN10)
  return out;
}

export class Felucca {
  constructor(link) { this.link = link; }

  static async detect(link) {
    try {
      const m = await link.request(req(CMD.INFO), reply(CMD.INFO), { timeout: 600 });
      const info = parseInfo(m);
      return { firmware: ID, name: "Felucca", version: info.version, info };
    } catch { return null; }
  }

  async ready() {
    const d = await Felucca.detect(this.link);
    if (!d) throw new FeluccaError("not a Felucca (no INFO answer)");
    this.info = d.info;
    return d;
  }

  /** the user preset slots: [{ slot, used, engine, name, category }] */
  async list() {
    const out = [];
    for (let start = 0; start < SLOTS; start += 16) {
      const m = await this.link.request(req(CMD.UP_LIST, [start, 16]), reply(CMD.UP_LIST));
      const r = new R(m);
      r.u7(); const count = r.u7(); r.u7();
      const got = [];
      for (let k = 0; k < count; k++) got.push({ slot: start + k, used: r.u7() === 1, engine: r.u7(), name: r.s() });
      if (r.left >= count) for (const g of got) g.category = r.u7();
      out.push(...got);
    }
    return out;
  }

  async get(slot) {
    const m = await this.link.request(req(CMD.UP_GET, [slot]), reply(CMD.UP_GET));
    const r = new R(m), n = this.info.pCount;
    const rec = { slot: r.u7(), used: r.u7() === 1, engine: r.u7(), name: r.s() };
    rec.values = Array.from({ length: n }, () => r.v14());
    rec.pattern = Array.from({ length: 16 }, () => [r.u7(), r.u7()]);
    if (r.left > 0) { rec.kind = r.u7(); if (rec.kind === 1) rec.hi = Array.from({ length: 16 }, () => r.u7()); }
    if (r.left > 0) rec.category = r.u7();
    return rec;
  }

  /** a user preset -> a sound (native.felucca: everything UP_GET gave, so UP_PUT writes it back the same) */
  soundOf(rec) {
    const fl = { version: this.info.version, pCount: this.info.pCount, pE0: this.info.pE0, engine: this.info.engines[rec.engine] ?? String(rec.engine),
      engineId: rec.engine, name: rec.name, values: rec.values, pattern: rec.pattern };
    if (rec.kind !== undefined) fl.kind = rec.kind;
    if (rec.hi) fl.hi = rec.hi;
    if (rec.category !== undefined) fl.category = rec.category;
    const s = { fm1sound: 1, title: rec.name.trim() || `User ${rec.slot + 1}` };
    const cat = CATS[rec.category ?? 0];
    if (cat) s.category = cat;
    s.native = { [ID]: fl };
    return s;
  }

  async backup(progress = () => {}) {
    if (!this.info) await this.ready();
    const used = (await this.list()).filter((u) => u.used);
    const sounds = [];
    for (const [k, u] of used.entries()) { sounds.push(this.soundOf(await this.get(u.slot))); progress(k + 1, used.length); }
    return { sounds, slots: used.map((u) => u.slot) };
  }

  /** which slot each sound goes to (one after another from start, 1-based), which hold something, what can't go */
  async plan(sounds, start = 1) {
    if (!this.info) await this.ready();
    const slots = await this.list();
    let next = start - 1;
    const items = sounds.map((s) => {
      const fl = s.native?.[ID];
      if (!fl) return { sound: s, slot: null, why: "no Felucca block: this firmware can't play it from here yet" };
      if (fl.pCount !== this.info.pCount || !Array.isArray(fl.values) || fl.values.length !== fl.pCount)
        return { sound: s, slot: null, why: `saved by a Felucca with ${fl.pCount} parameters, this one has ${this.info.pCount}` };
      if (next >= SLOTS) return { sound: s, slot: null, why: "no user slot left" };
      return { sound: s, slot: next++, why: "" };
    });
    const replaced = items.filter((x) => x.slot !== null).map((x) => slots[x.slot]).filter((u) => u?.used).map((u) => `U${String(u.slot + 1).padStart(2, "0")} ${u.name}`);
    return { items, replaced };
  }

  async load(plan, progress = () => {}) {
    const go = plan.items.filter((x) => x.slot !== null);
    for (const [k, x] of go.entries()) {
      const fl = x.sound.native[ID];
      const name = String(fl.name || x.sound.title).replace(/[^\x20-\x7e]/g, " ").slice(0, 12).trim() || "USER";
      const args = [x.slot, fl.engineId, ...str(name), ...fl.values.flatMap(v14), ...fl.pattern.flatMap(([n, f]) => [n & 0x7f, f & 0x7f])];
      if (fl.kind !== undefined || this.info.categories) {
        args.push(fl.kind ?? 0, ...(fl.kind === 1 && fl.hi ? fl.hi : new Array(16).fill(0)));
        if (this.info.categories) args.push(fl.category ?? 0);
      }
      const m = await this.link.request(req(CMD.UP_PUT, args), reply(CMD.UP_PUT), { timeout: 2500 });
      const rc = m[6];
      if (rc !== 0) throw new FeluccaError(`U${x.slot + 1}: ${rc === 1 ? "refused (its values)" : rc === 2 ? "the flash write failed" : `rc ${rc}`}`);
      progress(k + 1, go.length);
    }
    return go.length;
  }
}

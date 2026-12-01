// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// nullwave fm1 (firmware id "nullwave"), written from its public docs: fm1-base's companion services
// (docs/COMPANION.md) and nullwave's editor protocol (fm1's docs/EDITOR-PROTOCOL.md: the "preset" file, 0x70 STATE,
// 0x73 PRESETS, and the FM-1 sounds standard's native block).
//
//   detect(link)            the capability query: a nullwave fm1 says editor=nullwave/N in its extras
//   backup(link)            every used user slot as a sound (native.nullwave), read-only on the device: each slot is
//                           loaded on the selected channel, read, and the channel's own sound put back (not kept)
//   plan(link, sounds)      which user slot each sound goes to, and which of them hold something now
//   load(link, plan)        each sound kept in its user slot (the preset file with "keep"), the channel's own sound back;
//                           with plan(sounds, start, { pack }), the pack's title kept with each slot when the FM-1 keeps
//                           packs (user slot list version 2, editor_cmds 73:2: fm1 1.0 rc4 on)
// The FM-1 must be stopped to back up or load (it keeps a user slot only while stopped).
import { decodeSyx, encodeVoice } from "../dx7.js";
import { fromBase64, toBase64 } from "../sound.js";
import { Companion, frame, le, Reader, unframe } from "./fm1base.js";

export const ID = "nullwave";
export const USER_SLOTS = 32;            // (a firmware that says nothing: fm1 0.1.x; fm1 1.0 says user_slots=64)
const NAME_MAX = 16, PRESET_MAX = 640, FM6_BYTES = 96;
const V = { STATE: 0x70, PRESETS: 0x73 };
const MOD_SLOTS = 8;
const modIds = (n) => { const s = n < 4 ? 81 + 3 * n : 93 + 3 * (n - 4); return [s, s + 1, s + 2]; };
const viaId = (n) => 105 + n;
const isModId = (id) => id >= 81 && id < 113;
// values a sound keeps that 0x62 does not list, named as nullwave's firmware (synth.c) names them
const EXTRA = [[23, "insert", "INSRT"], [24, "insert", "A"], [25, "insert", "B"], [26, "insert", "C"], [27, "insert", "MIX"],
  [28, "slicer", "SLCR"], [29, "slicer", "PAT"], [30, "slicer", "RATE"], [31, "slicer", "DEPTH"], [46, "osc", "GLMOD"],
  [47, "osc", "PRIO"], [48, "osc", "ALLOC"], [51, "osc", "MUTE"], [52, "arp", "MODE"], [53, "arp", "RATE"], [54, "arp", "OCT"],
  [55, "arp", "GATE"], [56, "arp", "SWG"], [57, "arp", "PROB"], [58, "arp", "HOLD"], [59, "arp", "ORD"]];

export class NullwaveError extends Error {}

/** a name as the FM-1 keeps it: capitals; letters, digits and - . / + # &, anything else a space; 16 at most */
export const deviceName = (s) => String(s).toUpperCase().replace(/[^A-Z0-9\-./+#& ]/g, " ").slice(0, NAME_MAX);

/** a pack's name as the FM-1 keeps it with a user slot: upper case; letters, digits, space and - . ' (the rest
 *  dropped), 16 at most; "" none */
export const packName = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9 \-.']/g, "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
export const FLAG_PACK = 4;

// ------------------------------------------------------------------ the preset file (NWPR, version 1)
// flags bit 2 (fm1 1.0 rc4 on): the pack the sound comes from follows the patch, its length (1..16) and its name
export function encodePreset({ engine, flags = 1, slot = 0, name = "", values, fm6 = null, pack = "" }) {
  const n = Array.from(deviceName(name), (c) => c.charCodeAt(0));
  const out = [0x4e, 0x57, 0x50, 0x52, 1, engine, flags, slot, n.length, ...n, ...new Array(NAME_MAX - n.length).fill(0), values.length];
  for (const [id, v] of values) out.push(...le.u16(id), ...le.i16(Math.max(-32768, Math.min(32767, Math.round(v)))));
  if (fm6) out.push(1, ...fm6); else out.push(0);
  if (flags & FLAG_PACK) {
    const pk = Array.from(packName(pack), (c) => c.charCodeAt(0));
    if (!pk.length) throw new NullwaveError("flags say a pack follows, but it has no name");
    out.push(pk.length, ...pk);
  }
  if (out.length > PRESET_MAX) throw new NullwaveError(`a preset is ${PRESET_MAX} bytes at most`);
  return Uint8Array.from(out);
}
export function decodePreset(b) {
  if (b.length < 27 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== "NWPR") throw new NullwaveError("not a preset (no NWPR)");
  const r = new Reader(b, 4);
  const version = r.u8(), engine = r.u8(), flags = r.u8(), slot = r.u8(), nl = Math.min(r.u8(), NAME_MAX);
  const name = String.fromCharCode(...r.bytes(NAME_MAX).subarray(0, nl));
  const n = r.u8(), values = [];
  for (let k = 0; k < n; k++) values.push([r.u16(), r.i16()]);
  const has = r.left ? r.u8() : 0;
  const out = { version, engine, flags, slot, name, values, fm6: has === 1 && r.left >= FM6_BYTES ? r.bytes(FM6_BYTES).slice() : null };
  if (flags & FLAG_PACK && r.left >= 1) { const l = Math.min(r.u8(), NAME_MAX, r.left); if (l) out.pack = String.fromCharCode(...r.bytes(l)); }
  return out;
}

// ------------------------------------------------------------------ the FM-1's own list of parameters (0x62)
/** the parameters as this FM-1 lists them, read once: ids, names, groups, and the labels the native block needs */
export class ParamList {
  constructor(c) { this.c = c; this.byEngine = new Map(); }

  async op(op, body) {
    const b = await this.c.ask(0x62, [op, ...body], (x) => x[0] === op);
    return { status: b[1], r: new Reader(b, 2) };
  }
  async info(i) {
    const { status, r } = await this.op(0, le.u16(i));
    const index = r.u16(), count = r.u16();
    if (status !== 0 || index >= count) return { count, p: null };
    const p = { index, id: r.u16(), type: r.u8(), group: r.u8(), flags: r.u8(), min: r.i32(), max: r.i32(), def: r.i32(), nlabels: r.u16() };
    p.name = r.cstr(); p.unit = r.cstr();
    return { count, p };
  }
  async labels(i, n) {
    const out = [];
    while (out.length < n) {
      const { status, r } = await this.op(1, [...le.u16(i), ...le.u16(out.length)]);
      r.u16(); r.u16();
      const k = r.u8();
      if (status !== 0 || !k) break;
      for (let j = 0; j < k; j++) out.push(r.cstr());
    }
    return out;
  }
  async load() {
    this.params = [];
    for (let i = 0, count = 1; i < count; i++) {
      const got = await this.info(i);
      count = got.count;
      if (!got.p) break;
      this.params.push(got.p);
    }
    const groups = new Map();
    for (const g of new Set(this.params.map((p) => p.group))) {
      const { r } = await this.op(2, [g]);
      r.u8(); r.u8();
      groups.set(g, r.cstr());
    }
    this.groups = groups;
    const byId = new Map(this.params.map((p) => [p.id, p]));
    const lab = async (id) => (byId.get(id) ? this.labels(byId.get(id).index, byId.get(id).nlabels) : []);
    this.engines = await lab(1000);
    this.sources = await lab(81);
    this.targets = await lab(82);
    this.vias = await lab(105);
    this.engineIndexes = this.params.filter((p) => p.id >= 3 && p.id <= 10).map((p) => p.index);
    return this;
  }
  /** the names of an engine's eight values (they change with the channel's engine): read again for each engine */
  async engineRows(engine) {
    if (!this.byEngine.has(engine)) {
      const rows = [];
      for (const i of this.engineIndexes) { const { p } = await this.info(i); if (p) rows.push([p.id, this.groups.get(p.group) ?? String(p.group), p.name]); }
      this.byEngine.set(engine, rows);
    }
    return this.byEngine.get(engine);
  }
  /** "group/name" keys for an engine, as the native block names them: ENV 2's "E2 ..", a name a group has twice " 2" */
  async keys(engine) {
    const common = this.params.filter((p) => !(p.id >= 3 && p.id <= 10) && !isModId(p.id) && p.id < 1000)
      .map((p) => [p.id, this.groups.get(p.group) ?? String(p.group), p.name]);
    const rows = [...await this.engineRows(engine), ...common, ...EXTRA];
    const byId = new Map(), byKey = new Map();
    for (const [id, group, name0] of rows) {
      const e2 = id >= 77 && id <= 80 && !name0.startsWith("E2 ");
      let name = e2 ? `E2 ${name0}` : name0;
      for (let n = 2; byKey.has(`${group}/${name}`); n++) name = `${e2 ? "E2 " : ""}${name0} ${n}`;
      byId.set(id, [group, name]); byKey.set(`${group}/${name}`, id);
    }
    return { byId, byKey };
  }
}

// ------------------------------------------------------------------ the native block
/** a preset read from the FM-1 -> the sound (native.nullwave exact; FM6's patch as a DX7 voice too) */
export async function soundOf(list, p, { firmware, slot } = {}) {
  const engine = list.engines[p.engine] ?? String(p.engine);
  const { byId } = await list.keys(p.engine);
  const v = new Map(p.values);
  const params = {}, ids = {};
  for (const [id, value] of p.values) {
    if (isModId(id)) continue;
    const [g, n] = byId.get(id) ?? ["other", String(id)];
    (params[g] ??= {})[n] = value; ids[`${g}/${n}`] = id;
  }
  const mods = [];
  for (let n = 0; n < MOD_SLOTS; n++) {
    const [s, d, a] = modIds(n);
    if (!v.has(s) && !v.has(d)) continue;
    const m = { src: list.sources[v.get(s) ?? 0] ?? "OFF", dst: list.targets[v.get(d) ?? 0] ?? "OFF", amt: v.get(a) ?? 0 };
    const via = v.get(viaId(n)) ?? 0;
    if (via > 0 && list.vias[via]) m.via = list.vias[via];
    mods.push(m);
  }
  while (mods.length && mods.at(-1).src === "OFF" && mods.at(-1).dst === "OFF") mods.pop();
  const nw = { version: firmware ?? "", preset: p.version || 1, name: p.name, engine };
  if (slot !== undefined) nw.slot = slot + 1;
  Object.assign(nw, { params, ids });
  if (mods.length) nw.mods = mods;
  if (p.fm6) nw.fm6 = toBase64(p.fm6);
  const title = p.name.trim() ? p.name.trim().toLowerCase().replace(/(^|[\s\-/+&.#])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : `User ${(slot ?? 0) + 1}`;
  const s = { fm1sound: 1, title };
  if (p.fm6) s.classic = { kind: "dx7-voice", syx: toBase64(fm6ToVced(p.fm6, title)) };
  s.native = { [ID]: nw };
  return s;
}

/** a sound -> the preset this FM-1 takes: its native.nullwave block (exact), else its classic DX7 voice as FM6's own
 *  patch; null when it has neither */
export async function presetOf(list, s) {
  const nw = s.native?.[ID];
  if (nw && typeof nw.engine === "string" && nw.params) {
    const engine = list.engines.indexOf(nw.engine);
    if (engine < 0) throw new NullwaveError(`${s.title}: this FM-1 has no engine ${nw.engine}`);
    const { byKey } = await list.keys(engine);
    const values = new Map();
    for (const [g, vals] of Object.entries(nw.params))
      for (const [n, val] of Object.entries(vals ?? {})) {
        const id = nw.ids?.[`${g}/${n}`] ?? byKey.get(`${g}/${n}`) ?? (g === "other" && /^\d+$/.test(n) ? Number(n) : undefined);
        if (id !== undefined && Number.isFinite(val) && !isModId(id)) values.set(id, val);
      }
    const mods = nw.mods ?? [];
    for (let n = 0; n < MOD_SLOTS; n++) {
      const m = mods[n], [si, di, ai] = modIds(n);
      const idx = (labels, name, alias = {}) => { const u = String(name ?? "OFF").toUpperCase(); const i = labels.indexOf(alias[u] ?? u); return i < 0 ? labels.indexOf(u) : i; };
      const src = m ? idx(list.sources, m.src) : 0, dst = m ? idx(list.targets, m.dst, { GLD: "GLIDE" }) : 0, via = m?.via ? idx(list.vias, m.via) : 0;
      if (src < 0 || dst < 0 || via < 0) throw new NullwaveError(`${s.title}: mod ${n + 1} names a source or target this FM-1 does not have`);
      values.set(si, src); values.set(di, dst); values.set(ai, m ? Math.max(-64, Math.min(63, Math.round(m.amt))) : 0); values.set(viaId(n), via);
    }
    const fm6 = nw.fm6 ? fromBase64(nw.fm6) : null;
    if (fm6 && fm6.length !== FM6_BYTES) throw new NullwaveError(`${s.title}: its FM6 patch is not ${FM6_BYTES} bytes`);
    return { engine, name: nw.name ?? s.title, values: [...values], fm6, from: "native" };
  }
  if (s.classic?.kind === "dx7-voice") {
    const [m] = decodeSyx(fromBase64(s.classic.syx));
    const engine = list.engines.indexOf("FM6");
    if (engine < 0) throw new NullwaveError("this FM-1 has no FM6 engine");
    // FM6 playing the voice as its own patch: ALG the patch's, the macros at rest, SLOT OWN (8)
    const values = [3, 4, 5, 6, 7, 8, 9, 10].map((id, k) => [id, k === 7 ? 8 : 0]);
    return { engine, name: s.title, values, fm6: voiceToFm6(m.voices[0]), from: "classic" };
  }
  return null;
}

/** a DX7 voice -> FM6's patch (fm1 app/eng_fm6.c fm6_patch_t: name 10, alg, fb, then OP1..OP6 14 bytes each) */
export function voiceToFm6(v) {
  const b = new Uint8Array(FM6_BYTES);
  for (let k = 0; k < 10; k++) { const c = String(v.name ?? "").charCodeAt(k); b[k] = c >= 32 && c < 127 ? c : 32; }
  b[10] = (v.algorithm - 1) & 31; b[11] = v.feedback & 7;
  v.ops.forEach((op, o) => b.set([...op.rates, ...op.levels, op.outputLevel, op.coarse, op.fine, op.mode, op.detune, op.velocitySens], 12 + o * 14));
  return b;
}
/** FM6's patch -> a DX7 single voice dump (the fields FM6 has no use for: neutral) */
export function fm6ToVced(b, name) {
  const ops = Array.from({ length: 6 }, (_, o) => {
    const s = b.subarray(12 + o * 14);
    return { rates: [...s.subarray(0, 4)], levels: [...s.subarray(4, 8)], breakPoint: 39, leftDepth: 0, rightDepth: 0, leftCurve: 0, rightCurve: 0,
      rateScaling: 0, ampModSens: 0, velocitySens: s[13], outputLevel: s[8], mode: s[11], coarse: s[9], fine: s[10], detune: s[12] };
  });
  const nm = String.fromCharCode(...b.subarray(0, 10)).replace(/\0/g, " ");
  const v = { name: nm.trim() ? nm : String(name).toUpperCase(), algorithm: (b[10] & 31) + 1, feedback: b[11] & 7, oscKeySync: 1, transpose: 24,
    pitchEg: { rates: [99, 99, 99, 99], levels: [50, 50, 50, 50] }, lfo: { speed: 35, delay: 0, pmd: 0, amd: 0, sync: 0, wave: 0, pms: 0 }, ops };
  return encodeVoice(v);
}

// ------------------------------------------------------------------ the device
export class Nullwave {
  constructor(link) { this.link = link; this.c = new Companion(link); }

  /** the capability query -> this FM-1's name, version and protocol, or null when it is not a nullwave fm1 */
  static async detect(link) {
    const c = new Companion(link);
    let caps;
    try { caps = await c.caps(); } catch { return null; }
    const ed = caps.extras.editor ?? "";
    if (!ed.startsWith("nullwave/")) return null;
    const n = Number(caps.extras.user_slots);
    return { firmware: ID, name: caps.name, version: caps.appVersion, identity: caps.identity, protocol: ed, caps,
      userSlots: Number.isInteger(n) && n >= 1 ? Math.min(n, 64) : USER_SLOTS };
  }

  async view(cmd, body, version = 1) {
    const b = await this.c.ask(cmd, [version, ...body], (x) => x[2] === body[0] && x[2] < 0x80);
    if (b[1] !== 0) throw new NullwaveError(["", "a bad request", "the FM-1 is busy", "out of range"][b[1]] ?? `status ${b[1]}`);
    return b;
  }
  async state() {
    const b = await this.view(V.STATE, [0]);
    return { playing: (b[3] & 1) !== 0, channel: b[6] };
  }
  /** the user slots (32, or 64 on fm1 1.0): [{ slot, used, engine, name }], and pack ("" none) when the FM-1 keeps
   *  each slot's pack */
  get slots() { return this.info?.userSlots ?? USER_SLOTS; }
  /** the FM-1 keeps the pack each user slot's sound comes from (editor_cmds 73:2 and on: fm1 1.0 rc4) */
  get keepsPacks() {
    const m = /(?:^|,)73:(\d+)/.exec(this.info?.caps?.extras?.editor_cmds ?? "");
    return !!m && Number(m[1]) >= 2;
  }
  async userSlots() {
    const out = [];
    for (let first = 0; first < this.slots; first += 16) {
      const b = await this.view(V.PRESETS, [1, first, Math.min(16, this.slots - first)], this.keepsPacks ? 2 : 1);
      const r = new Reader(b, 3), v2 = b[0] >= 2;
      const text = (x) => String.fromCharCode(...x).replace(/\0.*$/s, "").trim();
      r.u8(); const n = r.u8();
      for (let k = 0; k < n; k++) {
        const slot = r.u8(), used = r.u8() === 1, engine = r.u8(), nm = r.bytes(16);
        const u = { slot, used, engine: engine === 0xff ? null : engine, name: text(nm) };
        if (v2) u.pack = text(r.bytes(16));
        out.push(u);
      }
    }
    return out;
  }
  async presetFile() {
    if (this.presetIndex === undefined) {
      const f = (await this.c.files()).find((x) => x.name === "preset");
      if (!f) throw new NullwaveError("this FM-1 has no preset file");
      this.presetIndex = f.index;
    }
    return this.presetIndex;
  }
  async readPreset() {
    const i = await this.presetFile();
    const { status, r } = await this.c.fileOp(1, [...le.u16(i), ...le.u32(0), ...le.u16(256)]);
    if (status !== 0) throw new NullwaveError("reading the channel's sound");
    r.u32();
    let b = r.bytes(r.left).slice();
    for (let at = b.length; b.length === at && at < PRESET_MAX; at += 256) {   // (a preset longer than one read)
      const more = await this.c.fileOp(1, [...le.u16(i), ...le.u32(at), ...le.u16(256)]);
      more.r.u32();
      const got = more.r.bytes(more.r.left);
      if (!got.length) break;
      const x = new Uint8Array(b.length + got.length); x.set(b); x.set(got, b.length); b = x;
    }
    return decodePreset(b);
  }
  async writePreset(p) { await this.c.write(await this.presetFile(), encodePreset(p)); }

  async ready() {
    const info = await Nullwave.detect(this.link);
    if (!info) throw new NullwaveError("not a nullwave fm1");
    this.info = info;
    this.list = await new ParamList(this.c).load();
    return info;
  }

  /** every used user slot as a sound; progress(done, total). Nothing is written to the FM-1's flash */
  async backup(progress = () => {}) {
    if (!this.list) await this.ready();
    const st = await this.state();
    if (st.playing) throw new NullwaveError("the FM-1 is playing: stop it first");
    const kept = await this.readPreset();
    const used = (await this.userSlots()).filter((u) => u.used);
    const sounds = [];
    try {
      for (const [k, u] of used.entries()) {
        await this.view(V.PRESETS, [2, st.channel, 1, 0, u.slot]);
        sounds.push(await soundOf(this.list, await this.readPreset(), { firmware: this.info.version, slot: u.slot }));
        progress(k + 1, used.length);
      }
    } finally {
      await this.writePreset({ ...kept, flags: 1 | (kept.pack && this.keepsPacks ? FLAG_PACK : 0), slot: 0 });   // (the channel's own sound back, played, not kept)
    }
    return { sounds, slots: used.map((u) => u.slot) };
  }

  /** which user slot each sound goes to: its own (native.nullwave slot, 1..64; 1..32 on fm1 0.1.x) when this FM-1 has
   *  it and no other sound in the set has taken it,
   *  else the next free slot from start (1-based) -> { items: [{ sound, slot, preset | null, why }], replaced: [names] }.
   *  pack: the pack's title, kept with each slot (when the FM-1 keeps packs); none for sounds of no pack */
  async plan(sounds, start = 1, { pack = "" } = {}) {
    if (!this.list) await this.ready();
    const items = [];
    for (const s of sounds) {
      let preset = null, why = "";
      try { preset = await presetOf(this.list, s); if (!preset) why = "no nullwave block or DX7 voice: this FM-1 can't play it yet"; } catch (e) { why = e.message; }
      items.push({ sound: s, slot: null, preset, why, pack });
    }
    const taken = new Set();
    for (const x of items) {           // (first the sounds with a slot of their own, as the soundbank's packs have)
      const own = x.sound.native?.[ID]?.slot;
      if (x.preset && Number.isInteger(own) && own >= 1 && own <= this.slots && !taken.has(own - 1)) { x.slot = own - 1; taken.add(x.slot); }
    }
    let next = Math.max(0, start - 1);
    for (const x of items) {           // (then the others, in the free slots that are left)
      if (!x.preset || x.slot !== null) continue;
      while (next < this.slots && taken.has(next)) next++;
      if (next >= this.slots) { x.preset = null; x.why = "no user slot left: load fewer sounds at once"; continue; }
      x.slot = next; taken.add(next);
    }
    const user = await this.userSlots();
    const replaced = items.filter((x) => x.slot !== null).map((x) => user.find((u) => u.slot === x.slot)).filter((u) => u?.used)
      .map((u) => `USER ${u.slot + 1} ${u.name}`);
    return { items, replaced };
  }

  /** each planned sound kept in its user slot; the selected channel's own sound back after. Writes the FM-1's flash */
  async load(plan, progress = () => {}) {
    const st = await this.state();
    if (st.playing) throw new NullwaveError("the FM-1 is playing: stop it first");
    const kept = await this.readPreset();
    const go = plan.items.filter((x) => x.preset);
    try {
      for (const [k, x] of go.entries()) {
        const pk = this.keepsPacks ? packName(x.pack) : "";
        await this.writePreset({ ...x.preset, flags: 3 | (pk ? FLAG_PACK : 0), slot: x.slot, pack: pk });
        progress(k + 1, go.length);
      }
    } finally {
      await this.writePreset({ ...kept, flags: 1 | (kept.pack && this.keepsPacks ? FLAG_PACK : 0), slot: 0 });
    }
    const now = await this.userSlots();
    const missing = go.filter((x) => !now.find((u) => u.slot === x.slot && u.used && u.name === deviceName(x.preset.name).trim()));
    if (missing.length) throw new NullwaveError(`the FM-1 did not keep ${missing.map((x) => x.sound.title).join(", ")} (was it started meanwhile?)`);
    return go.length;
  }
}
export { frame, unframe };

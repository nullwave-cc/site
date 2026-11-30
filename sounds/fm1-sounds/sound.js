// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// Sounds (.fm1sound.json): read and checked against the standard's schema and its classic rules, the best layer for a
// reader picked, a firmware's own block set without touching the others', and the file written back.
import { SOUND_SCHEMA as SOUND } from "./schemas.js";
import { checkClassic } from "./dx7.js";
import { validate } from "./validate.js";

export const FM1SOUND = 1;
export const CATEGORIES = SOUND.properties.category.enum;
export class SoundError extends Error {
  constructor(problems) { super(problems.join("; ")); this.problems = problems; }
}

export const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const toBase64 = (b) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };

/** what is wrong with a sound (an object), [] when nothing */
export function checkSound(o) {
  const out = validate(o, SOUND);
  if (!out.length && o.classic) {
    let b;
    try { b = fromBase64(o.classic.syx); } catch { return ["classic: syx is not base64"]; }
    const e = checkClassic(o.classic.kind, b);
    if (e) out.push(e);
  }
  return out;
}

/** a .fm1sound.json's text (or the object) -> the sound, checked (SoundError lists what is wrong) */
export function readSound(text) {
  let o;
  try { o = typeof text === "string" ? JSON.parse(text) : text; } catch { throw new SoundError(["not JSON"]); }
  const p = checkSound(o);
  if (p.length) throw new SoundError(p);
  return o;
}

/** a sound -> its file's text (two spaces; the standard's keys first, in its order; any other keys after) */
export function writeSound(s) {
  const order = ["fm1sound", "title", "author", "license", "category", "tags", "comment", "preview", "classic", "portable", "native"];
  const o = {};
  for (const k of order) if (k in s) o[k] = s[k];
  for (const k of Object.keys(s)) if (!(k in o)) o[k] = s[k];
  return JSON.stringify(o, null, 2) + "\n";
}

/** the layer a reader plays, as the standard says: its own native block (exact), else a classic kind it has an
 *  engine for, else the portable layer. reader: { id: "your-firmware", classic: ["dx7-voice", ...], portable: true }
 *  -> { layer: "native" | "classic" | "portable", data } or null when it can play none */
export function pickLayer(s, { id, classic = [], portable = true } = {}) {
  if (id && s.native && s.native[id]) return { layer: "native", data: s.native[id] };
  if (s.classic && classic.includes(s.classic.kind)) return { layer: "classic", data: { kind: s.classic.kind, bytes: fromBase64(s.classic.syx) } };
  if (portable && s.portable) return { layer: "portable", data: s.portable };
  return null;
}

/** a copy of the sound with your firmware's native block set (the other firmwares' blocks left as they are, as the
 *  standard asks of a writer) */
export function setNative(s, id, block) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new SoundError([`native: ${id} is not a firmware id (lower case, digits, -)`]);
  return { ...s, native: { ...(s.native ?? {}), [id]: block } };
}

/** a file name for a sound: its title in lower case, words joined by -, then .fm1sound.json */
export const soundFileName = (title) =>
  `${String(title).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled"}.fm1sound.json`;

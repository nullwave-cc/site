// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// Packs: a folder or a .fm1pack zip with pack.json, LICENSE.txt, sounds/*.fm1sound.json and optional banks, samples
// and previews. readPack() takes the pack's files (a zip's, or a folder's read by your own code), checks them all and
// gives the pack.json, its sounds in order and the other files; writePack() makes a .fm1pack.
import { checkClassic } from "./dx7.js";
import { PACK_SCHEMA } from "./schemas.js";
import { checkSound, readSound, soundFileName, SoundError, writeSound } from "./sound.js";
import { validate } from "./validate.js";
import { unzip, zip } from "./zip.js";

export const FM1PACK = 1;
const enc = new TextEncoder(), dec = new TextDecoder();
const bytes = (x) => (typeof x === "string" ? enc.encode(x) : x);

/** the SFZ files a sound names: its oscillators' and its kit's */
export const sfzPaths = (s) => [...(s.portable?.osc ?? []), ...(s.portable?.kit ?? [])].filter((x) => x && x.sfz).map((x) => x.sfz);

/** a path in the pack, from a folder in it ("samples/a.sfz" + "../wav/b.wav" -> "wav/b.wav") */
export function joinPath(dir, rel) {
  const parts = [...dir.split("/").filter(Boolean)];
  for (const p of rel.replace(/\\/g, "/").split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return parts.join("/");
}

/** an SFZ in the pack, and every sample it names (relative to it) -> what is wrong */
export function checkSfz(files, rel) {
  const f = files.get(rel);
  if (!f) return [`${rel}: missing`];
  const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
  const out = [];
  for (const line of dec.decode(f).split(/\r?\n/))
    for (const m of line.split("//")[0].matchAll(/\bsample=(.+?)(?=\s+[A-Za-z_]+=|\s*$)/g))
      if (!files.has(joinPath(dir, m[1].trim()))) out.push(`${rel}: its sample ${m[1].trim()} is missing`);
  return out;
}

/** what is wrong with a pack: its pack.json, LICENSE.txt, each sound and bank it names. files: Map path -> bytes,
 *  relative to the pack's folder */
export function checkPack(files) {
  const out = [];
  const pj = files.get("pack.json");
  if (!pj) return ["pack.json is missing"];
  let p;
  try { p = JSON.parse(dec.decode(pj)); } catch { return ["pack.json: not JSON"]; }
  const bad = validate(p, PACK_SCHEMA);
  if (bad.length) return bad.map((x) => `pack.json: ${x}`);
  if (!files.has("LICENSE.txt")) out.push("LICENSE.txt missing");
  for (const rel of p.sounds) {
    const f = files.get(rel);
    if (!f) { out.push(`${rel}: missing`); continue; }
    let o;
    try { o = JSON.parse(dec.decode(f)); } catch { out.push(`${rel}: not JSON`); continue; }
    const bad = checkSound(o);
    for (const x of bad) out.push(`${rel}: ${x}`);
    if (!bad.length) for (const sfz of sfzPaths(o)) out.push(...checkSfz(files, sfz));
  }
  for (const b of p.banks ?? []) {
    const f = files.get(b.path);
    if (!f) out.push(`${b.path}: missing`);
    else { const e = checkClassic(b.kind, f); if (e) out.push(`${b.path}: ${e.replace(/^classic: /, "")}`); }
  }
  return out;
}

/** a pack's files (Map path -> bytes) -> { pack, sounds (in its order), licence, files }; throws SoundError */
export function readPack(files) {
  const p = checkPack(files);
  if (p.length) throw new SoundError(p);
  const pack = JSON.parse(dec.decode(files.get("pack.json")));
  return { pack, sounds: pack.sounds.map((rel) => readSound(dec.decode(files.get(rel)))), licence: dec.decode(files.get("LICENSE.txt")), files };
}

/** a .fm1pack (or a zip of a pack's folder: pack.json may sit in one folder inside) -> as readPack */
export async function readPackZip(b) {
  const entries = await unzip(b);
  const pj = entries.filter((e) => /(^|\/)pack\.json$/.test(e.name)).sort((a, c) => a.name.length - c.name.length)[0];
  if (!pj) throw new SoundError(["no pack.json in it"]);
  const base = pj.name.slice(0, -"pack.json".length);
  return readPack(new Map(entries.filter((e) => e.name.startsWith(base)).map((e) => [e.name.slice(base.length), e.data])));
}

/** { pack (pack.json without "sounds", or with the paths to keep), sounds, licence, files (other files: Map path ->
 *  bytes or text) } -> the pack's files (Map), each sound at its path (sounds/<title>.fm1sound.json unless named) */
export function packFiles({ pack, sounds, licence, files = new Map() }) {
  const out = new Map(), paths = [];
  sounds.forEach((s, i) => {
    let path = pack.sounds?.[i] ?? `sounds/${soundFileName(s.title)}`;
    for (let n = 2; out.has(path); n++) path = path.replace(/(-\d+)?\.fm1sound\.json$/, `-${n}.fm1sound.json`);
    out.set(path, enc.encode(writeSound(s)));
    paths.push(path);
  });
  const pj = { fm1pack: FM1PACK, ...pack, sounds: paths };
  out.set("pack.json", enc.encode(JSON.stringify(pj, null, 2) + "\n"));
  out.set("LICENSE.txt", bytes(licence ?? ""));
  for (const [k, v] of files) if (!out.has(k)) out.set(k, bytes(v));
  return out;
}

/** as packFiles, as a .fm1pack zip; checked first (SoundError when something is wrong) */
export function writePackZip(p) {
  const files = packFiles(p);
  const bad = checkPack(files);
  if (bad.length) throw new SoundError(bad);
  const first = ["pack.json", "LICENSE.txt"];
  return zip([...first, ...[...files.keys()].filter((k) => !first.includes(k))].map((name) => ({ name, data: files.get(name) })));
}

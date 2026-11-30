// The FM-1 sounds standard, checked and converted in the browser (fm1-sounds, the standard's own library, copied in
// fm1-sounds/). Nothing is uploaded: every file is read here.
import {
  checkPack, decodeSyx, encodeBank, encodeVoice, fromBase64, readPackZip, readSound, SoundError, toBase64, unzip,
  writePackZip, writeSound, soundFileName,
} from "./fm1-sounds/index.js";

const RAW = "https://raw.githubusercontent.com/nullwave-cc/fm1-sounds-standard/main/";
const out = document.getElementById("out"), drop = document.getElementById("drop"), pick = document.getElementById("pick");
let names = {};                                              // firmware id -> its name (registry/firmwares.json)
fetch(RAW + "registry/firmwares.json").then((r) => r.json())
  .then((r) => { for (const f of r.firmwares ?? []) names[f.id] = f.name; }).catch(() => {});

const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) k.startsWith("on") ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v === true ? "" : v);
  for (const k of kids.flat()) if (k !== undefined && k !== null && k !== false) e.append(k);
  return e;
};
const save = (name, data, type) => {
  const a = h("a", { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};
const btn = (label, onclick) => h("button", { class: "btn", type: "button", onclick }, label);
const status = (ok, text) => h("span", { class: `st ${ok ? "ok" : "bad"}` }, text);
const problems = (list) => h("ul", {}, list.map((p) => h("li", { class: "bad" }, p)));
const titleOf = (n) => n.trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) || "Untitled";
const fwName = (id) => (names[id] ? `${names[id]} (${id})` : id);

/** what a sound offers each kind of firmware */
function layers(s) {
  const l = [];
  if (s.classic) l.push(h("span", { class: "layer" }, "classic ", h("b", {}, s.classic.kind)));
  if (s.portable) l.push(h("span", { class: "layer" }, "portable ", h("b", {}, s.portable.kit ? "drum kit" : (s.portable.osc ?? []).some((o) => o.wave === "sample") ? "with samples" : "synth")));
  for (const id of Object.keys(s.native ?? {})) l.push(h("span", { class: "layer" }, "native ", h("b", {}, fwName(id))));
  return h("div", { class: "layers" }, l);
}
const reads = (s) => {
  const ids = Object.keys(s.native ?? {});
  const parts = [];
  if (ids.length) parts.push(`${ids.map(fwName).join(", ")}: exactly, from ${ids.length > 1 ? "their own blocks" : "its own block"}`);
  if (s.classic) parts.push(`any firmware with a ${s.classic.kind === "dx7-voice" ? "DX7-style FM engine" : s.classic.kind} engine: exactly`);
  if (s.portable) parts.push("every other synth: as close as it can, from the portable layer");
  return parts.map((x) => x[0].toUpperCase() + x.slice(1)).join(". ") + ".";
};

/** a DX7 voice -> a sound with its classic layer */
const voiceSound = (v) => ({ fm1sound: 1, title: titleOf(v.name), category: "other", tags: ["dx7"],
  classic: { kind: "dx7-voice", syx: toBase64(encodeVoice(v)) } });

function showSound(name, s) {
  const acts = [btn("Download .fm1sound.json", () => save(soundFileName(s.title), writeSound(s), "application/json"))];
  if (s.classic?.kind === "dx7-voice") acts.push(btn("Download the DX7 voice (.syx)", () => save(soundFileName(s.title).replace(".fm1sound.json", ".syx"), fromBase64(s.classic.syx), "application/octet-stream")));
  return h("div", { class: "item" }, h("h3", {}, s.title, status(true, "follows the standard")), h("div", { class: "what" }, name),
    layers(s), h("p", { style: "margin-top:12px;font-size:15px" }, reads(s)), h("div", { class: "acts" }, acts));
}

async function showPack(name, bytes) {
  let entries;
  try { entries = await unzip(bytes); } catch (e) { return fail(name, [`not a zip: ${e.message}`]); }
  const pj = entries.filter((e) => /(^|\/)pack\.json$/.test(e.name)).sort((a, b) => a.name.length - b.name.length)[0];
  if (!pj) return fail(name, ["no pack.json in it"]);
  const base = pj.name.slice(0, -"pack.json".length);
  const files = new Map(entries.filter((e) => e.name.startsWith(base)).map((e) => [e.name.slice(base.length), e.data]));
  const bad = checkPack(files);
  if (bad.length) return fail(name, bad, "pack");
  const p = await readPackZip(bytes);
  const voices = p.sounds.filter((s) => s.classic?.kind === "dx7-voice").flatMap((s) => decodeSyx(fromBase64(s.classic.syx))[0].voices);
  const acts = voices.length && voices.length <= 32 ? [btn(`Download its ${voices.length} DX7 voice${voices.length > 1 ? "s" : ""} as a bank (.syx)`, () => save(name.replace(/\.(fm1pack|zip)$/i, "") + "-dx7.syx", encodeBank(voices), "application/octet-stream"))] : [];
  return h("div", { class: "item" }, h("h3", {}, p.pack.title, status(true, "follows the standard")),
    h("div", { class: "what" }, `${name} · ${p.sounds.length} sound${p.sounds.length > 1 ? "s" : ""} · ${p.pack.license}${p.pack.author ? ` · ${p.pack.author}` : ""}`),
    p.pack.description ? h("p", { style: "margin-top:10px;font-size:15px" }, p.pack.description) : "",
    h("div", { class: "sub" }, p.sounds.map((s) => h("div", {}, h("span", {}, s.title), h("span", { class: "m" }, s.category ?? ""),
      h("span", { class: "m" }, [s.classic && "classic", s.portable && "portable", ...Object.keys(s.native ?? {}).map((x) => `native ${x}`)].filter(Boolean).join(" · "))))),
    h("div", { class: "acts" }, acts));
}

function showSyx(name, bytes) {
  let msgs;
  try { msgs = decodeSyx(bytes); } catch (e) { return fail(name, [e.message]); }
  if (!msgs.length) return fail(name, ["no DX7 voice or bank in it"]);
  const voices = msgs.flatMap((m) => m.voices);
  const sounds = voices.map(voiceSound);
  const stem = name.replace(/\.syx$/i, "");
  return h("div", { class: "item" }, h("h3", {}, stem, status(true, `${voices.length} DX7 voice${voices.length > 1 ? "s" : ""}`)),
    h("div", { class: "what" }, msgs.map((m) => (m.kind === "dx7-bank" ? "a 32-voice bank" : "a single voice")).join(", ")),
    h("p", { style: "margin-top:12px;font-size:15px" }, "Each voice becomes an FM-1 sound with its classic layer: every firmware with a DX7-style FM engine plays it exactly."),
    h("div", { class: "sub" }, voices.map((v, i) => h("div", {}, h("span", {}, v.name.trim() || `Voice ${i + 1}`), h("span", { class: "m" }, `algorithm ${v.algorithm}`),
      h("span", {}, h("button", { class: "btn", type: "button", style: "height:30px;padding:0 14px;font-size:13px",
        onclick: () => save(soundFileName(sounds[i].title), writeSound(sounds[i]), "application/json") }, ".fm1sound.json"))))),
    h("div", { class: "acts" }, btn(`Download all as a pack (.fm1pack)`, () => save(`${stem}.fm1pack`, writePackZip({
      pack: { title: stem, license: "own", description: `DX7 voices from ${name}.` }, sounds,
      licence: "These voices come from a DX7 file; they keep the rights of whoever made them.\n" }), "application/zip"))));
}

function fail(name, list, what = "file") {
  return h("div", { class: "item" }, h("h3", {}, name, status(false, `the ${what} does not follow the standard`)), problems(list));
}

async function show(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return showPack(file.name, bytes);
  if (bytes[0] === 0xf0) return showSyx(file.name, bytes);
  let o;
  try { o = JSON.parse(new TextDecoder().decode(bytes)); } catch { return fail(file.name, ["not JSON, a zip or DX7 SysEx"]); }
  if (o && o.format === "nullwave-pack") return fail(file.name, ["a nullwave pack from before the standard: open it in the nullwave editor (Library, Sound packs) and export it as a .fm1pack"]);
  if (o && typeof o.fm1pack === "number") return fail(file.name, ["a pack.json alone: drop the whole pack, zipped (.fm1pack or .zip)"]);
  try { return showSound(file.name, readSound(o)); } catch (e) { return fail(file.name, e instanceof SoundError ? e.problems : [e.message], "sound"); }
}

async function take(files) {
  if (!files.length) return;
  out.hidden = false;
  const items = await Promise.all([...files].map(show));
  out.prepend(...items);
  items[0]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
pick.addEventListener("change", () => { take(pick.files); pick.value = ""; });
for (const ev of ["dragenter", "dragover"]) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); });
for (const ev of ["dragleave", "drop"]) drop.addEventListener(ev, () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); take(e.dataTransfer.files); });

// the community index
const packs = document.getElementById("packs");
fetch(RAW + "community/packs.json").then((r) => (r.ok ? r.json() : Promise.reject())).then((idx) => {
  packs.replaceChildren(...(idx.packs ?? []).map((p) => h("div", {}, h("span", {}, h("a", { href: p.home ?? p.fm1pack ?? p.folder }, p.title)),
    h("span", { class: "m" }, `${p.author} · ${p.license}`), h("span", { class: "m" }, (p.layers ?? []).join(" · ") + (p.for?.length ? ` · for ${p.for.join(", ")}` : "")))));
}).catch(() => { packs.replaceChildren(h("div", {}, h("span", { class: "m" }, "The index could not be read just now. It is on GitHub, in community/packs.json."))); });

// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// The library: every pack in the community index (community/packs.json), each read from where it lives, its sounds
// listed with their category, tags, licence and the firmwares whose own block they carry. With the sound designer
// on (designer.js), a sound plays through its engine and opens in it, as a pack does. Downloads: a sound (.fm1sound.json), a pack (.fm1pack, built here from its files) or its DX7 bank.
import { CATEGORIES, readPackZip, soundFileName, writeSound, zip } from "../lib/index.js";
import { designerFor, getEngine, on as designer, phraseOf } from "../designer.js";

const INDEX = document.body.dataset.index || "https://raw.githubusercontent.com/nullwave-cc/fm1-sounds-standard/main/community/packs.json";
const $ = (id) => document.getElementById(id);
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
const get = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
const dec = new TextDecoder();

/** a pack of the index -> { entry, pack, sounds, files, base } (files: what was fetched, for a .fm1pack built here) */
async function readEntry(e) {
  if (e.fm1pack) {
    const bytes = await get(e.fm1pack);
    const p = await readPackZip(bytes);
    return { entry: e, ...p, zipped: bytes, url: null };
  }
  const files = new Map();
  const take = async (rel) => { if (!files.has(rel)) files.set(rel, await get(e.folder + rel)); };
  await take("pack.json");
  const pj = JSON.parse(dec.decode(files.get("pack.json")));
  await Promise.all(["LICENSE.txt", ...pj.sounds, ...(pj.banks ?? []).map((b) => b.path)].map(take));
  const p = { pack: pj, sounds: pj.sounds.map((rel) => JSON.parse(dec.decode(files.get(rel)))), licence: dec.decode(files.get("LICENSE.txt")) };
  return { entry: e, ...p, files, url: (rel) => e.folder + rel };
}

const state = { packs: [], query: "", category: "" };
let playing = null;

async function packZip(pk) {
  if (pk.zipped) return pk.zipped;
  const files = new Map(pk.files);
  const first = ["pack.json", "LICENSE.txt"];
  return zip([...first, ...[...files.keys()].filter((k) => !first.includes(k))].map((name) => ({ name, data: files.get(name) })));
}

function row(pk, i) {
  const s = pk.sounds[i];
  const play = designer ? h("button", { class: "play", type: "button", "aria-label": `Play ${s.title}`, "aria-pressed": "false", onclick: async (ev) => {
    const b = ev.currentTarget;
    if (playing && playing.btn === b) { playing.stop(); return; }
    playing?.stop();
    const e = await getEngine();
    if (!e) { b.disabled = true; b.title = "The sound designer's engine isn't here yet"; return; }
    const done = () => { b.setAttribute("aria-pressed", "false"); b.textContent = "▶"; if (playing?.btn === b) playing = null; };
    playing = { btn: b, stop: () => { e.stop(); done(); } };
    b.setAttribute("aria-pressed", "true"); b.textContent = "■";
    try { e.load(s); await e.play(phraseOf(s)); } catch { /* (stopped, or it couldn't play) */ }
    if (playing?.btn === b) done();
  } }, "▶") : null;
  const open = designer && pk.url ? h("a", { class: "btn small", href: designerFor({ sound: pk.url(pk.pack.sounds[i]) }) }, "Open in the sound designer") : "";
  const fw = Object.keys(s.native ?? {});
  const layers = [s.classic && "classic", s.portable && (s.portable.kit ? "portable kit" : "portable"), ...fw.map((x) => `native ${x}`)].filter(Boolean).join(" · ");
  return h("div", { class: "snd", "data-sound": s.title },
    play,
    h("div", {}, h("div", { class: "t" }, s.title), h("div", { class: "m" }, [(s.tags ?? []).join(" "), s.license ?? pk.pack.license].filter(Boolean).join(" · "))),
    h("div", { class: "m c" }, s.category ?? ""),
    h("div", { class: "m l" }, layers),
    h("div", { class: "acts" }, open, h("button", { class: "btn small", type: "button", "aria-label": `Download ${s.title}`, onclick: () => save(soundFileName(s.title), writeSound(s), "application/json") }, ".fm1sound")));
}

function render() {
  const q = state.query.toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const pk of state.packs) {
    const hits = pk.sounds.map((s, i) => i).filter((i) => {
      const s = pk.sounds[i];
      if (state.category && s.category !== state.category) return false;
      const hay = [s.title, s.category, ...(s.tags ?? []), pk.pack.title, pk.entry.author, ...Object.keys(s.native ?? {})].join(" ").toLowerCase();
      return q.every((w) => hay.includes(w));
    });
    if (!hits.length) continue;
    const bank = (pk.pack.banks ?? []).find((b) => b.kind === "dx7-bank");
    out.push(h("div", { class: "pk", "data-pack": pk.entry.id },
      h("h3", {}, pk.pack.title),
      h("span", { class: "m" }, `${pk.entry.author} · ${pk.pack.license} · ${pk.sounds.length} sounds${pk.entry.for?.length ? ` · for ${pk.entry.for.join(", ")}` : ""}`),
      h("span", { class: "pa" },
        designer ? h("a", { class: "btn small", href: designerFor({ pack: pk.entry.fm1pack ?? `${pk.entry.folder}pack.json` }) }, "Open in the sound designer") : "",
        h("button", { class: "btn small", type: "button", onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true; try { save(`${pk.entry.id}.fm1pack`, await packZip(pk), "application/zip"); } finally { b.disabled = false; } } }, ".fm1pack"),
        bank && pk.files ? h("button", { class: "btn small", type: "button", onclick: () => save(`${pk.entry.id}.syx`, pk.files.get(bank.path), "application/octet-stream") }, "DX7 bank") : "")));
    out.push(...hits.map((i) => row(pk, i)));
  }
  $("list").replaceChildren(...(out.length ? out : [h("p", { class: "note" }, state.packs.length ? "No sound matches that. Try another word or every category." : "")]));
  $("count").textContent = `${state.packs.reduce((n, p) => n + p.sounds.length, 0)} sounds in ${state.packs.length} packs`;
}

if (!designer) $("list").classList.add("still");      // (no play column)
$("q").addEventListener("input", (e) => { state.query = e.target.value; render(); });
$("cat").append(...CATEGORIES.map((c) => h("option", { value: c }, c)));
$("cat").addEventListener("change", (e) => { state.category = e.target.value; render(); });

(async () => {
  let idx;
  try { idx = await (await fetch(INDEX)).json(); } catch { $("status").textContent = "The list of packs could not be read just now. Check your connection and reload."; $("list").replaceChildren(); return; }
  const got = await Promise.all((idx.packs ?? []).map((e) => readEntry(e).catch((err) => ({ failed: `${e.title} (${err.message})` }))));
  state.packs = got.filter((p) => !p.failed);
  const failed = got.filter((p) => p.failed).map((p) => p.failed);
  $("status").textContent = failed.length ? `Not reachable just now: ${failed.join(", ")}.` : "";
  render();
})();

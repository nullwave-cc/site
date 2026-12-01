// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// Move sounds to and from an FM-1, over Web MIDI (Chrome, Edge): the firmware recognised, its user sounds backed up as
// a .fm1pack (read only: nothing written to the device), and sounds loaded into it after a confirmation that names the
// slots they replace. DX7 voices go to any firmware or instrument that takes DX7 SysEx. Each firmware is an adapter of
// lib/js (src/adapters): only that firmware's own requests are sent, never an update.
import { decodeSyx, encodeVoice, readPackZip, readSound, toBase64, writePackZip } from "../lib/index.js";
import { midiLink } from "../lib/adapters/link.js";
import { Nullwave } from "../lib/adapters/nullwave.js";
import { Felucca } from "../lib/adapters/felucca.js";
import { sendVoices, voicesOf } from "../lib/adapters/dx7out.js";
import { emulators } from "./emu.js";

const params = new URLSearchParams(location.search);
const LABS = params.get("labs") === "1", EMU = params.has("emulator");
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
const say = (text, bad = false) => { const s = $("status"); s.textContent = text; s.dataset.bad = bad ? "1" : ""; };
const stamp = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");
const pick = (accept, multiple = true) => new Promise((resolve) => {
  const i = h("input", { type: "file", accept, multiple });
  i.addEventListener("change", () => resolve([...i.files]));
  i.click();
});

/** files -> sounds: .fm1sound.json, .fm1pack / .zip, a DX7 .syx (each voice a sound with its classic layer) */
async function soundsFrom(files) {
  const out = [], bad = [], packs = [];
  for (const f of files) {
    const b = new Uint8Array(await f.arrayBuffer());
    try {
      if (b[0] === 0x50 && b[1] === 0x4b) { const p = await readPackZip(b); packs.push(p.pack.title); out.push(...p.sounds); }
      else if (b[0] === 0xf0) out.push(...decodeSyx(b).flatMap((m) => m.voices).map((v) => ({ fm1sound: 1, title: v.name.trim() || "DX7 voice",
        classic: { kind: "dx7-voice", syx: toBase64(encodeVoice(v)) } })));
      else out.push(readSound(new TextDecoder().decode(b)));
    } catch (e) { bad.push(`${f.name}: ${e.message}`); }
  }
  // (one pack alone: its title goes with its sounds, for an FM-1 that keeps each slot's pack)
  return { sounds: out, bad, pack: files.length === 1 && packs.length === 1 ? packs[0] : "" };
}

function confirmDialog(title, lines, action) {
  return new Promise((resolve) => {
    const d = h("dialog", {}, h("h3", {}, title), h("ul", {}, lines.map((l) => h("li", {}, l))),
      h("div", { class: "btns" }, h("button", { class: "btn", type: "button", onclick: () => { d.close(); resolve(false); } }, "Cancel"),
        h("button", { class: "btn solid", type: "button", onclick: () => { d.close(); resolve(true); } }, action)));
    document.body.append(d);
    d.addEventListener("close", () => { d.remove(); resolve(false); });
    d.showModal();
  });
}

// ------------------------------------------------------------------ ports
let access = null, emu = EMU ? emulators() : null, link = null, device = null;
function pairs() {
  const out = [];
  if (access) {
    const outs = [...access.outputs.values()];
    for (const i of access.inputs.values()) { const o = outs.find((x) => x.name === i.name); if (o) out.push({ id: `midi:${i.id}`, name: i.name, input: i, output: o }); }
  }
  if (emu) for (const e of emu.list()) out.push({ id: `emu:${e.id}`, name: e.name, input: e.input, output: e.output });
  return out;
}
function showPorts() {
  const p = pairs(), sel = $("port"), was = sel.value;
  sel.replaceChildren(...(p.length ? p.map((x) => h("option", { value: x.id }, x.name)) : [h("option", { value: "" }, "No MIDI device found")]));
  if (p.some((x) => x.id === was)) sel.value = was;
  $("connect").disabled = !p.length;
}
$("allow").addEventListener("click", async () => {
  if (!navigator.requestMIDIAccess) { say("This browser has no Web MIDI: use Chrome or Edge on a computer.", true); return; }
  try { access = await navigator.requestMIDIAccess({ sysex: true }); } catch { say("MIDI access was not allowed. Allow MIDI and SysEx for this page, then try again.", true); return; }
  access.onstatechange = showPorts;
  showPorts();
  say("Now pick your FM-1 and connect.");
});
if (emu) { emu.onchange(showPorts); setTimeout(showPorts, 300); }

$("connect").addEventListener("click", async () => {
  const p = pairs().find((x) => x.id === $("port").value);
  if (!p) return;
  link?.close?.();
  link = midiLink(p.input, p.output, { timeout: 2000 });
  say(`Asking ${p.name} which firmware it runs…`);
  device = null;
  const nw = await Nullwave.detect(link);
  if (nw) { device = { kind: "nullwave", info: nw, api: new Nullwave(link) }; }
  else if (LABS) { const fl = await Felucca.detect(link); if (fl) device = { kind: "felucca", info: fl, api: new Felucca(link) }; }
  renderDevice(p.name);
});

// ------------------------------------------------------------------ a recognised firmware: back up, load
function renderDevice(portName) {
  const panel = $("device");
  if (!device) {
    panel.replaceChildren(h("h3", {}, portName), h("p", { class: "note" },
      "This device didn't say which firmware it runs, or runs one this page can't load sounds into yet. If it takes DX7 SysEx, you can still send it DX7 voices below."));
    say("");
    return;
  }
  const { info, api, kind } = device;
  const prog = h("progress", { max: 1, value: 0, hidden: true });
  const busy = async (what, f) => {
    for (const b of panel.querySelectorAll("button")) b.disabled = true;
    prog.hidden = false; prog.value = 0;
    try { await f((d, t) => { prog.value = t ? d / t : 0; }); }
    catch (e) { say(`${what}: ${e.message}`, true); }
    finally { for (const b of panel.querySelectorAll("button")) b.disabled = false; prog.hidden = true; }
  };
  const backup = () => busy("Backing up", async (progress) => {
    say("Reading the user sounds…");
    const got = await api.backup(progress);
    if (!got.sounds.length) { say("The user slots are empty: nothing to back up."); return; }
    const name = `${kind}-user-sounds-${stamp()}.fm1pack`;
    save(name, writePackZip({ pack: { title: `${info.name} user sounds`, license: "own", description: `Backed up from ${info.name} ${info.version}.`,
      sounds: got.sounds.map((s, i) => `sounds/${String(got.slots[i] + 1).padStart(2, "0")}-${s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sound"}.fm1sound.json`) },
      sounds: got.sounds, licence: "These sounds belong to whoever made them.\n" }), "application/zip");
    say(`Backed up ${got.sounds.length} user sound${got.sounds.length > 1 ? "s" : ""} to ${name}. Nothing was written to the device.`);
  });
  const load = () => busy("Loading", async (progress) => {
    const files = await pick(".json,.fm1pack,.zip,.syx");
    if (!files.length) return;
    const { sounds, bad, pack } = await soundsFrom(files);
    if (!sounds.length) { say(bad.join("; ") || "No sounds in those files.", true); return; }
    const plan = await api.plan(sounds, 1, { pack });
    const go = plan.items.filter((x) => x.slot !== null);
    const lines = [...go.map((x) => `${kind === "nullwave" ? "USER" : "U"} ${x.slot + 1}: ${x.sound.title}`),
      ...plan.items.filter((x) => x.slot === null).map((x) => `Not loaded: ${x.sound.title} (${x.why})`), ...bad.map((b) => `Not read: ${b}`)];
    if (!go.length) { say(`None of these sounds can go to this firmware: ${plan.items.map((x) => `${x.sound.title} (${x.why})`).join("; ")}`, true); return; }
    lines.unshift(plan.replaced.length ? `Replaced, holding something now: ${plan.replaced.join(", ")}.` : "Those slots are empty now.");
    if (!(await confirmDialog(`Load ${go.length} sound${go.length > 1 ? "s" : ""} into ${info.name}?`, lines, "Load into the device"))) { say("Nothing was loaded."); return; }
    const n = await api.load(plan, progress);
    say(`Loaded ${n} sound${n > 1 ? "s" : ""} into the user slots.`);
  });
  panel.replaceChildren(
    h("h3", {}, `${info.name} ${info.version}`),
    h("div", { class: "kv" }, `${portName} · ${kind === "nullwave" ? `${info.protocol} · ${info.identity}` : "labs: not yet tried on a real device"}`),
    h("p", { class: "note" }, kind === "nullwave"
      ? "Stop the FM-1 first. A backup reads each user slot through the selected channel and puts the channel's sound back: nothing is written to the FM-1. Loading asks first and names the slots that change."
      : "Reads the user presets with UP_LIST and UP_GET; loads with UP_PUT."),
    h("div", { class: "btns", style: "margin-top:18px" }, h("button", { class: "btn", type: "button", onclick: backup }, "Back up its sounds"),
      h("button", { class: "btn solid", type: "button", onclick: load }, "Load sounds…")), prog);
  say(`Connected: ${info.name} ${info.version}.`);
}

// ------------------------------------------------------------------ DX7 voices to any device
$("dx7").addEventListener("click", async () => {
  const p = pairs().find((x) => x.id === $("port").value);
  if (!p) { say("Allow MIDI and pick a device first.", true); return; }
  const files = await pick(".json,.fm1pack,.zip,.syx");
  if (!files.length) return;
  const { sounds } = await soundsFrom(files);
  const v = voicesOf(sounds);
  if (!v.length) { say("None of these sounds has a DX7 voice.", true); return; }
  const kind = v.length > 1 ? "bank" : "voice", ch = Number($("dx7ch").value) || 1;
  const lines = kind === "bank" ? [`One 32-voice bank: ${v.map((x) => x.voice.name.trim()).join(", ")}${v.length < 32 ? `; the other ${32 - v.length} places INIT VOICE` : ""}.`, "A bank replaces the device's whole voice bank (or its bank slots)."]
    : [`One voice, ${v[0].voice.name.trim()}: it replaces the device's edit buffer (the sound being played).`];
  if (v.length > 32) { say("A bank holds 32 voices: pick fewer.", true); return; }
  if (!(await confirmDialog(`Send DX7 ${kind === "bank" ? "bank" : "voice"} to ${p.name}, MIDI channel ${ch}?`, lines, "Send"))) { say("Nothing was sent."); return; }
  await sendVoices((b) => p.output.send(b), sounds, { kind, channel: ch });
  say(`Sent ${kind === "bank" ? `a bank of ${v.length} voice${v.length > 1 ? "s" : ""}` : "one voice"} on channel ${ch}. A DX7 doesn't answer: check the device.`);
});
$("dx7ch").append(...Array.from({ length: 16 }, (_, k) => h("option", { value: k + 1 }, `Channel ${k + 1}`)));
if (!navigator.requestMIDIAccess && !emu) say("This browser has no Web MIDI: use Chrome or Edge on a computer.", true);

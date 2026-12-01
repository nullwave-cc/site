// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// A browser emulator of a firmware on this same site (fm1's emulator page: BroadcastChannel "fm1-emu") as a MIDI port
// pair, for ?emulator. It speaks "who" / "here" / "gone" / "to" / "from" messages, as the emulator page does.
export function emulators() {
  if (typeof BroadcastChannel === "undefined") return null;
  const ch = new BroadcastChannel("fm1-emu");
  const found = new Map(), listeners = new Set();
  ch.onmessage = (ev) => {
    const m = ev.data || {};
    if (m.t === "here" && m.emu && !found.has(m.emu)) {
      const ins = new Set();
      const input = { name: m.name || "FM-1 (emulator)", addEventListener: (t, f) => ins.add(f), removeEventListener: (t, f) => ins.delete(f), fire: (d) => ins.forEach((f) => f({ data: d })) };
      const output = { name: input.name, send: (data) => ch.postMessage({ t: "to", emu: m.emu, data: Uint8Array.from(data) }) };
      found.set(m.emu, { id: m.emu, name: input.name, input, output });
      listeners.forEach((f) => f());
    } else if (m.t === "from" && found.has(m.emu)) found.get(m.emu).input.fire(Uint8Array.from(m.data ?? []));
    else if (m.t === "gone" && found.delete(m.emu)) listeners.forEach((f) => f());
  };
  ch.postMessage({ t: "who" });
  return { list: () => [...found.values()], onchange: (f) => listeners.add(f), who: () => ch.postMessage({ t: "who" }) };
}

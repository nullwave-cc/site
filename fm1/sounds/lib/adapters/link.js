// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// A request and its answer over a MIDI port, for the adapters. A port is anything with send(bytes) and a way to hear
// what comes back: a Web MIDI output and input pair (midiPort), or a fake device in the tests (it calls hear()).
// One request at a time, as the devices want it: the next one waits for the last answer (or its timeout).

export class LinkError extends Error {}

export class Link {
  /** send(Uint8Array); call hear(bytes) with every SysEx message that comes in */
  constructor(send, { timeout = 1500 } = {}) {
    this.sendRaw = send;
    this.timeout = timeout;
    this.waiting = null;          // { match, resolve, reject, timer }
    this.queue = Promise.resolve();
    this.listeners = new Set();
  }

  /** a message from the device */
  hear(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    if (b[0] !== 0xf0) return;
    const w = this.waiting;
    if (w) {
      let got;
      try { got = w.match(b); } catch (e) { got = undefined; }
      if (got !== undefined && got !== null) { clearTimeout(w.timer); this.waiting = null; w.resolve(got); return; }
    }
    for (const f of this.listeners) f(b);
  }

  /** listen to messages no request took (pushes) */
  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); }

  /** send bytes, then wait for the first message match() returns something for (its value), or throw on timeout */
  request(bytes, match, { timeout = this.timeout } = {}) {
    const run = () => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting = null; reject(new LinkError("no answer")); }, timeout);
      this.waiting = { match, resolve, reject, timer };
      try { this.sendRaw(Uint8Array.from(bytes)); } catch (e) { clearTimeout(timer); this.waiting = null; reject(e); }
    });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** send bytes and wait for no answer */
  post(bytes) {
    const p = this.queue.then(() => this.sendRaw(Uint8Array.from(bytes)));
    this.queue = p.catch(() => undefined);
    return p;
  }
}

/** a Web MIDI input and output as a Link (the input's other listeners are left alone) */
export function midiLink(input, output, opts) {
  const link = new Link((b) => output.send(b), opts);
  const f = (e) => link.hear(e.data);
  input.addEventListener("midimessage", f);
  link.close = () => input.removeEventListener("midimessage", f);
  return link;
}

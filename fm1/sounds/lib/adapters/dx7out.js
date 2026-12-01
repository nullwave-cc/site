// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// DX7 SysEx out, for any firmware (or instrument) that takes DX7 voices: the sounds' classic dx7-voice layers sent as
// single voices (each replaces the edit buffer: the last one sent is the one heard) or together as one 32-voice
// bank. Nothing is read back: a DX7 does not answer, so the page says what was sent.
import { decodeSyx, encodeBank } from "../dx7.js";
import { fromBase64 } from "../sound.js";

export const ID = "dx7";

/** the sounds that carry a DX7 voice -> [{ sound, voice, bytes }] */
export function voicesOf(sounds) {
  return sounds.filter((s) => s.classic?.kind === "dx7-voice").map((s) => {
    const bytes = fromBase64(s.classic.syx);
    return { sound: s, voice: decodeSyx(bytes)[0].voices[0], bytes };
  });
}

/** the voices as one bank dump (32 at most; the places left: INIT VOICE), on MIDI channel 1..16 */
export function bankOf(sounds, channel = 1) {
  const v = voicesOf(sounds);
  if (!v.length) throw new Error("none of these sounds has a DX7 voice");
  if (v.length > 32) throw new Error("a bank holds 32 voices: pick fewer");
  return encodeBank(v.map((x) => x.voice), (channel - 1) & 15);
}

/** send: (bytes) => void, e.g. a Web MIDI output's send. kind "bank" (one message) or "voice" (each voice, spaced) */
export async function sendVoices(send, sounds, { kind = "bank", channel = 1, gapMs = 150 } = {}) {
  if (kind === "bank") { send(bankOf(sounds, channel)); return 1; }
  const v = voicesOf(sounds);
  for (const [k, x] of v.entries()) {
    const b = x.bytes.slice();
    b[2] = (channel - 1) & 15;
    send(b);
    if (k < v.length - 1) await new Promise((r) => setTimeout(r, gapMs));
  }
  return v.length;
}

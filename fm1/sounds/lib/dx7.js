// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// DX7 SysEx: a single voice (VCED, 163 bytes) and a 32-voice bank (VMEM, 4104 bytes), every field, both ways. The
// bytes are the DX7's own, so a voice read here and written again is the same message.
//
// A voice: { name, algorithm (1..32), feedback (0..7), oscKeySync (0/1), transpose (0..48, 24 = C3),
//   pitchEg: { rates[4], levels[4] }, lfo: { speed, delay, pmd, amd, sync, wave (0..5), pms (0..7) },
//   ops: [OP1 .. OP6] each { rates[4], levels[4], breakPoint, leftDepth, rightDepth, leftCurve, rightCurve,
//   rateScaling, ampModSens, velocitySens, outputLevel, mode (0 ratio, 1 fixed), coarse, fine, detune (0..14, 7 none) } }
// In the data OP6 comes first; here ops[0] is always OP1.

export const VCED_BYTES = 163, VCED_DATA = 155, VMEM_BYTES = 4104, VMEM_DATA = 4096, VMEM_VOICES = 32;

export class Dx7Error extends Error {}

const c = (v, hi) => Math.max(0, Math.min(hi, Math.round(Number(v) || 0)));
const NAME = (s) => Array.from({ length: 10 }, (_, k) => { const x = String(s ?? "").charCodeAt(k); return x >= 32 && x < 127 ? x : 32; });
const nameOf = (d, at) => String.fromCharCode(...Array.from({ length: 10 }, (_, k) => (d[at + k] >= 32 && d[at + k] < 127 ? d[at + k] : 32)));

/** the DX7's checksum of a data block: the byte that makes its sum 0 in 7 bits */
export const checksum = (d) => { let s = 0; for (const x of d) s += x; return (128 - (s & 0x7f)) & 0x7f; };

/** the DX7's INIT VOICE */
export function initVoice() {
  return { name: "INIT VOICE", algorithm: 1, feedback: 0, oscKeySync: 1, transpose: 24,
    pitchEg: { rates: [99, 99, 99, 99], levels: [50, 50, 50, 50] },
    lfo: { speed: 35, delay: 0, pmd: 0, amd: 0, sync: 1, wave: 0, pms: 3 },
    ops: Array.from({ length: 6 }, (_, o) => ({ rates: [99, 99, 99, 99], levels: [99, 99, 99, 0], breakPoint: 39, leftDepth: 0,
      rightDepth: 0, leftCurve: 0, rightCurve: 0, rateScaling: 0, ampModSens: 0, velocitySens: 0, outputLevel: o === 0 ? 99 : 0,
      mode: 0, coarse: 1, fine: 0, detune: 7 })) };
}

/** the 155 data bytes of a single voice -> a voice */
export function voiceFromVced(d) {
  if (d.length < VCED_DATA) throw new Dx7Error(`a DX7 voice has ${VCED_DATA} data bytes`);
  const ops = Array.from({ length: 6 }, (_, o) => {
    const s = (5 - o) * 21;
    return { rates: [d[s], d[s + 1], d[s + 2], d[s + 3]], levels: [d[s + 4], d[s + 5], d[s + 6], d[s + 7]], breakPoint: d[s + 8],
      leftDepth: d[s + 9], rightDepth: d[s + 10], leftCurve: d[s + 11], rightCurve: d[s + 12], rateScaling: d[s + 13],
      ampModSens: d[s + 14], velocitySens: d[s + 15], outputLevel: d[s + 16], mode: d[s + 17], coarse: d[s + 18], fine: d[s + 19],
      detune: d[s + 20] };
  });
  return { name: nameOf(d, 145), algorithm: (d[134] & 31) + 1, feedback: d[135] & 7, oscKeySync: d[136] & 1, transpose: d[144],
    pitchEg: { rates: [...d.slice(126, 130)], levels: [...d.slice(130, 134)] },
    lfo: { speed: d[137], delay: d[138], pmd: d[139], amd: d[140], sync: d[141] & 1, wave: d[142], pms: d[143] }, ops };
}

/** a voice -> its 155 data bytes */
export function vcedFromVoice(v) {
  const d = new Uint8Array(VCED_DATA);
  v.ops.forEach((op, o) => {
    const s = (5 - o) * 21;
    d.set([...op.rates.map((x) => c(x, 99)), ...op.levels.map((x) => c(x, 99)), c(op.breakPoint, 99), c(op.leftDepth, 99),
      c(op.rightDepth, 99), c(op.leftCurve, 3), c(op.rightCurve, 3), c(op.rateScaling, 7), c(op.ampModSens, 3), c(op.velocitySens, 7),
      c(op.outputLevel, 99), c(op.mode, 1), c(op.coarse, 31), c(op.fine, 99), c(op.detune, 14)], s);
  });
  d.set([...v.pitchEg.rates.map((x) => c(x, 99)), ...v.pitchEg.levels.map((x) => c(x, 99)), c(v.algorithm - 1, 31), c(v.feedback, 7),
    c(v.oscKeySync, 1), c(v.lfo.speed, 99), c(v.lfo.delay, 99), c(v.lfo.pmd, 99), c(v.lfo.amd, 99), c(v.lfo.sync, 1), c(v.lfo.wave, 5),
    c(v.lfo.pms, 7), c(v.transpose, 48)], 126);
  d.set(NAME(v.name), 145);
  return d;
}

/** a voice -> a whole single voice dump: F0 43 0n 00 01 1B, the data, the checksum, F7 */
export function encodeVoice(v, channel = 0) {
  const d = vcedFromVoice(v);
  return Uint8Array.from([0xf0, 0x43, channel & 15, 0x00, 0x01, 0x1b, ...d, checksum(d), 0xf7]);
}

/** a packed voice of a bank (128 bytes) -> a voice */
export function voiceFromVmem(p) {
  const ops = Array.from({ length: 6 }, (_, o) => {
    const s = (5 - o) * 17;
    return { rates: [p[s], p[s + 1], p[s + 2], p[s + 3]], levels: [p[s + 4], p[s + 5], p[s + 6], p[s + 7]], breakPoint: p[s + 8],
      leftDepth: p[s + 9], rightDepth: p[s + 10], leftCurve: p[s + 11] & 3, rightCurve: (p[s + 11] >> 2) & 3, rateScaling: p[s + 12] & 7,
      detune: (p[s + 12] >> 3) & 15, ampModSens: p[s + 13] & 3, velocitySens: (p[s + 13] >> 2) & 7, outputLevel: p[s + 14],
      mode: p[s + 15] & 1, coarse: (p[s + 15] >> 1) & 31, fine: p[s + 16] };
  });
  return { name: nameOf(p, 118), algorithm: (p[110] & 31) + 1, feedback: p[111] & 7, oscKeySync: (p[111] >> 3) & 1, transpose: p[117],
    pitchEg: { rates: [...p.slice(102, 106)], levels: [...p.slice(106, 110)] },
    lfo: { speed: p[112], delay: p[113], pmd: p[114], amd: p[115], sync: p[116] & 1, wave: (p[116] >> 1) & 7, pms: (p[116] >> 4) & 7 }, ops };
}

/** a voice -> its packed 128 bytes in a bank */
export function vmemFromVoice(v) {
  const p = new Uint8Array(128);
  v.ops.forEach((op, o) => {
    const s = (5 - o) * 17;
    p.set([...op.rates.map((x) => c(x, 99)), ...op.levels.map((x) => c(x, 99)), c(op.breakPoint, 99), c(op.leftDepth, 99),
      c(op.rightDepth, 99), c(op.leftCurve, 3) | (c(op.rightCurve, 3) << 2), c(op.rateScaling, 7) | (c(op.detune, 14) << 3),
      c(op.ampModSens, 3) | (c(op.velocitySens, 7) << 2), c(op.outputLevel, 99), c(op.mode, 1) | (c(op.coarse, 31) << 1), c(op.fine, 99)], s);
  });
  p.set([...v.pitchEg.rates.map((x) => c(x, 99)), ...v.pitchEg.levels.map((x) => c(x, 99)), c(v.algorithm - 1, 31),
    c(v.feedback, 7) | (c(v.oscKeySync, 1) << 3), c(v.lfo.speed, 99), c(v.lfo.delay, 99), c(v.lfo.pmd, 99), c(v.lfo.amd, 99),
    c(v.lfo.sync, 1) | (c(v.lfo.wave, 5) << 1) | (c(v.lfo.pms, 7) << 4), c(v.transpose, 48)], 102);
  p.set(NAME(v.name), 118);
  return p;
}

/** up to 32 voices -> a bank dump: F0 43 0n 09 20 00, 32 packed voices, the checksum, F7 (places left: INIT VOICE) */
export function encodeBank(voices, channel = 0) {
  if (voices.length > VMEM_VOICES) throw new Dx7Error(`a bank holds ${VMEM_VOICES} voices`);
  const d = new Uint8Array(VMEM_DATA);
  for (let i = 0; i < VMEM_VOICES; i++) d.set(vmemFromVoice(voices[i] ?? initVoice()), i * 128);
  return Uint8Array.from([0xf0, 0x43, channel & 15, 0x09, 0x20, 0x00, ...d, checksum(d), 0xf7]);
}

/** the DX7 messages in some bytes (a .syx file) -> [{ kind: "dx7-voice" | "dx7-bank", channel, voices }]; other
 *  messages are skipped, a wrong checksum throws */
export function decodeSyx(b) {
  const out = [];
  for (let i = 0; i < b.length; i++) {
    if (b[i] !== 0xf0) continue;
    const end = b.indexOf(0xf7, i);
    if (end < 0) break;
    const m = b.subarray(i, end + 1);
    i = end;
    if (m[1] !== 0x43 || m[2] & 0xf0) continue;
    if (m.length === VCED_BYTES && m[3] === 0 && m[4] === 1 && m[5] === 0x1b) {
      const d = m.subarray(6, 6 + VCED_DATA);
      if (checksum(d) !== m[6 + VCED_DATA]) throw new Dx7Error("a DX7 voice whose checksum does not match");
      out.push({ kind: "dx7-voice", channel: m[2], voices: [voiceFromVced(d)] });
    } else if (m.length === VMEM_BYTES && m[3] === 9 && m[4] === 0x20 && m[5] === 0) {
      const d = m.subarray(6, 6 + VMEM_DATA);
      if (checksum(d) !== m[6 + VMEM_DATA]) throw new Dx7Error("a DX7 bank whose checksum does not match");
      out.push({ kind: "dx7-bank", channel: m[2], voices: Array.from({ length: VMEM_VOICES }, (_, k) => voiceFromVmem(d.subarray(k * 128, k * 128 + 128))) });
    }
  }
  return out;
}

/** a classic layer's check, as the standard's tools/check.mjs does it: null when right, else what is wrong */
export function checkClassic(kind, b) {
  if (b.length < 3 || b[0] !== 0xf0 || b[b.length - 1] !== 0xf7) return "classic: syx must run from F0 to F7";
  const fixed = { "dx7-voice": [[0x00, 0x01, 0x1b], VCED_DATA, VCED_BYTES], "dx7-bank": [[0x09, 0x20, 0x00], VMEM_DATA, VMEM_BYTES] }[kind];
  if (fixed) {
    const [head, n, total] = fixed;
    if (b.length !== total) return `classic: a ${kind} is ${total} bytes, this one ${b.length}`;
    if (b[1] !== 0x43 || b[2] & 0xf0 || b[3] !== head[0] || b[4] !== head[1] || b[5] !== head[2]) return `classic: not a ${kind} header`;
    if (checksum(b.subarray(6, 6 + n)) !== b[6 + n]) return "classic: checksum does not match";
  }
  for (let i = 1; i < b.length - 1; i++) if (b[i] > 0x7f) return "classic: a data byte above 7F";
  return null;
}

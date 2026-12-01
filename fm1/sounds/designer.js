// nullwave fm1 sounds and the sound designer (the editor, /fm1/editor/) with its engine (/fm1/engine/): one switch.
// Off until both are live, so no link to them ships before they work. ?designer=1 turns it on in this tab, for trying.
export const DESIGNER = false;
export const on = DESIGNER || new URLSearchParams(location.search).get("designer") === "1";

/** the designer, opened with a sound (a .fm1sound.json's URL) or a pack (its pack.json's or .fm1pack's URL) */
export const designerFor = ({ sound, pack } = {}) =>
  `/fm1/editor/${sound ? `?sound=${encodeURIComponent(sound)}` : pack ? `?pack=${encodeURIComponent(pack)}` : ""}`;

/** the phrase a sound is heard with, by what it is */
const PHRASE = { bass: "bass", pad: "pad", drone: "pad", strings: "pad", texture: "pad", organ: "pad", arp: "arp", pluck: "arp",
  drums: "drums", percussion: "drums" };
export const phraseOf = (sound) => PHRASE[sound?.category] ?? "note";

let engine = null, ctx = null;
/** the engine, loaded once when first played; null when it can't be (not there yet, no Web Audio) */
export async function getEngine() {
  if (!on) return null;
  if (engine) return engine;
  try {
    const m = await import("/fm1/engine/index.js");
    ctx = ctx ?? new AudioContext();
    engine = await m.createEngine(ctx);
    return engine;
  } catch { return null; }
}

// pages: what only shows with the designer ([data-designer]) shows now
if (on) for (const e of document.querySelectorAll("[data-designer]")) e.hidden = false;

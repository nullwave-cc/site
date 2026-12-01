The FM-1 sounds library for nullwave's sounds pages, MIT licence (LICENSE).

- The core (index.js, sound.js, pack.js, dx7.js, validate.js, zip.js, schemas.js) is a copy of fm1-sounds, the FM-1
  sounds standard's reference library, from https://github.com/nullwave-cc/fm1-sounds-standard/tree/main/lib/js
  (draft 0.3). Update it from there; don't edit it here.
- adapters/ (nullwave, fm1base, link, dx7out, felucca) talk to devices over MIDI for Send to FM-1. They are nullwave's
  tools, not part of the standard: they came from the standard's repository (lib/js/src/adapters, up to commit
  2c3ed9a) and are kept here until the editor's sound designer takes them over.

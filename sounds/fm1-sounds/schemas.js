// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// The standard's schemas (schema/ at the top of the repository), made by npm run schemas: do not edit here.
export const SOUND_SCHEMA = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://github.com/nullwave-cc/fm1-sounds-standard/schema/fm1sound-1.json",
  "title": "FM-1 sound",
  "type": "object",
  "required": [
    "fm1sound",
    "title"
  ],
  "anyOf": [
    {
      "required": [
        "classic"
      ],
      "properties": {
        "classic": {
          "type": "object"
        }
      }
    },
    {
      "required": [
        "portable"
      ],
      "properties": {
        "portable": {
          "type": "object"
        }
      }
    },
    {
      "required": [
        "native"
      ],
      "properties": {
        "native": {
          "type": "object",
          "minProperties": 1
        }
      }
    }
  ],
  "properties": {
    "fm1sound": {
      "const": 1
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64
    },
    "author": {
      "type": "string"
    },
    "license": {
      "type": "string"
    },
    "category": {
      "enum": [
        "bass",
        "lead",
        "pad",
        "keys",
        "pluck",
        "arp",
        "bell",
        "organ",
        "strings",
        "brass",
        "voice",
        "drums",
        "percussion",
        "texture",
        "drone",
        "fx",
        "hit",
        "other"
      ]
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[a-z0-9][a-z0-9 -]*$"
      }
    },
    "comment": {
      "type": "string"
    },
    "preview": {
      "type": "string"
    },
    "classic": {
      "type": [
        "object",
        "null"
      ],
      "required": [
        "kind",
        "syx"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$"
        },
        "syx": {
          "type": "string",
          "pattern": "^[A-Za-z0-9+/]+={0,2}$"
        }
      }
    },
    "portable": {
      "type": [
        "object",
        "null"
      ],
      "properties": {
        "voice": {
          "type": "object",
          "properties": {
            "mode": {
              "enum": [
                "poly",
                "mono",
                "legato"
              ]
            },
            "glide_s": {
              "type": "number",
              "minimum": 0,
              "maximum": 10
            },
            "unison": {
              "type": "integer",
              "minimum": 1,
              "maximum": 8
            },
            "unison_detune_cents": {
              "type": "number",
              "minimum": 0,
              "maximum": 100
            },
            "bend_semi": {
              "type": "number",
              "minimum": 0,
              "maximum": 24
            }
          }
        },
        "osc": {
          "type": "array",
          "maxItems": 4,
          "items": {
            "type": "object",
            "properties": {
              "wave": {
                "enum": [
                  "sine",
                  "triangle",
                  "saw",
                  "square",
                  "pulse",
                  "noise",
                  "sample"
                ]
              },
              "width": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "level_db": {
                "type": "number",
                "minimum": -96,
                "maximum": 12
              },
              "tune_semi": {
                "type": "number",
                "minimum": -96,
                "maximum": 96
              },
              "fine_cents": {
                "type": "number",
                "minimum": -100,
                "maximum": 100
              },
              "sync": {
                "type": "boolean"
              },
              "fm": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "sfz": {
                "type": "string"
              }
            },
            "if": {
              "properties": {
                "wave": {
                  "const": "sample"
                }
              },
              "required": [
                "wave"
              ]
            },
            "then": {
              "required": [
                "sfz"
              ]
            }
          }
        },
        "noise": {
          "type": "object",
          "properties": {
            "level_db": {
              "type": "number",
              "minimum": -96,
              "maximum": 12
            },
            "color": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            }
          }
        },
        "filter": {
          "type": "object",
          "properties": {
            "type": {
              "enum": [
                "lowpass",
                "highpass",
                "bandpass",
                "notch",
                "off"
              ]
            },
            "slope_db": {
              "enum": [
                12,
                24
              ]
            },
            "cutoff_hz": {
              "type": "number",
              "minimum": 0.01,
              "maximum": 20000
            },
            "resonance": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "env_semi": {
              "type": "number",
              "minimum": -96,
              "maximum": 96
            },
            "keytrack": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "drive": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            }
          }
        },
        "amp_env": {
          "type": "object",
          "properties": {
            "attack_s": {
              "type": "number",
              "minimum": 0,
              "maximum": 60
            },
            "decay_s": {
              "type": "number",
              "minimum": 0,
              "maximum": 60
            },
            "sustain": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "release_s": {
              "type": "number",
              "minimum": 0,
              "maximum": 60
            }
          }
        },
        "filter_env": {
          "type": "object",
          "properties": {
            "attack_s": {
              "type": "number",
              "minimum": 0,
              "maximum": 60
            },
            "decay_s": {
              "type": "number",
              "minimum": 0,
              "maximum": 60
            },
            "sustain": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "release_s": {
              "type": "number",
              "minimum": 0,
              "maximum": 60
            }
          }
        },
        "lfo": {
          "type": "array",
          "maxItems": 2,
          "items": {
            "type": "object",
            "properties": {
              "wave": {
                "enum": [
                  "sine",
                  "triangle",
                  "saw",
                  "square",
                  "random"
                ]
              },
              "rate_hz": {
                "type": "number",
                "minimum": 0.01,
                "maximum": 100
              },
              "sync": {
                "type": "string",
                "pattern": "^(1/16|1/8|1/4|1/2|1|2)[td]?$"
              },
              "to": {
                "enum": [
                  "pitch",
                  "cutoff",
                  "amp",
                  "pan",
                  "width"
                ]
              },
              "depth": {
                "type": "number"
              },
              "unit": {
                "enum": [
                  "semi",
                  "db",
                  "amount"
                ]
              },
              "delay_s": {
                "type": "number",
                "minimum": 0,
                "maximum": 60
              }
            }
          }
        },
        "velocity": {
          "type": "object",
          "properties": {
            "to_amp": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "to_cutoff": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            }
          }
        },
        "fx": {
          "type": "object",
          "properties": {
            "drive": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "chorus": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "delay": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            },
            "reverb": {
              "type": "number",
              "minimum": 0,
              "maximum": 1
            }
          }
        },
        "level_db": {
          "type": "number",
          "minimum": -96,
          "maximum": 12
        },
        "pan": {
          "type": "number",
          "minimum": -1,
          "maximum": 1
        },
        "kit": {
          "type": "array",
          "maxItems": 128,
          "items": {
            "type": "object",
            "required": [
              "note"
            ],
            "properties": {
              "note": {
                "type": "integer",
                "minimum": 0,
                "maximum": 127
              },
              "drum": {
                "enum": [
                  "kick",
                  "snare",
                  "clap",
                  "rim",
                  "hat-closed",
                  "hat-open",
                  "hat-pedal",
                  "tom-low",
                  "tom-mid",
                  "tom-high",
                  "cymbal",
                  "ride",
                  "cowbell",
                  "clave",
                  "shaker",
                  "tambourine",
                  "conga",
                  "perc",
                  "noise",
                  "other"
                ]
              },
              "tune_semi": {
                "type": "number",
                "minimum": -96,
                "maximum": 96
              },
              "decay_s": {
                "type": "number",
                "minimum": 0,
                "maximum": 60
              },
              "tone": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "snappy": {
                "type": "number",
                "minimum": 0,
                "maximum": 1
              },
              "level_db": {
                "type": "number",
                "minimum": -96,
                "maximum": 12
              },
              "pan": {
                "type": "number",
                "minimum": -1,
                "maximum": 1
              },
              "choke": {
                "type": "integer",
                "minimum": 1,
                "maximum": 16
              },
              "sfz": {
                "type": "string"
              }
            }
          }
        }
      }
    },
    "native": {
      "type": "object",
      "propertyNames": {
        "pattern": "^[a-z0-9][a-z0-9-]*$"
      },
      "additionalProperties": {
        "type": "object"
      }
    }
  }
};
export const PACK_SCHEMA = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://github.com/nullwave-cc/fm1-sounds-standard/schema/fm1pack-1.json",
  "title": "FM-1 sound pack",
  "type": "object",
  "required": [
    "fm1pack",
    "title",
    "license",
    "sounds"
  ],
  "properties": {
    "fm1pack": {
      "const": 1
    },
    "title": {
      "type": "string",
      "minLength": 1
    },
    "version": {
      "type": "string"
    },
    "author": {
      "type": "string"
    },
    "license": {
      "type": "string"
    },
    "rights": {
      "type": "string",
      "pattern": "^(own|own: .+|CC0: .+|public domain: .+|licensed: .+)$"
    },
    "description": {
      "type": "string"
    },
    "sounds": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string",
        "pattern": "\\.fm1sound\\.json$"
      }
    },
    "banks": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "kind",
          "path"
        ],
        "properties": {
          "kind": {
            "type": "string"
          },
          "path": {
            "type": "string"
          }
        }
      }
    },
    "native": {
      "type": "object",
      "propertyNames": {
        "pattern": "^[a-z0-9][a-z0-9-]*$"
      },
      "additionalProperties": {
        "type": "object"
      }
    }
  }
};

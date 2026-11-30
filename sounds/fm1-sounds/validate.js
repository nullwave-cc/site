// SPDX-License-Identifier: MIT
// Copyright (c) 2026 nullwave contributors
// The part of JSON Schema (draft-07) the standard's schemas use, with nothing to install: type, const, enum, required,
// properties, additionalProperties, propertyNames, items, minItems, maxItems, minProperties, minimum, maximum,
// minLength, maxLength, pattern, anyOf, if/then. validate() -> the problems, each "path: what" ([] when it is valid).

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
const isType = (v, t) => (t === "number" ? typeof v === "number" && Number.isFinite(v) : t === "integer" ? Number.isInteger(v) : typeOf(v) === t);

export function validate(v, s, path = "") {
  const out = [];
  const at = path || "(top)";
  if (s.type !== undefined) {
    const ts = [].concat(s.type);
    if (!ts.some((t) => isType(v, t))) return [`${at}: should be ${ts.join(" or ")}`];
  }
  if ("const" in s && v !== s.const) out.push(`${at}: should be ${JSON.stringify(s.const)}`);
  if (s.enum && !s.enum.includes(v)) out.push(`${at}: should be one of ${s.enum.join(", ")}`);
  if (typeof v === "string") {
    if (s.minLength !== undefined && v.length < s.minLength) out.push(`${at}: shorter than ${s.minLength}`);
    if (s.maxLength !== undefined && v.length > s.maxLength) out.push(`${at}: longer than ${s.maxLength}`);
    if (s.pattern && !new RegExp(s.pattern, "u").test(v)) out.push(`${at}: does not match ${s.pattern}`);
  }
  if (typeof v === "number") {
    if (s.minimum !== undefined && v < s.minimum) out.push(`${at}: below ${s.minimum}`);
    if (s.maximum !== undefined && v > s.maximum) out.push(`${at}: above ${s.maximum}`);
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) out.push(`${at}: fewer than ${s.minItems} items`);
    if (s.maxItems !== undefined && v.length > s.maxItems) out.push(`${at}: more than ${s.maxItems} items`);
    if (s.items) v.forEach((x, i) => out.push(...validate(x, s.items, `${path}[${i}]`)));
  }
  if (typeOf(v) === "object") {
    for (const k of s.required ?? []) if (!(k in v)) out.push(`${at}: ${k} is missing`);
    if (s.minProperties !== undefined && Object.keys(v).length < s.minProperties) out.push(`${at}: needs ${s.minProperties} key(s) at least`);
    for (const [k, x] of Object.entries(v)) {
      const p = path ? `${path}.${k}` : k;
      if (s.propertyNames) out.push(...validate(k, s.propertyNames, `${p} (its name)`));
      if (s.properties && k in s.properties) out.push(...validate(x, s.properties[k], p));
      else if (s.additionalProperties && typeof s.additionalProperties === "object") out.push(...validate(x, s.additionalProperties, p));
    }
  }
  if (s.anyOf && !s.anyOf.some((x) => validate(v, x, path).length === 0)) out.push(`${at}: matches none of its forms`);
  if (s.if && validate(v, s.if, path).length === 0 && s.then) out.push(...validate(v, s.then, path));
  return out;
}

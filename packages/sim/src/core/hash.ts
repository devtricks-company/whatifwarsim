import type { WorldState } from "./types";

/** 32-bit FNV-1a hash of a string. Also usable to turn a text seed into a number. */
export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** JSON with object keys sorted, so equal states always produce equal text. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

/** Short fingerprint of the full world state, used by determinism tests. */
export function hashState(world: WorldState): string {
  const text = canonicalJson(world);
  // Two FNV passes (plain and reversed) give a 64-bit fingerprint.
  const a = fnv1a32(text);
  const b = fnv1a32([...text].reverse().join(""));
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

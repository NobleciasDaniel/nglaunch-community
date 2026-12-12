import { NgLaunchError } from '../errors.js';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Deep-copies plain data into null-prototype-safe plain objects, dropping prototype-polluting keys and enforcing depth. */
export function sanitize(value: unknown, maxDepth: number, depth = 0): unknown {
  if (depth > maxDepth)
    throw new NgLaunchError('E_INPUT_TOO_LARGE', `Input nesting exceeds ${maxDepth} levels`);
  if (Array.isArray(value)) return value.map((v) => sanitize(v, maxDepth, depth + 1));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      Object.defineProperty(out, key, {
        value: sanitize((value as Record<string, unknown>)[key], maxDepth, depth + 1),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}

/** Strict JSON parse without code execution, with depth limit and prototype-pollution protection. */
export function parseJsonSafe(text: string, maxDepth = 256, label = 'input'): unknown {
  let raw: unknown;
  try {
    raw = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text, (key, v) =>
      DANGEROUS_KEYS.has(key) ? undefined : v,
    );
  } catch (e) {
    throw new NgLaunchError('E_PARSE', `Invalid JSON in ${label}: ${(e as Error).message}`);
  }
  return sanitize(raw, maxDepth);
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function asString(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

export function asStringRecord(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(v)) return out;
  for (const [k, val] of Object.entries(v)) if (typeof val === 'string') out[k] = val;
  return out;
}

/** Canonical JSON: sorted keys, no whitespace. Used for fingerprints. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

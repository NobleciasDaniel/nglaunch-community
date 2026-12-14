import os from 'node:os';
import { type RedactOptions, redactText } from './redact-text.js';

export type { RedactOptions } from './redact-text.js';
export function redact(input: string, opts: RedactOptions = {}): string {
  return redactText(input, { ...opts, homeDir: opts.homeDir ?? safeHome() });
}
function safeHome(): string | undefined {
  try {
    return os.homedir();
  } catch {
    return undefined;
  }
}

/** Bounded, redacted excerpt for evidence. Control characters are stripped. */
export function excerpt(input: string, max = 300, opts: RedactOptions = {}): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the intent
  const clean = redact(input, opts).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** For data leaving the process. Keep JSON syntax and trusted terminal formatting separate. */
export function publicText(value: string, opts: RedactOptions = {}): string {
  return redact(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: exclude control and bidi overrides
    value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ''),
    opts,
  );
}

export function reportJson(value: unknown, space?: number, opts: RedactOptions = {}): string {
  return JSON.stringify(
    value,
    (_key, v: unknown) => {
      if (typeof v === 'string') return publicText(v, opts);
      if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
      const pairs = Object.entries(v);
      const result = Object.create(null) as Record<string, unknown>;
      for (const [key, item] of pairs) {
        const safe = publicText(key, opts);
        if (Object.hasOwn(result, safe)) throw new Error('Ambiguous redacted fields');
        result[safe] = item;
      }
      return result;
    },
    space,
  );
}

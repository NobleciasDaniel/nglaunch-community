import os from 'node:os';

const PATTERNS: [RegExp, string][] = [
  // Private key blocks
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED:private-key]'],
  // Credentials embedded in URLs: scheme://user:pass@host or scheme://token@host
  [/([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@:'"]+(:[^\s/@'"]*)?@/gi, '$1[REDACTED]@'],
  // npm, GitHub, GitLab, Slack, AWS, Google, Stripe style tokens
  [/\bnpm_[A-Za-z0-9]{36}\b/g, '[REDACTED:npm-token]'],
  [/\b(gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})\b/g, '[REDACTED:github-token]'],
  [/\bglpat-[A-Za-z0-9_-]{20,}\b/g, '[REDACTED:gitlab-token]'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED:slack-token]'],
  [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED:aws-key]'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, '[REDACTED:google-key]'],
  [/\b(sk|rk)_(live|test)_[0-9a-zA-Z]{16,}\b/g, '[REDACTED:stripe-key]'],
  [/\bsk-[A-Za-z0-9_-]{20,}\b/g, '[REDACTED:api-key]'],
  [/\b(Bearer|Basic)[ \t]+[A-Za-z0-9+._~/-]{6,}=*/gi, '$1 [REDACTED]'],
  [/\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[a-z]{2,24}\b/gi, '[REDACTED:email]'],
  // JWT
  [/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED:jwt]'],
  // key=value / "key": "value" secrets
  [
    /((?:_?auth(?:Token)?|token|secret|password|passwd|pwd|api[_-]?key|access[_-]?key|client[_-]?secret|npmAuthToken)["']?\s*[:=]\s*["']?)([^\s"',}]{4,})/gi,
    '$1[REDACTED]',
  ],
];

export interface RedactOptions {
  workspaceRoot?: string;
  homeDir?: string;
}

/**
 * Redacts credentials, token-like strings and machine-specific absolute paths. Idempotent.
 * Applied to every excerpt, error message and log line that may contain customer data.
 */
export function redact(input: string, opts: RedactOptions = {}): string {
  let out = input;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  const root = opts.workspaceRoot;
  if (root && root.length > 1) {
    out = splitReplace(out, root, '<workspace>');
    out = splitReplace(out, root.replace(/\\/g, '/'), '<workspace>');
  }
  const home = opts.homeDir ?? safeHome();
  if (home && home.length > 1) {
    out = splitReplace(out, home, '<home>');
    out = splitReplace(out, home.replace(/\\/g, '/'), '<home>');
  }
  out = out
    .replace(/\/(?:Users|home)\/[^/\s"'<>]+/g, '<home>')
    .replace(/[A-Za-z]:\\Users\\[^\\\s"'<>]+/g, '<home>')
    .replace(/[A-Za-z]:\/Users\/[^/\s"'<>]+/g, '<home>');
  return out;
}

function splitReplace(s: string, find: string, rep: string): string {
  return s.split(find).join(rep);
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

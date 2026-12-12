import { createHash } from 'node:crypto';
import { canonicalJson } from './safety/json.js';

/**
 * Stable 16-hex fingerprint from a rule id and identity parts. Identity parts must be workspace-relative,
 * timestamp-free values so the same issue fingerprints identically across machines and runs.
 */
export function fingerprint(ruleId: string, identity: readonly unknown[]): string {
  return createHash('sha256')
    .update(canonicalJson([ruleId, ...identity]))
    .digest('hex')
    .slice(0, 16);
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash('sha256').update(input).digest('hex');
}

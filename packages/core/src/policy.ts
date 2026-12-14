import { NgLaunchError } from './errors.js';
import { meetsThreshold } from './rules/engine.js';
import { isRecord, parseJsonSafe } from './safety/json.js';
import { type Baseline, type Finding, Policy, type PolicyEvaluation, type ScanResult } from './schemas.js';

export function parsePolicy(text: string, label: string): Policy {
  const raw = parseJsonSafe(text, 16, label);
  const r = Policy.safeParse(raw);
  if (!r.success) {
    throw new NgLaunchError(
      'E_CONFIG',
      `Invalid policy ${label}: ${r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`,
    );
  }
  return r.data;
}

export const DEFAULT_POLICY: Policy = Policy.parse({});

export interface PolicyContext {
  /** Fingerprints present in the baseline; required when policy.failOn.newFindingsOnly is true. */
  baselineFingerprints?: Set<string>;
  baselineStale?: boolean;
  coverageIncomplete: boolean;
  observationGaps?: boolean;
  now: Date;
}

/**
 * Exit status precedence (documented in docs/reference/exit-codes.md):
 * usage error (2) > internal error (4) > policy violation (1) > required evidence incomplete (3) > ok (0).
 * Errors 2 and 4 are raised as exceptions before evaluation; this function returns 0, 1 or 3.
 */
export function evaluatePolicy(findings: Finding[], policy: Policy, pctx: PolicyContext): PolicyEvaluation {
  const violations: PolicyEvaluation['violations'] = [];
  const warnings: string[] = [];
  const suppressed: PolicyEvaluation['suppressed'] = [];
  const expiredAllows: string[] = [];
  const nowMs = pctx.now.getTime();
  const activeAllows = policy.allow.filter((a) => {
    if (a.expires && Date.parse(`${a.expires}T23:59:59.999Z`) < nowMs) {
      expiredAllows.push(`${a.rule}${a.fingerprint ? `:${a.fingerprint}` : ''} (expired ${a.expires})`);
      return false;
    }
    return true;
  });
  if (policy.failOn.newFindingsOnly && !pctx.baselineFingerprints) {
    throw new NgLaunchError('E_USAGE', 'Policy failOn.newFindingsOnly requires --baseline');
  }
  let unknownCount = 0;
  for (const f0 of findings) {
    const override = policy.rules[f0.ruleId];
    if (override?.enabled === false) continue;
    const f = override?.severity ? { ...f0, severity: override.severity } : f0;
    if (f.suppressed) {
      suppressed.push({
        fingerprint: f.fingerprint,
        ruleId: f.ruleId,
        reason: `config: ${f.suppressed.reason}`,
      });
      continue;
    }
    const allow = activeAllows.find(
      (a) => a.rule === f.ruleId && (!a.fingerprint || a.fingerprint === f.fingerprint),
    );
    if (allow) {
      suppressed.push({ fingerprint: f.fingerprint, ruleId: f.ruleId, reason: `policy: ${allow.reason}` });
      continue;
    }
    if (f.status === 'unknown' || f.status === 'partial') {
      unknownCount++;
      continue;
    }
    if (
      pctx.baselineFingerprints &&
      policy.failOn.newFindingsOnly &&
      pctx.baselineFingerprints.has(f.fingerprint)
    )
      continue;
    if (meetsThreshold(f, policy.failOn.severity, policy.failOn.minConfidence)) {
      violations.push({
        fingerprint: f.fingerprint,
        ruleId: f.ruleId,
        reason: `${f.severity}/${f.confidence}: ${f.title}`,
      });
    }
  }
  let incomplete = false;
  const handle = (mode: 'ignore' | 'warn' | 'fail', cond: boolean, msg: string) => {
    if (!cond || mode === 'ignore') return;
    warnings.push(msg);
    if (mode === 'fail') incomplete = true;
  };
  handle(policy.failOn.unknown, !!pctx.observationGaps, 'Required observation checks are unverified');
  handle(
    policy.failOn.unknown,
    unknownCount > 0,
    `${unknownCount} finding(s) with unknown or partial status`,
  );
  handle(
    policy.failOn.partialCoverage,
    pctx.coverageIncomplete,
    'Analysis coverage is incomplete (see coverage)',
  );
  handle(
    policy.failOn.staleBaseline,
    !!pctx.baselineStale,
    'Baseline is stale or was produced with different rule data',
  );
  for (const e of expiredAllows) warnings.push(`Expired allowlist entry ignored: ${e}`);
  const outcome = violations.length ? 'fail' : incomplete ? 'incomplete' : 'pass';
  return {
    outcome,
    exitCode: outcome === 'fail' ? 1 : outcome === 'incomplete' ? 3 : 0,
    violations,
    warnings,
    suppressed,
    expiredAllows,
  };
}

export function coverageIncomplete(r: Pick<ScanResult, 'coverage' | 'errors'>): boolean {
  return (
    r.errors.length > 0 ||
    r.coverage.some((c) => c.status === 'partial' || c.status === 'unknown' || c.status === 'fail')
  );
}

export function isBaselineLike(v: unknown): v is Baseline {
  return isRecord(v) && v.reportType === 'baseline';
}

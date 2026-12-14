import { NgLaunchError } from '../errors.js';
import { fingerprint } from '../fingerprint.js';
import { excerpt } from '../safety/redact.js';
import {
  CONFIDENCE_ORDER,
  type Confidence,
  type Edition,
  type Evidence,
  type Finding,
  SEVERITY_ORDER,
  type Severity,
} from '../schemas.js';

export type FindingCategory = Finding['category'];

/** What a rule returns; the engine adds fingerprint, provenance and redaction. */
export interface FindingDraft {
  /** Identity parts for the fingerprint: stable, workspace-relative, timestamp-free. */
  identity: readonly unknown[];
  severity?: Severity;
  confidence: Confidence;
  status?: Finding['status'];
  title: string;
  message: string;
  actual?: string;
  expected?: string;
  project?: string;
  path?: string;
  package?: string;
  evidence: Omit<Evidence, 'id'>[];
  guidance?: string;
  limitations?: string[];
  dataSources?: string[];
}

export interface RuleDoc {
  rationale: string;
  fix: string;
  falsePositives: string;
  sources: string[];
  example?: string;
}

export interface RuleMeta {
  id: string;
  category: FindingCategory;
  title: string;
  defaultSeverity: Severity;
  edition: Edition;
  /** Revision of the rule logic; bump when semantics change. */
  revision: string;
  docs: RuleDoc;
}

export interface RuleDefinition<Ctx> extends RuleMeta {
  /** Returns true, or a reason string explaining why the rule is not applicable. */
  applies(ctx: Ctx): true | string;
  evaluate(ctx: Ctx): FindingDraft[] | Promise<FindingDraft[]>;
}

export interface Suppression {
  rule: string;
  fingerprint?: string;
  reason: string;
  expires?: string;
}

export interface RuleRunConfig {
  disabled?: Set<string>;
  severityOverrides?: Record<string, Severity>;
  suppressions?: Suppression[];
  now?: Date;
  workspaceRoot?: string;
  maxEvidenceExcerpt?: number;
}

export interface RuleRunOutcome {
  findings: Finding[];
  applied: string[];
  notApplicable: { rule: string; reason: string }[];
  failed: { rule: string; message: string }[];
  expiredSuppressions: Suppression[];
}

export class RuleRegistry<Ctx> {
  private readonly rules = new Map<string, RuleDefinition<Ctx>>();

  register(rule: RuleDefinition<Ctx>): this {
    if (!/^NGL-[A-Z]\d{3}$/.test(rule.id))
      throw new NgLaunchError('E_INTERNAL', `Invalid rule id ${rule.id}`);
    if (this.rules.has(rule.id)) throw new NgLaunchError('E_INTERNAL', `Duplicate rule id ${rule.id}`);
    this.rules.set(rule.id, rule);
    return this;
  }

  registerAll(rules: RuleDefinition<Ctx>[]): this {
    for (const r of rules) this.register(r);
    return this;
  }

  get(id: string): RuleDefinition<Ctx> | undefined {
    return this.rules.get(id);
  }

  list(): RuleDefinition<Ctx>[] {
    return [...this.rules.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  async run(ctx: Ctx, config: RuleRunConfig = {}): Promise<RuleRunOutcome> {
    const out: RuleRunOutcome = {
      findings: [],
      applied: [],
      notApplicable: [],
      failed: [],
      expiredSuppressions: [],
    };
    const now = config.now ?? new Date();
    const active: Suppression[] = [];
    for (const s of config.suppressions ?? []) {
      if (s.expires && Date.parse(`${s.expires}T23:59:59.999Z`) < now.getTime())
        out.expiredSuppressions.push(s);
      else active.push(s);
    }
    for (const rule of this.list()) {
      if (config.disabled?.has(rule.id)) {
        out.notApplicable.push({ rule: rule.id, reason: 'disabled by configuration' });
        continue;
      }
      const applicable = rule.applies(ctx);
      if (applicable !== true) {
        out.notApplicable.push({ rule: rule.id, reason: applicable });
        continue;
      }
      let drafts: FindingDraft[];
      try {
        drafts = await rule.evaluate(ctx);
      } catch (e) {
        if (e instanceof NgLaunchError && e.code === 'E_CANCELLED') throw e;
        out.failed.push({ rule: rule.id, message: e instanceof Error ? e.message : String(e) });
        continue;
      }
      out.applied.push(rule.id);
      for (const d of drafts) {
        const f = materialize(rule, d, config);
        const sup = active.find(
          (s) => s.rule === rule.id && (!s.fingerprint || s.fingerprint === f.fingerprint),
        );
        if (sup)
          f.suppressed = {
            reason: sup.reason,
            ...(sup.expires ? { expires: sup.expires } : {}),
            by: 'config',
          };
        out.findings.push(f);
      }
    }
    out.findings = dedupeAndSort(out.findings);
    return out;
  }
}

export function materialize<Ctx>(
  rule: RuleMeta | RuleDefinition<Ctx>,
  d: FindingDraft,
  config: RuleRunConfig = {},
): Finding {
  const fp = fingerprint(rule.id, d.identity);
  const max = config.maxEvidenceExcerpt ?? 300;
  const redactOpts = config.workspaceRoot ? { workspaceRoot: config.workspaceRoot } : {};
  const seen = new Set<string>();
  const unique = d.evidence.filter((e) => {
    const k = `${e.kind}|${e.path}|${e.pointer ?? ''}|${e.ref ?? ''}|${e.excerpt ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const evidence: Evidence[] = unique.map((e, i) => ({
    ...e,
    id: `${fp}-${i + 1}`,
    ...(e.excerpt !== undefined ? { excerpt: excerpt(e.excerpt, max, redactOpts) } : {}),
  }));
  const f: Finding = {
    ruleId: rule.id,
    fingerprint: fp,
    category: rule.category,
    severity: config.severityOverrides?.[rule.id] ?? d.severity ?? rule.defaultSeverity,
    confidence: d.confidence,
    status: d.status ?? 'fail',
    title: d.title,
    message: d.message,
    evidence,
    source: { ruleRevision: `${rule.id}@${rule.revision}`, dataSources: d.dataSources ?? [] },
    guidance: d.guidance ?? rule.docs.fix,
    limitations: d.limitations ?? [],
  };
  if (d.actual !== undefined) f.actual = d.actual;
  if (d.expected !== undefined) f.expected = d.expected;
  if (d.project !== undefined) f.project = d.project;
  if (d.path !== undefined) f.path = d.path;
  if (d.package !== undefined) f.package = d.package;
  return f;
}

/** Deterministic order: severity desc, rule id, path, fingerprint. Duplicate fingerprints are merged. */
export function dedupeAndSort(findings: Finding[]): Finding[] {
  const byFp = new Map<string, Finding>();
  for (const f of findings) {
    const prev = byFp.get(f.fingerprint);
    if (!prev) byFp.set(f.fingerprint, f);
    else {
      const ids = new Set(prev.evidence.map((e) => `${e.path}#${e.pointer ?? ''}`));
      for (const e of f.evidence) if (!ids.has(`${e.path}#${e.pointer ?? ''}`)) prev.evidence.push(e);
    }
  }
  return sortFindings([...byFp.values()]);
}

export function sortFindings(findings: Finding[]): Finding[] {
  return findings.sort(
    (a, b) =>
      SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity] ||
      a.ruleId.localeCompare(b.ruleId) ||
      (a.path ?? '').localeCompare(b.path ?? '') ||
      a.fingerprint.localeCompare(b.fingerprint),
  );
}

export function meetsThreshold(f: Finding, severity: Severity, minConfidence: Confidence): boolean {
  return (
    SEVERITY_ORDER[f.severity] >= SEVERITY_ORDER[severity] &&
    CONFIDENCE_ORDER[f.confidence] >= CONFIDENCE_ORDER[minConfidence]
  );
}

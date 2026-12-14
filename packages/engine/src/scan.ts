import { buildWorkspaceModel, type WorkspaceModel } from '@nglaunch/adapters';
import {
  type Capability,
  type CheckStatus,
  canonicalJson,
  type Edition,
  ExpiryDate,
  type FileSource,
  type Finding,
  isRecord,
  type Limits,
  NgLaunchError,
  parseJsonSafe,
  type RuleDefinition,
  RuleRegistry,
  type RuleRunConfig,
  SCHEMA_VERSION,
  type ScanResult,
  type Severity,
  type Suppression,
  sha256Hex,
  TOOL_VERSION,
} from '@nglaunch/core';
import { ruleData, ruleDataAgeDays, ruleDataSources } from '@nglaunch/rule-data';
import { type AnalysisContext, createContext } from './context.js';
import { assessObservations, isObservationRule, type ObservationInputs } from './observations.js';
import { compatibilityRules } from './rules/compatibility.js';
import { configurationRules } from './rules/configuration.js';
import { dependencyRules } from './rules/dependencies.js';
import { sharedObservations } from './rules/observations.js';
import { workspaceRules } from './rules/workspace.js';

export type Rule = RuleDefinition<AnalysisContext>;
export type Category = Finding['category'];

export const communityRules: Rule[] = [
  ...sharedObservations,
  ...workspaceRules,
  ...compatibilityRules,
  ...dependencyRules,
  ...configurationRules,
];

export const COMMAND_CATEGORIES: Record<string, Category[]> = {
  doctor: ['workspace', 'compatibility', 'dependencies', 'configuration'],
  compatibility: ['compatibility'],
  dependencies: ['dependencies'],
  config: ['configuration'],
  workspace: ['workspace'],
};

export interface NgLaunchConfig {
  rules: Record<string, { enabled?: boolean; severity?: Severity }>;
  suppressions: Suppression[];
}

export const CONFIG_FILE = 'nglaunch.config.json';

/** Loads optional workspace configuration (JSON only; never JS). */
export async function loadConfig(source: FileSource): Promise<NgLaunchConfig | undefined> {
  const text = await source.readText(CONFIG_FILE, 1024 * 1024);
  if (text === undefined) return undefined;
  const raw = parseJsonSafe(text, 16, CONFIG_FILE);
  if (!isRecord(raw)) throw new NgLaunchError('E_CONFIG', `${CONFIG_FILE} must be a JSON object`);
  const cfg: NgLaunchConfig = { rules: {}, suppressions: [] };
  if (isRecord(raw.rules)) {
    for (const [id, v] of Object.entries(raw.rules)) {
      if (!isRecord(v)) continue;
      const entry: { enabled?: boolean; severity?: Severity } = {};
      if (typeof v.enabled === 'boolean') entry.enabled = v.enabled;
      if (
        typeof v.severity === 'string' &&
        ['critical', 'high', 'medium', 'low', 'info'].includes(v.severity)
      )
        entry.severity = v.severity as Severity;
      cfg.rules[id] = entry;
    }
  }
  if (Array.isArray(raw.suppressions)) {
    for (const s of raw.suppressions) {
      if (
        !isRecord(s) ||
        typeof s.rule !== 'string' ||
        typeof s.reason !== 'string' ||
        s.reason.trim().length < 3
      ) {
        throw new NgLaunchError(
          'E_CONFIG',
          `${CONFIG_FILE}: each suppression needs "rule" and a "reason" (min 3 chars)`,
        );
      }
      const sup: Suppression = { rule: s.rule, reason: s.reason };
      if (typeof s.fingerprint === 'string') sup.fingerprint = s.fingerprint;
      if (s.expires !== undefined) {
        const expires = ExpiryDate.safeParse(s.expires);
        if (!expires.success)
          throw new NgLaunchError(
            'E_CONFIG',
            `${CONFIG_FILE}: expires must be YYYY-MM-DD (valid calendar date)`,
          );
        sup.expires = expires.data;
      }
      cfg.suppressions.push(sup);
    }
  }
  return cfg;
}

export interface ScanOptions {
  observations?: ObservationInputs;
  source: FileSource;
  edition: Edition;
  command: string;
  categories?: Category[];
  projects?: string[];
  readInstalled?: boolean;
  limits?: Partial<Limits>;
  now?: Date;
  signal?: AbortSignal;
  /** Additional (Pro) rules. */
  extraRules?: Rule[];
  /** Pre-built model (reuse within one request). */
  model?: WorkspaceModel;
  /** Absolute workspace root for redaction of excerpts (never emitted). */
  redactRoot?: string;
  /** Ignore nglaunch.config.json */
  noConfig?: boolean;
}

export interface ScanOutput {
  result: ScanResult;
  model: WorkspaceModel;
  ctx: AnalysisContext;
}

export function registryFor(edition: Edition, extra: Rule[] = []): RuleRegistry<AnalysisContext> {
  const reg = new RuleRegistry<AnalysisContext>();
  reg.registerAll(communityRules);
  if (edition === 'pro') reg.registerAll(extra);
  return reg;
}

export function summarize(
  findings: Finding[],
  coverage: Capability[],
  errors: number,
): ScanResult['summary'] {
  const bySeverity = { critical: 0, high: 0, medium: 0, low: 0, info: 0 } as Record<Severity, number>;
  let suppressed = 0;
  let status: CheckStatus = 'pass';
  for (const f of findings) {
    if (f.suppressed) {
      suppressed++;
      continue;
    }
    bySeverity[f.severity]++;
    if (f.status === 'fail' && f.severity !== 'info') status = 'fail';
    else if (status === 'pass' && (f.status === 'warn' || f.status === 'unknown' || f.status === 'partial'))
      status = 'warn';
  }
  const incomplete =
    errors > 0 ||
    coverage.some((c) => c.status === 'partial' || c.status === 'unknown' || c.status === 'fail');
  if (status === 'pass' && incomplete) status = 'partial';
  return { total: findings.length - suppressed, bySeverity, suppressed, status };
}

/** Runs a read-only scan. Never writes, never executes customer code, never uses the network. */
export async function scan(opts: ScanOptions): Promise<ScanOutput> {
  const started = performance.now();
  const modelOpts: Parameters<typeof buildWorkspaceModel>[1] = {};
  if (opts.limits) modelOpts.limits = opts.limits;
  if (opts.readInstalled) modelOpts.readInstalled = true;
  if (opts.signal) modelOpts.signal = opts.signal;
  const model = opts.model ?? (await buildWorkspaceModel(opts.source, modelOpts));
  const ctxOpts: { now?: Date; projects?: string[] } = {};
  if (opts.now) ctxOpts.now = opts.now;
  if (opts.projects) ctxOpts.projects = opts.projects;
  const ctx = createContext(model, opts.edition, ctxOpts);

  if (opts.projects?.length) {
    const known = new Set(model.snapshot.projects.map((p) => p.name));
    const unknown = opts.projects.filter((p) => !known.has(p));
    if (unknown.length) {
      throw new NgLaunchError('E_USAGE', `Unknown project(s): ${unknown.join(', ')}`, {
        hint: `Known projects: ${[...known].slice(0, 20).join(', ') || '(none)'}`,
      });
    }
  }

  const config = opts.noConfig ? undefined : await loadConfig(opts.source);
  const categories = opts.categories ?? COMMAND_CATEGORIES.doctor!;
  const candidates = registryFor(opts.edition, opts.extraRules).list();
  // Optional rules do not change the coverage of users who never request them.
  const required = new Set(opts.observations?.requirements.checks.map((c) => c.ruleId));
  const registry = new RuleRegistry<AnalysisContext>().registerAll(
    candidates.filter((r) => !isObservationRule(r) || required.has(r.id)),
  );
  const disabled = new Set<string>();
  const severityOverrides: Record<string, Severity> = {};
  for (const r of registry.list()) if (!categories.includes(r.category)) disabled.add(r.id);
  for (const [id, v] of Object.entries(config?.rules ?? {})) {
    if (v.enabled === false) disabled.add(id);
    if (v.severity) severityOverrides[id] = v.severity;
  }
  if (opts.observations)
    ctx.observations = await assessObservations(ctx, opts.observations, candidates, disabled);
  const runCfg: RuleRunConfig = {
    disabled,
    severityOverrides,
    suppressions: config?.suppressions ?? [],
    now: ctx.now,
  };
  if (opts.redactRoot) runCfg.workspaceRoot = opts.redactRoot;
  const outcome = await registry.run(ctx, runCfg);

  const errors = [
    ...model.errors,
    ...outcome.failed.map((f) => ({
      code: 'E_INTERNAL',
      message: `Rule ${f.rule} failed: ${f.message}`,
      analysis: f.rule,
    })),
  ];
  const coverage: Capability[] = [
    ...model.snapshot.coverage,
    ...(ctx.observations?.checks ?? []).map((row) => ({
      analysis: 'observation:' + row.ruleId + ':' + row.fingerprint,
      status: row.status === 'unknown' ? ('unknown' as const) : ('pass' as const),
      detail: row.detail,
    })),
    ...categories.map((c) => {
      const rules = registry.list().filter((r) => r.category === c);
      const failed = outcome.failed.filter((f) => rules.some((r) => r.id === f.rule));
      return {
        analysis: `rules:${c}`,
        status: (failed.length ? 'partial' : 'pass') as CheckStatus,
        detail: `${rules.filter((r) => outcome.applied.includes(r.id)).length}/${rules.length} rules applicable`,
      };
    }),
  ];
  const skipped = outcome.notApplicable
    .filter((n) => n.reason !== 'disabled by configuration' || !categories.length)
    .map((n) => ({ analysis: n.rule, reason: n.reason }));
  for (const s of outcome.expiredSuppressions) {
    errors.push({
      code: 'E_CONFIG',
      message: `Suppression for ${s.rule}${s.fingerprint ? ` (${s.fingerprint})` : ''} expired on ${s.expires}`,
      analysis: 'config',
    });
  }
  const requested = categories.map((c) => `rules:${c}`);
  if (ctx.observations)
    requested.push(...ctx.observations.checks.map((r) => 'observation:' + r.ruleId + ':' + r.fingerprint));
  const scanFingerprint = sha256Hex(
    [
      model.snapshot.inputFingerprint,
      ruleData.revision,
      TOOL_VERSION,
      opts.edition,
      categories.join(','),
      (opts.projects ?? []).join(','),
      ...(ctx.observations ? [sha256Hex(canonicalJson([opts.observations, ctx.observations]))] : []),
    ].join('|'),
  ).slice(0, 16);

  const result: ScanResult = {
    schemaVersion: SCHEMA_VERSION,
    reportType: 'scan',
    ...(ctx.observations ? { observations: ctx.observations } : {}),
    tool: { name: 'nglaunch', version: TOOL_VERSION, edition: opts.edition },
    ruleData: {
      revision: ruleData.revision,
      oldestSourceRetrieved: ruleData.oldestSourceRetrieved,
      ageDays: ruleDataAgeDays(ctx.now),
      sources: ruleDataSources(),
    },
    command: opts.command,
    scope: {
      requested,
      actual: requested.filter((r) => coverage.find((c) => c.analysis === r)?.status !== 'skipped'),
      ...(opts.projects?.length ? { projects: [...opts.projects].sort() } : {}),
      ...(opts.source.kind === 'git' && opts.source.ref ? { ref: opts.source.ref } : {}),
    },
    mode: { offline: true, network: 'none' },
    workspace: model.snapshot,
    coverage,
    findings: outcome.findings,
    errors,
    skipped,
    summary: summarize(outcome.findings, coverage, errors.length),
    durationMs: Math.round(performance.now() - started),
    generatedAt: ctx.now.toISOString(),
    scanFingerprint,
  };
  return { result, model, ctx };
}

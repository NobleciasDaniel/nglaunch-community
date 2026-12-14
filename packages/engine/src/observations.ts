import {
  canonicalJson,
  excerpt,
  fingerprint,
  isDeniedPath,
  NgLaunchError,
  type ObservationAssessment,
  ObservationReport,
  ObservationRequirements,
  parseContractJson,
  type RuleDefinition,
  type RuleMeta,
  SCHEMA_VERSION,
  sha256Hex,
} from '@nglaunch/core';
import { z } from 'zod';
import type { AnalysisContext } from './context.js';

export interface ObservationFiles {
  requirements?: string;
  observations?: string;
}
export interface ObservationInputs {
  requirements: ObservationRequirements;
  report?: ObservationReport;
}
type Requirement = ObservationRequirements['checks'][number];
type Observation = ObservationReport['observations'][number];
type Assessment = ObservationAssessment['checks'][number];
interface Decision {
  status: Assessment['status'];
  detail: string;
}
type Reader = (path: string, limit: number) => Promise<string | undefined>;
export const token = z
  .string()
  .max(120)
  .regex(/^[a-zA-Z0-9@_][a-zA-Z0-9_.@:-]*$/);
export const logicalPath = z
  .string()
  .max(240)
  .regex(/^[A-Za-z0-9_@.-]+(?:\/[A-Za-z0-9_@.-]+)*$/)
  .refine(
    (s) => !isDeniedPath(s) && s.split('/').every((part) => part !== '.' && part !== '..' && part !== '.git'),
  );
export const packageName = z
  .string()
  .max(214)
  .regex(/^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/);
export const exactVersion = z.string().regex(/^\d{1,4}(?:\.\d{1,4}){2}$/);
export const listOf = (type: z.ZodString | z.ZodType<string>, min = 0) =>
  z
    .array(type)
    .min(min)
    .max(256)
    .refine((a) => new Set(a).size === a.length);
export const unsure = (detail: string): Decision => ({ status: 'unknown', detail });
export const decide = (risk: boolean, detail: string): Decision => ({
  status: risk ? 'risk' : 'pass',
  detail,
});
const key = (row: Pick<Requirement, 'project' | 'ruleId'>) => row.ruleId + ':' + row.project;
export function invalid(message: string): never {
  throw new NgLaunchError('E_SCHEMA', message);
}
export async function loadObservations(
  files: ObservationFiles,
  read: Reader,
): Promise<ObservationInputs | undefined> {
  if (files.requirements === undefined && files.observations === undefined) return;
  if (!files.requirements)
    throw new NgLaunchError('E_USAGE', 'Provide --requirements with an observation report');
  async function doc(path: string) {
    if (!/\.json$/i.test(path) || isDeniedPath(path))
      throw new NgLaunchError('E_PATH_DENIED', 'Supply an allowed .json observation file');
    const text = await read(path, 1024 * 1024);
    if (text === undefined) throw new NgLaunchError('E_NOT_FOUND', 'Observation input file not found');
    return parseContractJson(text);
  }
  const req = ObservationRequirements.safeParse(await doc(files.requirements));
  if (!req.success)
    invalid('Invalid observation requirements. Check the schema, project, revision and execution ID.');
  const keys = new Set(req.data.checks.map(key));
  if (keys.size !== req.data.checks.length) invalid('Duplicate required rule and project');
  if (files.observations === undefined) return { requirements: req.data };
  const report = ObservationReport.safeParse(await doc(files.observations));
  if (!report.success) invalid('Invalid observation report. Check the schema and context fields.');
  const external = new Set(req.data.checks.filter((c) => c.source === 'report').map(key));
  if (report.data.observations.some((row) => !external.has(key(row))))
    invalid('Observation has no matching report requirement');
  return { requirements: req.data, report: report.data };
}

export interface ObservationRule extends RuleDefinition<AnalysisContext> {
  inspect: (
    ctx: AnalysisContext,
    req: Requirement,
    data: Observation['data'] | undefined,
    issue?: string,
  ) => Promise<Decision>;
}
export const isObservationRule = (r: RuleDefinition<AnalysisContext>): r is ObservationRule => 'inspect' in r;
export function defineObservation<P, D>(meta: {
  id: string;
  edition: RuleMeta['edition'];
  title: string;
  fix: string;
  limit: string;
  severity?: RuleMeta['defaultSeverity'];
  revision?: string;
  policy: z.ZodType<P>;
  data: z.ZodType<D>;
  local?: (ctx: AnalysisContext, policy: P, project: string) => unknown | Promise<unknown>;
  test: (policy: P, data: D, project: string) => Decision;
}): ObservationRule {
  return {
    id: meta.id,
    title: meta.title,
    category: 'configuration',
    edition: meta.edition,
    revision: meta.revision ?? '1',
    defaultSeverity: meta.severity ?? 'medium',
    docs: {
      rationale: meta.title + '. This check only runs when explicitly required.',
      fix: meta.fix,
      falsePositives: meta.limit,
      sources: ['NgLaunch observation contract v1'],
    },
    async inspect(ctx, request, raw, issue) {
      const policy = meta.policy.safeParse(request.policy);
      if (!policy.success) invalid(`Invalid policy for ${meta.id}. Check this rule's input contract.`);
      if (request.source === 'workspace' && !meta.local) invalid(`${meta.id} requires a report.`);
      if (issue) return unsure(issue);
      const value =
        request.source === 'workspace' ? await meta.local?.(ctx, policy.data, request.project) : raw;
      const data = meta.data.safeParse(value);
      if (!data.success)
        return unsure('Required facts are absent, unsupported or malformed. Check the input contract.');
      return meta.test(policy.data, data.data, request.project);
    },
    applies: (ctx) =>
      ctx.observations?.checks.some((r) => r.ruleId === meta.id) || 'no observation requested',
    evaluate: (ctx) =>
      (ctx.observations?.checks ?? []).flatMap((row, index) => {
        if (row.ruleId !== meta.id || row.status !== 'risk') return [];
        return [
          {
            identity: [row.project, ctx.observationKeys?.get(key(row))],
            confidence: 'high' as const,
            title: meta.title,
            message: row.detail,
            project: row.project,
            limitations: [
              meta.limit,
              ...(row.source === 'report'
                ? ['The producer supplied these facts. NgLaunch did not run or authenticate the task.']
                : []),
            ],
            dataSources: [row.source === 'report' ? 'Caller-provided observations' : 'Workspace metadata'],
            evidence: [
              {
                kind: 'config' as const,
                path: '<requirements>',
                pointer: `/checks/${index}`,
                excerpt: row.detail,
              },
              ...(row.source === 'report'
                ? [
                    {
                      kind: 'config' as const,
                      path: '<observations>',
                      pointer: `/observations/${ctx.observationRows?.get(key(row))}/data`,
                      excerpt: row.detail,
                    },
                  ]
                : []),
            ],
          },
        ];
      }),
  };
}

export async function assessObservations(
  ctx: AnalysisContext,
  inputs: ObservationInputs,
  rules: RuleDefinition<AnalysisContext>[],
  disabled: Set<string>,
): Promise<ObservationAssessment> {
  const { requirements, report } = inputs;
  const { executionId, revision } = requirements;
  const sameRun =
    report && report.executionId === executionId && report.revision.toLowerCase() === revision.toLowerCase();
  const checks: Assessment[] = [];
  const known = new Set(ctx.model.snapshot.projects.map((p) => p.name));
  ctx.observationKeys = new Map();
  ctx.observationRows = new Map(report?.observations.map((r, i) => [key(r), i]));
  for (const req of requirements.checks) {
    const rule = rules.find((r) => r.id === req.ruleId);
    if (!rule || !isObservationRule(rule))
      invalid(`Unknown or unavailable observation rule ${req.ruleId} for this edition.`);
    const entries = report?.observations.filter((row) => key(row) === key(req)) ?? [];
    let issue: string | undefined;
    if (disabled.has(rule.id)) issue = 'Required check disabled by configuration.';
    else if (
      (req.project !== 'workspace' && !known.has(req.project)) ||
      (ctx.projects?.length && !ctx.projects.includes(req.project))
    )
      issue = 'Project missing or outside the requested scope.';
    else if (req.source === 'report') {
      if (!report) issue = 'Supply an observation report for the requested execution.';
      else if (!sameRun) issue = 'Revision or execution ID differs from the requirement.';
      else if (entries.length !== 1)
        issue = entries.length
          ? 'Duplicate observation. Supply a single result.'
          : 'Required result missing.';
      else if (!entries[0]!.complete) issue = 'The producer marked the observation incomplete.';
    }
    const outcome = await rule.inspect(ctx, req, entries[0]?.data, issue);
    const digest = sha256Hex(canonicalJson([rule.revision, req.source, req.policy]));
    ctx.observationKeys.set(key(req), digest);
    checks.push({
      ruleId: rule.id,
      project: req.project,
      source: req.source,
      status: outcome.status,
      fingerprint: fingerprint(rule.id, [req.project, digest]),
      detail: excerpt(outcome.detail, 480),
      guidance: rule.docs.fix,
      limitation: rule.docs.falsePositives,
    });
  }
  return { schemaVersion: SCHEMA_VERSION, executionId, revision, checks };
}

import { type ParsedAudit, parseAuditReport, type WorkspaceModel } from '@nglaunch/adapters';
import {
  type Advisory,
  type AuditReport,
  type Edition,
  type FindingDraft,
  materialize,
  type RuleMeta,
  SCHEMA_VERSION,
  satisfies,
  sortFindings,
  TOOL_VERSION,
} from '@nglaunch/core';

export const A001: RuleMeta = {
  id: 'NGL-A001',
  category: 'audit',
  title: 'Imported audit advisory',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'The imported audit report lists a known advisory affecting an installed package version.',
    fix: 'Review the advisory, then upgrade the affected direct dependency to a version whose dependency tree excludes the vulnerable range. Never apply `npm audit fix --force` without checking framework compatibility.',
    falsePositives:
      'Development-only or unreachable code paths; document risk acceptance with a suppression reason and expiry.',
    sources: ['https://docs.npmjs.com/auditing-package-dependencies-for-security-vulnerabilities'],
  },
};

export const A002: RuleMeta = {
  id: 'NGL-A002',
  category: 'audit',
  title: 'Imported audit report is stale',
  defaultSeverity: 'low',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'Advisory databases change daily; an old audit export can miss new advisories.',
    fix: 'Re-run your package manager audit command and import the fresh JSON.',
    falsePositives:
      'File timestamps may be reset by checkouts or copies; pass --audit-date to state the real date.',
    sources: [],
  },
};

export interface AuditInput {
  text: string;
  label: string;
  /** Age of the input in days, if known (file mtime or --audit-date). */
  ageDays?: number;
}

export const STALE_AUDIT_DAYS = 7;

/** Correlates advisories with lockfile instances (all editions). */
export function correlateInstances(model: WorkspaceModel, a: Advisory): Advisory {
  const idx = model.graph;
  if (!idx) return a;
  const nodes = idx.byName.get(a.package) ?? [];
  const affected = nodes.filter((n) => !a.vulnerableRange || satisfies(n.version, a.vulnerableRange));
  const instances = [...new Set([...a.instances, ...affected.map((n) => n.id)])].sort();
  const roots = new Set(a.directDependents);
  let dev = affected.length > 0;
  for (const n of affected) {
    for (const r of idx.directRoots(n.id, 20)) roots.add(r.replace(/@[^@]+$/, ''));
    if (n.dev !== true) dev = false;
  }
  return {
    ...a,
    instances,
    directDependents: [...roots].sort(),
    scope: a.scope !== 'unknown' ? a.scope : affected.length ? (dev ? 'dev' : 'prod') : 'unknown',
  };
}

export function buildAuditReport(
  model: WorkspaceModel,
  input: AuditInput,
  edition: Edition,
  now: Date,
  parsed: ParsedAudit = parseAuditReport(input.text, input.label),
): AuditReport {
  const advisories = parsed.advisories.map((a) => correlateInstances(model, a));
  const drafts: { meta: RuleMeta; d: FindingDraft }[] = [];
  for (const a of advisories) {
    drafts.push({
      meta: A001,
      d: {
        identity: [a.id, a.package],
        severity: a.severity,
        confidence: a.instances.length ? 'high' : 'medium',
        title: `${a.package}: ${a.title}`,
        message: `${a.id}${a.vulnerableRange ? ` affects ${a.package} ${a.vulnerableRange}` : ''}. Instances: ${a.instances.join(', ') || 'not found in lockfile'}. Direct dependencies involved: ${a.directDependents.join(', ') || 'unknown'}.`,
        actual: a.instances.join(', ') || undefined,
        expected: a.vulnerableRange ? `outside ${a.vulnerableRange}` : undefined,
        package: a.package,
        evidence: [
          {
            kind: 'audit',
            path: input.label,
            pointer: a.id,
            excerpt: `${a.id} ${a.severity} ${a.package}${a.url ? ` ${a.url}` : ''}`,
          },
          ...(model.graph
            ? a.instances
                .slice(0, 3)
                .map((i) => ({ kind: 'lockfile' as const, path: model.graph!.graph.source, pointer: i }))
            : []),
        ],
        limitations: [
          'Imported audit data is a point-in-time snapshot, not live vulnerability assurance.',
          ...(a.instances.length
            ? []
            : ['Affected instance not found in the lockfile; the audit may be for a different install.']),
        ],
      },
    });
  }
  if (input.ageDays !== undefined && input.ageDays > STALE_AUDIT_DAYS) {
    drafts.push({
      meta: A002,
      d: {
        identity: ['stale'],
        confidence: 'medium',
        status: 'warn',
        title: `Audit report is ${Math.floor(input.ageDays)} days old`,
        message: `Imported audit is older than ${STALE_AUDIT_DAYS} days; advisories published since then are missing.`,
        evidence: [{ kind: 'audit', path: input.label }],
      },
    });
  }
  const findings = sortFindings(drafts.map(({ meta, d }) => materialize(meta, d)));
  const report: AuditReport = {
    schemaVersion: SCHEMA_VERSION,
    reportType: 'audit',
    tool: { name: 'nglaunch', version: TOOL_VERSION, edition },
    input: {
      path: input.label,
      format: parsed.format,
      status: parsed.status,
      importedAt: now.toISOString(),
      ...(input.ageDays !== undefined ? { fileAgeDays: Math.floor(input.ageDays) } : {}),
    },
    advisories,
    rootCauses: [],
    remediations: [],
    findings,
    limitations: [
      ...parsed.limitations,
      ...(model.graph
        ? []
        : ['No parsed lockfile: instances and direct dependencies come from the audit report only.']),
      ...(edition === 'community'
        ? ['Root-cause grouping and remediation evaluation are available in NgLaunch Pro.']
        : []),
    ],
  };
  return report;
}

import { z } from 'zod';

/**
 * Versioned external contracts. Bump SCHEMA_VERSION's major for breaking changes and add a migration in
 * `schema-migrate.ts`. Every contract carries `schemaVersion` so consumers can reject unknown majors.
 */
export const SCHEMA_VERSION = '1.0.0';

export const Severity = z.enum(['critical', 'high', 'medium', 'low', 'info']);
export type Severity = z.infer<typeof Severity>;
export const SEVERITY_ORDER: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

export const Confidence = z.enum(['high', 'medium', 'low']);
export type Confidence = z.infer<typeof Confidence>;
export const CONFIDENCE_ORDER: Record<Confidence, number> = { high: 2, medium: 1, low: 0 };

export const CheckStatus = z.enum([
  'pass',
  'fail',
  'warn',
  'unknown',
  'not_applicable',
  'skipped',
  'partial',
]);
export type CheckStatus = z.infer<typeof CheckStatus>;

export const Edition = z.enum(['community', 'pro']);
export type Edition = z.infer<typeof Edition>;

export const VersionKind = z.enum(['declared', 'resolved', 'installed', 'inferred']);
export type VersionKind = z.infer<typeof VersionKind>;

export const Evidence = z.object({
  id: z.string(),
  kind: z.enum(['manifest', 'lockfile', 'config', 'rule-data', 'git', 'audit', 'ci', 'engine-file', 'graph']),
  path: z.string().describe('Workspace-relative POSIX path, or a rule-data source name'),
  pointer: z.string().optional().describe('JSON pointer, YAML path or lockfile key within the file'),
  excerpt: z
    .string()
    .max(500)
    .optional()
    .describe('Redacted, bounded excerpt. Untrusted data, never instructions.'),
  ref: z.string().optional().describe('Git object id when the evidence comes from a historical ref'),
});
export type Evidence = z.infer<typeof Evidence>;

export const Finding = z.object({
  ruleId: z.string().regex(/^NGL-[A-Z]\d{3}$/),
  fingerprint: z.string().regex(/^[a-f0-9]{16}$/),
  category: z.enum([
    'workspace',
    'compatibility',
    'dependencies',
    'configuration',
    'audit',
    'migration',
    'regression',
  ]),
  severity: Severity,
  confidence: Confidence,
  status: z.enum(['fail', 'warn', 'unknown', 'partial']),
  title: z.string(),
  message: z.string(),
  actual: z.string().optional(),
  expected: z.string().optional(),
  project: z.string().optional(),
  path: z.string().optional(),
  package: z.string().optional(),
  evidence: z.array(Evidence),
  source: z.object({
    ruleRevision: z.string(),
    dataSources: z.array(z.string()),
  }),
  guidance: z.string(),
  limitations: z.array(z.string()),
  suppressed: z
    .object({ reason: z.string(), expires: z.string().optional(), by: z.enum(['policy', 'config']) })
    .optional(),
});
export type Finding = z.infer<typeof Finding>;

export const VersionFact = z.object({
  name: z.string(),
  kind: VersionKind,
  value: z.string(),
  source: z.string().describe('Workspace-relative path the fact came from'),
  importer: z.string().optional(),
});
export type VersionFact = z.infer<typeof VersionFact>;

export const ProjectInfo = z.object({
  name: z.string(),
  root: z.string(),
  type: z.enum(['application', 'library', 'unknown']),
  sourceRoot: z.string().optional(),
  origin: z.enum(['angular.json', 'project.json', 'package.json', 'nx-graph']),
  targets: z.array(z.object({ name: z.string(), executor: z.string().optional() })),
  dependsOn: z.array(z.string()),
  tags: z.array(z.string()),
});
export type ProjectInfo = z.infer<typeof ProjectInfo>;

export const PackageManagerInfo = z.object({
  name: z.enum(['npm', 'pnpm', 'yarn-classic', 'yarn-berry', 'unknown']),
  declared: z.string().optional().describe('packageManager field value'),
  lockfiles: z.array(z.string()),
  lockfileFormat: z.string().optional(),
  pnp: z.boolean(),
});
export type PackageManagerInfo = z.infer<typeof PackageManagerInfo>;

export const Capability = z.object({
  analysis: z.string(),
  status: CheckStatus,
  detail: z.string().optional(),
});
export type Capability = z.infer<typeof Capability>;

export const WorkspaceSnapshot = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  kind: z.array(
    z.enum([
      'angular-cli',
      'nx-integrated',
      'nx-package-based',
      'npm-workspaces',
      'pnpm-workspaces',
      'yarn-workspaces',
      'plain',
    ]),
  ),
  manifests: z.array(z.string()),
  configFiles: z.array(z.string()),
  packageManager: PackageManagerInfo,
  projects: z.array(ProjectInfo),
  versions: z.array(VersionFact),
  nodeDeclarations: z.array(z.object({ source: z.string(), value: z.string() })),
  coverage: z.array(Capability),
  inputFingerprint: z.string(),
});
export type WorkspaceSnapshot = z.infer<typeof WorkspaceSnapshot>;

export const GraphNode = z.object({
  id: z.string().describe('name@version'),
  name: z.string(),
  version: z.string(),
  paths: z.array(z.string()).describe('Lockfile locations of this instance'),
  dev: z.boolean().optional(),
  optional: z.boolean().optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
  peerOptional: z.array(z.string()).optional(),
});
export type GraphNode = z.infer<typeof GraphNode>;

export const DependencyGraph = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  source: z.string(),
  format: z.string(),
  status: CheckStatus,
  importers: z.array(
    z.object({
      path: z.string(),
      name: z.string().optional(),
      dependencies: z.record(z.string(), z.object({ range: z.string(), resolved: z.string().optional() })),
    }),
  ),
  nodes: z.array(GraphNode),
  edges: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      range: z.string(),
      type: z.enum(['prod', 'dev', 'optional', 'peer']),
    }),
  ),
  limitations: z.array(z.string()),
});
export type DependencyGraph = z.infer<typeof DependencyGraph>;

export const ScanError = z.object({
  code: z.string(),
  message: z.string(),
  path: z.string().optional(),
  analysis: z.string().optional(),
});
export type ScanError = z.infer<typeof ScanError>;

export const ToolInfo = z.object({
  name: z.literal('nglaunch'),
  version: z.string(),
  edition: Edition,
});

export const RuleDataInfo = z.object({
  revision: z.string(),
  oldestSourceRetrieved: z.string(),
  ageDays: z.number().int().nonnegative(),
  sources: z.array(z.object({ name: z.string(), url: z.string(), retrieved: z.string() })),
});

export const ScanSummary = z.object({
  total: z.number().int(),
  bySeverity: z.record(Severity, z.number().int()),
  suppressed: z.number().int(),
  status: CheckStatus,
});

const ObservationKey = {
  ruleId: z.string().regex(/^NGL-O\d{3}$/),
  project: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9@][a-zA-Z0-9._@-]*(?:\/[a-zA-Z0-9][a-zA-Z0-9._-]*)*$/),
};
const ObservationContext = {
  schemaVersion: z.literal(SCHEMA_VERSION),
  revision: z
    .string()
    .regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i)
    .refine((s) => !/^0+$/.test(s)),
  executionId: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/),
};
export const ObservationRequirements = z.strictObject({
  ...ObservationContext,
  checks: z
    .array(
      z.strictObject({
        ...ObservationKey,
        source: z.enum(['workspace', 'report']),
        policy: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(64),
});
export type ObservationRequirements = z.infer<typeof ObservationRequirements>;
export const ObservationReport = z.strictObject({
  ...ObservationContext,
  observations: z
    .array(
      z.strictObject({ ...ObservationKey, complete: z.boolean(), data: z.record(z.string(), z.unknown()) }),
    )
    .max(128),
});
export type ObservationReport = z.infer<typeof ObservationReport>;
export const ObservationAssessment = z.object({
  ...ObservationContext,
  checks: z
    .array(
      z.object({
        ...ObservationKey,
        source: z.enum(['workspace', 'report']),
        status: z.enum(['risk', 'pass', 'unknown']),
        fingerprint: z.string().regex(/^[a-f0-9]{16}$/),
        detail: z.string().max(500),
        guidance: z.string().max(500),
        limitation: z.string().max(500),
      }),
    )
    .max(64),
});
export type ObservationAssessment = z.infer<typeof ObservationAssessment>;
export const ScanResult = z.object({
  observations: ObservationAssessment.optional(),
  schemaVersion: z.literal(SCHEMA_VERSION),
  reportType: z.literal('scan'),
  tool: ToolInfo,
  ruleData: RuleDataInfo,
  command: z.string(),
  scope: z.object({
    requested: z.array(z.string()),
    actual: z.array(z.string()),
    projects: z.array(z.string()).optional(),
    ref: z.string().optional(),
  }),
  mode: z.object({ offline: z.boolean(), network: z.literal('none') }),
  workspace: WorkspaceSnapshot,
  coverage: z.array(Capability),
  findings: z.array(Finding),
  errors: z.array(ScanError),
  skipped: z.array(z.object({ analysis: z.string(), reason: z.string() })),
  summary: ScanSummary,
  durationMs: z.number().nonnegative().describe('Volatile'),
  generatedAt: z.string().describe('Volatile ISO timestamp'),
  scanFingerprint: z.string(),
});
export type ScanResult = z.infer<typeof ScanResult>;

export const MigrationStage = z.object({
  readiness: CheckStatus.optional(),
  index: z.number().int(),
  fromAngular: z.string(),
  toAngularMajor: z.number().int(),
  requirements: z.object({
    node: z.string().optional(),
    typescript: z.string().optional(),
    rxjs: z.string().optional(),
    zoneJs: z.string().optional(),
    nx: z.string().optional(),
  }),
  checks: z.array(
    z.object({
      subject: z.string(),
      status: CheckStatus,
      actual: z.string().optional(),
      required: z.string().optional(),
      detail: z.string(),
    }),
  ),
  blockers: z.array(z.string()).describe('Fingerprints of blocking findings'),
  suggestedCommands: z.array(z.string()).describe('Text only; never executed by NgLaunch'),
  validationSteps: z.array(z.string()),
  officialGuide: z.string(),
});

export const MigrationPlan = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  reportType: z.literal('migration-plan'),
  tool: ToolInfo,
  ruleData: RuleDataInfo,
  current: z.object({
    angular: z.string().optional(),
    nx: z.string().optional(),
    node: z.array(z.string()),
    typescript: z.string().optional(),
  }),
  target: z.object({
    angularMajor: z.number().int(),
    nx: z.string().optional(),
    node: z.string().optional(),
  }),
  readiness: CheckStatus,
  stages: z.array(MigrationStage),
  findings: z.array(Finding),
  endOfSupport: z.array(z.object({ major: z.number().int(), status: z.string(), detail: z.string() })),
  limitations: z.array(z.string()),
  scanFingerprint: z.string(),
});
export type MigrationPlan = z.infer<typeof MigrationPlan>;

export const Advisory = z.object({
  id: z.string(),
  aliases: z.array(z.string()),
  package: z.string(),
  severity: Severity,
  title: z.string(),
  url: z.string().optional(),
  vulnerableRange: z.string().optional(),
  paths: z.array(z.string()),
  instances: z.array(z.string()).describe('name@version instances found in lockfile'),
  directDependents: z.array(z.string()),
  scope: z.enum(['prod', 'dev', 'unknown']),
  fix: z
    .object({
      available: z.boolean(),
      package: z.string().optional(),
      version: z.string().optional(),
      semverMajor: z.boolean().optional(),
    })
    .optional(),
});
export type Advisory = z.infer<typeof Advisory>;

export const RemediationCandidate = z.object({
  advisoryIds: z.array(z.string()),
  package: z.string(),
  fromVersion: z.string().optional(),
  toVersion: z.string().optional(),
  verdict: z.enum(['compatible', 'incompatible', 'unverified']),
  reasons: z.array(z.string()),
});

export const AuditReport = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  reportType: z.literal('audit'),
  tool: ToolInfo,
  input: z.object({
    path: z.string(),
    format: z.string(),
    status: CheckStatus,
    importedAt: z.string().describe('Volatile'),
    fileAgeDays: z.number().optional(),
  }),
  advisories: z.array(Advisory),
  rootCauses: z.array(
    z.object({
      directDependency: z.string(),
      advisoryIds: z.array(z.string()),
      instances: z.array(z.string()),
    }),
  ),
  remediations: z.array(RemediationCandidate),
  findings: z.array(Finding),
  limitations: z.array(z.string()),
});
export type AuditReport = z.infer<typeof AuditReport>;

export const ImpactReport = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  reportType: z.literal('impact'),
  tool: ToolInfo,
  base: z.object({ ref: z.string(), oid: z.string() }),
  head: z.object({ ref: z.string(), oid: z.string().optional(), worktree: z.boolean() }),
  changedFiles: z.array(z.object({ path: z.string(), status: z.string(), oldPath: z.string().optional() })),
  projects: z.array(
    z.object({
      name: z.string(),
      impact: z.enum(['direct', 'transitive', 'uncertain']),
      reasons: z.array(z.string()),
      confidence: Confidence,
    }),
  ),
  removedDependencies: z
    .array(
      z.object({
        project: z.string(),
        dependency: z.string(),
        path: z.string(),
        kind: z.enum(['manifest', 'project']),
      }),
    )
    .optional(),
  graphCoverage: z.object({ base: CheckStatus, head: CheckStatus }).optional(),
  globalChanges: z.array(z.string()),
  graphSource: z.array(z.string()),
  suggestedValidation: z.array(z.string()),
  limitations: z.array(z.string()),
});
export type ImpactReport = z.infer<typeof ImpactReport>;

export const ComparisonReport = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  reportType: z.literal('comparison'),
  tool: ToolInfo,
  base: z.object({ ref: z.string(), oid: z.string().optional(), label: z.string() }),
  head: z.object({ ref: z.string(), oid: z.string().optional(), label: z.string() }),
  requestedBaseOid: z.string().optional(),
  rootChanges: z.array(z.object({ project: z.string(), before: z.string(), after: z.string() })).optional(),
  budgetChanges: z
    .array(
      z.object({
        project: z.string(),
        path: z.string(),
        target: z.string(),
        configuration: z.string().optional(),
        type: z.string(),
        name: z.string().optional(),
        threshold: z.string(),
        before: z.string().optional(),
        after: z.string().optional(),
        beforePointer: z.string().optional(),
        afterPointer: z.string().optional(),
        change: z.enum(['added', 'removed', 'increased', 'decreased', 'changed']),
      }),
    )
    .optional(),
  newFindings: z.array(Finding),
  resolvedFindings: z.array(Finding),
  changedFindings: z.array(z.object({ before: Finding, after: Finding, changes: z.array(z.string()) })),
  unchangedCount: z.number().int(),
  versionDrift: z.array(
    z.object({
      name: z.string(),
      source: z.string(),
      before: z.string().optional(),
      after: z.string().optional(),
    }),
  ),
  changedFiles: z.array(z.object({ path: z.string(), status: z.string(), oldPath: z.string().optional() })),
  coverage: z.object({ base: CheckStatus, head: CheckStatus }),
  limitations: z.array(z.string()),
});
export type ComparisonReport = z.infer<typeof ComparisonReport>;

export const Baseline = z.object({
  observationScope: z
    .array(z.string().regex(/^[a-f0-9]{16}$/))
    .max(64)
    .optional(),
  schemaVersion: z.literal(SCHEMA_VERSION),
  reportType: z.literal('baseline'),
  tool: ToolInfo,
  ruleDataRevision: z.string(),
  createdAt: z.string().describe('Volatile'),
  scanFingerprint: z.string(),
  coverage: CheckStatus,
  entries: z.array(
    z.object({
      fingerprint: z.string(),
      ruleId: z.string(),
      severity: Severity,
      confidence: Confidence,
      title: z.string(),
    }),
  ),
});
export type Baseline = z.infer<typeof Baseline>;

const calendarDay = z.iso.date();
export const ExpiryDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((day) => calendarDay.safeParse(day).success, 'Expected a valid calendar date');

export const PolicyAllow = z.object({
  rule: z.string(),
  fingerprint: z.string().optional(),
  reason: z.string().min(3),
  expires: ExpiryDate.optional(),
});

export const Policy = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION).default(SCHEMA_VERSION),
  failOn: z
    .object({
      severity: Severity.default('high'),
      minConfidence: Confidence.default('medium'),
      newFindingsOnly: z.boolean().default(false),
      unknown: z.enum(['ignore', 'warn', 'fail']).default('warn'),
      partialCoverage: z.enum(['ignore', 'warn', 'fail']).default('warn'),
      staleBaseline: z.enum(['ignore', 'warn', 'fail']).default('warn'),
    })
    .default({
      severity: 'high',
      minConfidence: 'medium',
      newFindingsOnly: false,
      unknown: 'warn',
      partialCoverage: 'warn',
      staleBaseline: 'warn',
    }),
  rules: z
    .record(z.string(), z.object({ enabled: z.boolean().optional(), severity: Severity.optional() }))
    .default({}),
  allow: z.array(PolicyAllow).default([]),
  baselineMaxAgeDays: z.number().int().positive().default(90),
});
export type Policy = z.infer<typeof Policy>;

export const PolicyEvaluation = z.object({
  outcome: z.enum(['pass', 'fail', 'incomplete']),
  exitCode: z.union([z.literal(0), z.literal(1), z.literal(3)]),
  violations: z.array(z.object({ fingerprint: z.string(), ruleId: z.string(), reason: z.string() })),
  warnings: z.array(z.string()),
  suppressed: z.array(z.object({ fingerprint: z.string(), ruleId: z.string(), reason: z.string() })),
  expiredAllows: z.array(z.string()),
});
export type PolicyEvaluation = z.infer<typeof PolicyEvaluation>;

const SuiteLabel = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9@][A-Za-z0-9._@/-]*$/);
const RunRevision = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i);
export const EvidenceExpectations = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  requiredSuites: z
    .array(
      z.strictObject({
        project: SuiteLabel,
        id: SuiteLabel,
        requiredShards: z.array(SuiteLabel).min(1).max(8),
      }),
    )
    .min(1)
    .max(8),
});
export const EvidenceProvenance = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  executionId: SuiteLabel,
  revision: RunRevision,
  artifacts: z
    .array(
      z.strictObject({
        input: z.number().int().min(0).max(7),
        project: SuiteLabel,
        suite: SuiteLabel,
        role: z.enum(['shard', 'aggregate']),
        shard: SuiteLabel.optional(),
      }),
    )
    .max(8),
});
const EvidenceAssessment = z.object({
  provenance: EvidenceProvenance.optional(),
  executionId: SuiteLabel,
  revision: RunRevision,
  status: z.enum(['pass', 'fail', 'unknown']),
  suites: z.array(
    z.object({
      project: SuiteLabel,
      id: SuiteLabel,
      requiredShards: z.array(SuiteLabel),
      receivedShards: z.array(SuiteLabel),
      missingShards: z.array(SuiteLabel),
      inputs: z.array(z.number().int()),
      status: z.enum(['pass', 'fail', 'unknown']),
    }),
  ),
  issues: z.array(
    z.object({
      code: z.enum(['missing', 'duplicate', 'conflict', 'context', 'unbound', 'inconclusive']),
      detail: z.string(),
    }),
  ),
});
export type EvidenceAssessment = z.infer<typeof EvidenceAssessment>;

export const ValidationResult = z.object({
  observations: ObservationAssessment.optional(),
  unverified: z
    .array(z.object({ fingerprint: z.string(), ruleId: z.string(), title: z.string() }))
    .optional(),
  schemaVersion: z.literal(SCHEMA_VERSION),
  reportType: z.literal('validation'),
  tool: ToolInfo,
  baseline: z.object({
    path: z.string().optional(),
    createdAt: z.string(),
    ruleDataRevision: z.string(),
    stale: z.boolean(),
    ruleDataChanged: z.boolean(),
    ageDays: z.number(),
  }),
  newFindings: z.array(Finding),
  resolved: z.array(z.object({ fingerprint: z.string(), ruleId: z.string(), title: z.string() })),
  persisting: z.number().int(),
  coverage: CheckStatus,
  evidenceAssessment: EvidenceAssessment.optional(),
  externalEvidence: z.array(
    z.object({ path: z.string(), kind: z.string(), status: CheckStatus, detail: z.string() }),
  ),
  policy: PolicyEvaluation.optional(),
  executed: z.literal(false).describe('NgLaunch never executes builds or tests in validate'),
  limitations: z.array(z.string()),
});
export type ValidationResult = z.infer<typeof ValidationResult>;

export const CONTRACTS = {
  ObservationRequirements,
  ObservationReport,
  ObservationAssessment,
  WorkspaceSnapshot,
  DependencyGraph,
  Finding,
  Evidence,
  MigrationPlan,
  AuditReport,
  ImpactReport,
  ComparisonReport,
  Baseline,
  Policy,
  ScanResult,
  EvidenceExpectations,
  EvidenceProvenance,
  ValidationResult,
} as const;

import { buildWorkspaceModel } from '@nglaunch/adapters';
import {
  type AuditReport,
  CONFIDENCE_ORDER,
  type Confidence,
  coverageIncomplete,
  DEFAULT_POLICY,
  type Edition,
  ExitCode,
  evaluatePolicy,
  FsFileSource,
  isNgLaunchError,
  type Limits,
  NgLaunchError,
  type PolicyEvaluation,
  publicText,
  type RuleMeta,
  redact,
  resolveWorkspaceRoot,
  type ScanResult,
  SEVERITY_ORDER,
  type Severity,
  TOOL_VERSION,
} from '@nglaunch/core';
import {
  allRuleMeta,
  buildAuditReport,
  type Category,
  COMMAND_CATEGORIES,
  explainPackage,
  explainRule,
  loadObservations,
  type ObservationFiles,
  type Rule,
  scan,
} from '@nglaunch/engine';
import {
  renderAuditText,
  renderJson,
  renderPackageText,
  renderRuleText,
  renderScanMarkdown,
  renderScanText,
  shouldColor,
  type TextOptions,
} from '@nglaunch/reporting/community';
import { Command, CommanderError, Option } from 'commander';
import { type Io, readInputFile, writeOutputFile } from './io.js';

export const PRO_ONLY_COMMANDS = [
  'migrate',
  'compare',
  'impact',
  'validate',
  'baseline',
  'ci',
  'report',
  'studio',
];

export interface CommonOptions extends ObservationFiles {
  workspace: string;
  format: string;
  output?: string;
  quiet?: boolean;
  color?: boolean;
  verbose?: boolean;
  maxFindings: string;
  project?: string[];
  installed?: boolean;
  online?: boolean;
  offline?: boolean;
  failOn?: Severity;
  minConfidence?: Confidence;
  requireComplete?: boolean;
  maxFileMb?: string;
  maxGraphNodes?: string;
  config?: boolean;
}

export type ScanRenderer = (r: ScanResult, opts: TextOptions) => string;

export interface CliContext {
  io: Io;
  edition: Edition;
  binName: string;
  extraRules: Rule[];
  extraRuleMeta: RuleMeta[];
  scanFormats: Record<string, ScanRenderer>;
  /** Pro hook to enrich audit reports. */
  enrichAudit?: (report: AuditReport, scanCtx: Awaited<ReturnType<typeof scan>>['ctx']) => AuditReport;
  /** Pro hook for findings-based formats on non-scan reports (e.g. SARIF for audit). */
  findingsFormats?: Record<string, (findings: ScanResult['findings']) => string>;
  /** MCP server launcher (wired by the entrypoint to keep the CLI module light). */
  startMcp?: (
    workspaceRoot: string,
    opts: { maxResponseBytes?: number; timeoutMs?: number },
  ) => Promise<void>;
}

export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

export const communityScanFormats: Record<string, ScanRenderer> = {
  terminal: (r, o) => renderScanText(r, o),
  json: (r) => renderJson(r),
  markdown: (r, o) => renderScanMarkdown(r, { maxFindings: o.maxFindings }),
};

export function textOptions(ctx: CliContext, o: CommonOptions): TextOptions {
  const max = Number(o.maxFindings);
  if (!Number.isInteger(max) || max < 1 || max > 100_000)
    throw new NgLaunchError('E_USAGE', '--max-findings must be an integer between 1 and 100000');
  return {
    color: shouldColor({ noColor: o.color === false, isTTY: ctx.io.isTTY && !o.output, env: ctx.io.env }),
    maxFindings: max,
    verbose: !!o.verbose,
    quiet: !!o.quiet,
  };
}

export function limitsFrom(o: CommonOptions): Partial<Limits> {
  const l: Partial<Limits> = {};
  if (o.maxFileMb !== undefined) {
    const n = Number(o.maxFileMb);
    if (!Number.isFinite(n) || n <= 0 || n > 1024)
      throw new NgLaunchError('E_USAGE', '--max-file-mb must be between 0 and 1024');
    l.maxFileBytes = Math.floor(n * 1024 * 1024);
    l.maxLockfileBytes = Math.max(l.maxFileBytes, 64 * 1024 * 1024);
  }
  if (o.maxGraphNodes !== undefined) {
    const n = Number(o.maxGraphNodes);
    if (!Number.isInteger(n) || n < 100 || n > 5_000_000)
      throw new NgLaunchError('E_USAGE', '--max-graph-nodes must be an integer between 100 and 5000000');
    l.maxGraphNodes = n;
  }
  return l;
}

export function addCommonOptions(cmd: Command, formats: string[], defaultFormat = 'terminal'): Command {
  return cmd
    .option('-w, --workspace <dir>', 'workspace root to analyze (read-only)', '.')
    .addOption(new Option('-f, --format <format>', 'output format').choices(formats).default(defaultFormat))
    .option('-o, --output <file>', 'write the result to this file (atomic) instead of stdout')
    .option('-q, --quiet', 'print only findings and the summary line')
    .option('--no-color', 'disable ANSI colors (NO_COLOR is also honored)')
    .option('-v, --verbose', 'show all evidence, limitations and fingerprints')
    .option('--max-findings <n>', 'maximum findings shown in terminal/markdown output', '50')
    .option('-p, --project <names...>', 'limit project-scoped rules to these projects')
    .option('--installed', 'also read installed package manifests under node_modules for key packages')
    .option('--offline', 'offline mode (default; NgLaunch v1.0 never uses the network)')
    .option('--online', 'request network access (not available in v1.0)')
    .option('--no-config', 'ignore nglaunch.config.json')
    .option('--max-file-mb <n>', 'raise the per-file size limit for trusted inputs')
    .option('--max-graph-nodes <n>', 'raise the dependency graph node limit');
}

export function addThresholdOptions(cmd: Command): Command {
  return cmd
    .addOption(
      new Option('--fail-on <severity>', 'exit 1 when a finding at or above this severity exists').choices(
        SEVERITIES,
      ),
    )
    .addOption(
      new Option('--min-confidence <level>', 'ignore findings below this confidence for --fail-on')
        .choices(['high', 'medium', 'low'])
        .default('medium'),
    )
    .option('--require-complete', 'exit 3 when analysis coverage is incomplete');
}

export async function resolveSource(
  ctx: CliContext,
  o: CommonOptions,
): Promise<{ root: string; source: FsFileSource }> {
  if (o.online) {
    throw new NgLaunchError(
      'E_UNSUPPORTED',
      'Online mode is not available in NgLaunch v1.0; all analysis runs offline from local metadata and bundled rule data.',
    );
  }
  const root = await resolveWorkspaceRoot(o.workspace, ctx.io.cwd);
  return { root, source: new FsFileSource(root, limitsFrom(o)) };
}

export async function emit(
  ctx: CliContext,
  o: Pick<CommonOptions, 'output' | 'quiet'>,
  content: string,
): Promise<void> {
  if (o.output) {
    await writeOutputFile(ctx.io.cwd, o.output, content);
    if (!o.quiet) ctx.io.stderr('Wrote output file\n');
  } else {
    ctx.io.stdout(content);
  }
}

/** Community basic threshold policy (severity/confidence + optional completeness). */
export function thresholdExit(
  r: ScanResult,
  o: CommonOptions,
  now: Date,
): { exit: number; evaluation?: PolicyEvaluation } {
  if (!o.failOn && !o.requireComplete) return { exit: ExitCode.OK };
  const policy = {
    ...DEFAULT_POLICY,
    failOn: {
      ...DEFAULT_POLICY.failOn,
      severity: o.failOn ?? 'critical',
      minConfidence: o.minConfidence ?? 'medium',
      unknown: 'warn' as const,
      partialCoverage: o.requireComplete ? ('fail' as const) : ('ignore' as const),
    },
  };
  const findings = o.failOn ? r.findings : [];
  const evaluation = evaluatePolicy(findings, policy, { coverageIncomplete: coverageIncomplete(r), now });
  return { exit: evaluation.exitCode, evaluation };
}

export function observationOptions(cmd: Command): Command {
  return cmd
    .option(
      '--requirements <file>',
      'required observation checks, project and expected execution context (JSON)',
    )
    .option('--observations <file>', 'explicit fact report for the required checks (JSON, never executed)');
}
export function observationInputs(ctx: CliContext, o: ObservationFiles) {
  return loadObservations(
    o,
    async (file, limit) => (await readInputFile(ctx.io.cwd, file, limit, true)).text,
  );
}
export function scanCommand(
  program: Command,
  ctx: CliContext,
  name: string,
  description: string,
  categories: Category[],
): Command {
  const cmd = addThresholdOptions(
    addCommonOptions(program.command(name).description(description), Object.keys(ctx.scanFormats)),
  );
  if (name === 'doctor') observationOptions(cmd);
  cmd.action(async (o: CommonOptions) => {
    const { root, source } = await resolveSource(ctx, o);
    const now = ctx.io.now();
    const { result } = await scan({
      source,
      edition: ctx.edition,
      command: name,
      observations: await observationInputs(ctx, o),
      categories,
      ...(o.project ? { projects: o.project } : {}),
      ...(o.installed ? { readInstalled: true } : {}),
      extraRules: ctx.extraRules,
      redactRoot: root,
      now,
      noConfig: o.config === false,
      limits: limitsFrom(o),
    });
    const render = ctx.scanFormats[o.format]!;
    await emit(ctx, o, render(result, textOptions(ctx, o)));
    const { exit, evaluation } = thresholdExit(result, o, now);
    if (evaluation && !o.quiet) {
      for (const w of evaluation.warnings) ctx.io.stderr(`warning: ${w}\n`);
      if (evaluation.outcome !== 'pass')
        ctx.io.stderr(`policy: ${evaluation.outcome} (${evaluation.violations.length} violation(s))\n`);
    }
    process.exitCode = exit;
  });
  return cmd;
}

export function createProgram(ctx: CliContext): Command {
  const program = new Command(ctx.binName);
  program
    .description(
      `NgLaunch ${ctx.edition === 'pro' ? 'Pro' : 'Community'} — local-first, evidence-driven diagnostics for Angular and Nx workspaces. Read-only and offline by default.`,
    )
    .version(`${ctx.binName} ${TOOL_VERSION} (${ctx.edition})`, '-V, --version', 'print the version')
    .helpOption('-h, --help', 'show help')
    .showHelpAfterError('(run with --help for usage)')
    .exitOverride()
    .configureOutput({
      writeOut: (s) => ctx.io.stdout(s),
      writeErr: (s) => ctx.io.stderr(publicText(s, { workspaceRoot: ctx.io.cwd })),
      // Deterministic wrapping: COLUMNS when set, the terminal width on a TTY, otherwise 80.
      getOutHelpWidth: () => helpWidth(ctx),
      getErrHelpWidth: () => helpWidth(ctx),
    })
    .addHelpText(
      'after',
      `
Exit codes: 0 ok · 1 policy violated · 2 usage/config error · 3 required evidence incomplete · 4 internal error

Examples:
  $ ${ctx.binName} doctor --workspace .
  $ ${ctx.binName} compatibility --format json
  $ ${ctx.binName} dependencies --package @angular/core
  $ ${ctx.binName} audit --input ./audit.json
  $ ${ctx.binName} explain --rule NGL-C002
  $ ${ctx.binName} doctor --fail-on high --format markdown --output report.md`,
    );

  scanCommand(
    program,
    ctx,
    'doctor',
    'run all workspace, compatibility, dependency and configuration checks',
    COMMAND_CATEGORIES.doctor!,
  );
  scanCommand(program, ctx, 'compatibility', 'check Angular/Node/TypeScript/RxJS/Nx compatibility', [
    'compatibility',
  ]);
  scanCommand(
    program,
    ctx,
    'config',
    'check tsconfig, angular.json/project.json, Nx plugins, Node and CI declarations',
    ['configuration'],
  );

  const deps = addThresholdOptions(
    addCommonOptions(
      program
        .command('dependencies')
        .description('dependency and peer conflicts; with --package, explain why a package is installed'),
      Object.keys(ctx.scanFormats),
    ),
  ).option('--package <name>', 'explain the dependency paths of one package');
  deps.action(async (o: CommonOptions & { package?: string }) => {
    const { root, source } = await resolveSource(ctx, o);
    const now = ctx.io.now();
    if (o.package) {
      if (!['terminal', 'json'].includes(o.format))
        throw new NgLaunchError('E_USAGE', '--package supports --format terminal or json');
      const model = await buildWorkspaceModel(source, { limits: limitsFrom(o) });
      const e = explainPackage(model, o.package, ctx.edition);
      await emit(
        ctx,
        o,
        o.format === 'json' ? renderJson(e) : renderPackageText(e, textOptions(ctx, o).color),
      );
      return;
    }
    const { result } = await scan({
      source,
      edition: ctx.edition,
      command: 'dependencies',
      categories: ['dependencies'],
      extraRules: ctx.extraRules,
      redactRoot: root,
      now,
      noConfig: o.config === false,
      ...(o.installed ? { readInstalled: true } : {}),
      limits: limitsFrom(o),
    });
    await emit(ctx, o, ctx.scanFormats[o.format]!(result, textOptions(ctx, o)));
    process.exitCode = thresholdExit(result, o, now).exit;
  });

  const auditFormats = ['terminal', 'json', ...Object.keys(ctx.findingsFormats ?? {})];
  const audit = addThresholdOptions(
    addCommonOptions(
      program
        .command('audit')
        .description(
          'import an npm/pnpm/Yarn audit JSON report and correlate it with the lockfile (never runs an audit)',
        ),
      auditFormats,
    ),
  )
    .requiredOption('-i, --input <file>', 'audit JSON produced by npm/pnpm/yarn audit --json')
    .option('--audit-date <YYYY-MM-DD>', 'date the audit was produced (default: file modification time)');
  audit.action(async (o: CommonOptions & { input: string; auditDate?: string }) => {
    const { root, source } = await resolveSource(ctx, o);
    const now = ctx.io.now();
    const input = await readInputFile(ctx.io.cwd, o.input);
    let produced = input.mtime;
    if (o.auditDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(o.auditDate))
        throw new NgLaunchError('E_USAGE', '--audit-date must be YYYY-MM-DD');
      produced = new Date(`${o.auditDate}T00:00:00Z`);
    }
    const { ctx: actx, model } = await scan({
      source,
      edition: ctx.edition,
      command: 'audit',
      categories: [],
      extraRules: [],
      redactRoot: root,
      now,
      noConfig: true,
      limits: limitsFrom(o),
    });
    const label = redact(
      input.abs.startsWith(root) ? input.abs.slice(root.length + 1).replace(/\\/g, '/') : input.abs,
      { workspaceRoot: root },
    );
    let report = buildAuditReport(
      model,
      { text: input.text, label, ageDays: (now.getTime() - produced.getTime()) / 86_400_000 },
      ctx.edition,
      now,
    );
    if (ctx.enrichAudit) report = ctx.enrichAudit(report, actx);
    const ff = ctx.findingsFormats?.[o.format];
    await emit(
      ctx,
      o,
      o.format === 'json'
        ? renderJson(report)
        : ff
          ? ff(report.findings)
          : renderAuditText(report, textOptions(ctx, o)),
    );
    if (o.failOn) {
      const ev = evaluatePolicy(
        report.findings,
        {
          ...DEFAULT_POLICY,
          failOn: {
            ...DEFAULT_POLICY.failOn,
            severity: o.failOn,
            minConfidence: o.minConfidence ?? 'medium',
          },
        },
        { coverageIncomplete: report.input.status !== 'pass', now },
      );
      process.exitCode = ev.exitCode;
    }
  });

  program
    .command('explain')
    .description('explain a rule: rationale, fix, false-positive controls and sources')
    .requiredOption('-r, --rule <id>', 'rule id, e.g. NGL-C002')
    .addOption(
      new Option('-f, --format <format>', 'output format').choices(['terminal', 'json']).default('terminal'),
    )
    .action((o: { rule: string; format: string }) => {
      const r = explainRule(o.rule, ctx.extraRuleMeta);
      ctx.io.stdout(o.format === 'json' ? renderJson(r) : renderRuleText(r));
    });

  program
    .command('rules')
    .description('list all rules available in this edition')
    .addOption(
      new Option('-f, --format <format>', 'output format').choices(['terminal', 'json']).default('terminal'),
    )
    .action((o: { format: string }) => {
      const rules = allRuleMeta(ctx.extraRuleMeta).filter(
        (r) => ctx.edition === 'pro' || r.edition === 'community',
      );
      ctx.io.stdout(
        o.format === 'json'
          ? renderJson(rules)
          : `${rules.map((r) => `${r.id}  ${r.defaultSeverity.padEnd(8)} ${r.category.padEnd(14)} ${r.title}${r.edition === 'pro' ? ' (Pro)' : ''}`).join('\n')}\n`,
      );
    });

  program
    .command('mcp')
    .description('start the MCP server over stdio for a single workspace root (read-only, offline)')
    .requiredOption(
      '-w, --workspace <dir>',
      'workspace root the server may read (required; never inferred from the client)',
    )
    .option('--max-response-kb <n>', 'maximum tool response size in KiB', '256')
    .option('--tool-timeout-ms <n>', 'per-tool timeout in milliseconds', '60000')
    .action(async (o: { workspace: string; maxResponseKb: string; toolTimeoutMs: string }) => {
      if (!ctx.startMcp) throw new NgLaunchError('E_INTERNAL', 'MCP server not available in this build');
      const root = await resolveWorkspaceRoot(o.workspace, ctx.io.cwd);
      const kb = Number(o.maxResponseKb);
      const ms = Number(o.toolTimeoutMs);
      if (!Number.isInteger(kb) || kb < 8 || kb > 8192)
        throw new NgLaunchError('E_USAGE', '--max-response-kb must be between 8 and 8192');
      if (!Number.isInteger(ms) || ms < 1000 || ms > 600_000)
        throw new NgLaunchError('E_USAGE', '--tool-timeout-ms must be between 1000 and 600000');
      await ctx.startMcp(root, { maxResponseBytes: kb * 1024, timeoutMs: ms });
    });

  return program;
}

export function minConfidenceOk(c: Confidence, min: Confidence): boolean {
  return CONFIDENCE_ORDER[c] >= CONFIDENCE_ORDER[min];
}
export function severityOk(s: Severity, min: Severity): boolean {
  return SEVERITY_ORDER[s] >= SEVERITY_ORDER[min];
}

/** Runs the CLI and returns the process exit code. Never throws. */
function helpWidth(ctx: CliContext): number {
  const c = Number(ctx.io.env.COLUMNS);
  if (Number.isInteger(c) && c >= 40 && c <= 300) return c;
  return ctx.io.isTTY && process.stdout.columns ? process.stdout.columns : 80;
}

export async function runCli(
  argv: string[],
  ctx: CliContext,
  extend?: (program: Command) => void,
): Promise<number> {
  const program = createProgram(ctx);
  extend?.(program);
  process.exitCode = 0;
  try {
    await program.parseAsync(argv, { from: 'user' });
    return typeof process.exitCode === 'number' ? process.exitCode : 0;
  } catch (e) {
    if (e instanceof CommanderError) {
      if (e.code === 'commander.helpDisplayed' || e.code === 'commander.version' || e.exitCode === 0)
        return 0;
      if (e.code === 'commander.unknownCommand' && ctx.edition === 'community') {
        const cmd = argv.find((a) => !a.startsWith('-'));
        if (cmd && PRO_ONLY_COMMANDS.includes(cmd))
          ctx.io.stderr(`hint: "${cmd}" is part of NgLaunch Pro (nglaunch-pro). See docs/editions.md.\n`);
      }
      return ExitCode.USAGE;
    }
    if (isNgLaunchError(e)) {
      ctx.io.stderr(
        `error [${e.code}]: ${publicText(e.message, { workspaceRoot: ctx.io.cwd })
          .replace(/[\r\n]/g, ' ')
          .slice(0, 512)}\n`,
      );
      if (e.hint) ctx.io.stderr(`hint: ${publicText(e.hint)}\n`);
      return e.exitCode;
    }
    ctx.io.stderr('Internal error. Check local paths, permissions and input formats.\n');
    return ExitCode.INTERNAL;
  }
}

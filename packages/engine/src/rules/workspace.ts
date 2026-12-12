import { type FindingDraft, type RuleDefinition, rangeOf, satisfies } from '@nglaunch/core';
import type { AnalysisContext } from '../context.js';

type Rule = RuleDefinition<AnalysisContext>;

const LOCK_MANAGER: Record<string, string> = {
  'package-lock.json': 'npm',
  'npm-shrinkwrap.json': 'npm',
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
};

export const W001: Rule = {
  id: 'NGL-W001',
  category: 'workspace',
  title: 'Multiple lockfiles',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Lockfiles from different package managers resolve dependencies independently; installs can diverge between developers and CI.',
    fix: 'Keep the lockfile of the package manager you use (see the packageManager field) and delete the others.',
    falsePositives: 'Intentional during a package-manager migration; suppress with a reason and expiry.',
    sources: ['https://docs.npmjs.com/cli/configuring-npm/package-lock-json'],
  },
  applies: (ctx) => (ctx.model.lockfiles.length > 1 ? true : 'fewer than two lockfiles'),
  evaluate: (ctx) => {
    const files = ctx.model.lockfiles.map((l) => l.path).sort();
    return [
      {
        identity: files,
        confidence: 'high',
        title: 'Multiple lockfiles found',
        message: `The workspace root contains ${files.length} lockfiles (${files.join(', ')}).`,
        actual: files.join(', '),
        expected: 'exactly one lockfile',
        evidence: files.map((f) => ({ kind: 'lockfile' as const, path: f })),
      },
    ];
  },
};

export const W002: Rule = {
  id: 'NGL-W002',
  category: 'workspace',
  title: 'Missing lockfile',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Without a lockfile, every install may resolve different versions; compatibility analysis falls back to declared ranges.',
    fix: 'Generate and commit a lockfile with your package manager (for example `npm install --package-lock-only`).',
    falsePositives: 'Libraries that intentionally do not commit lockfiles.',
    sources: ['https://docs.npmjs.com/cli/configuring-npm/package-lock-json'],
  },
  applies: (ctx) => {
    const m = ctx.model.rootManifest;
    if (!m) return 'no root package.json';
    const hasDeps = Object.keys(m.dependencies).length + Object.keys(m.devDependencies).length > 0;
    return hasDeps && ctx.model.lockfiles.length === 0 ? true : 'lockfile present or no dependencies';
  },
  evaluate: () => [
    {
      identity: ['missing-lockfile'],
      confidence: 'high',
      title: 'No lockfile found',
      message: 'Dependencies are declared but no supported lockfile exists at the workspace root.',
      expected: 'package-lock.json, pnpm-lock.yaml or yarn.lock',
      path: 'package.json',
      evidence: [{ kind: 'manifest', path: 'package.json' }],
      limitations: [
        'Version checks use the lowest version admitted by declared ranges and may not match a real install.',
      ],
    },
  ],
};

export const W003: Rule = {
  id: 'NGL-W003',
  category: 'workspace',
  title: 'packageManager field disagrees with lockfile',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Corepack and CI use the packageManager field; a different lockfile means the declared tool is not the one maintaining dependencies.',
    fix: 'Align the packageManager field with the lockfile actually committed, or regenerate the lockfile with the declared tool.',
    falsePositives: 'Repositories in the middle of a package-manager migration.',
    sources: ['https://nodejs.org/api/packages.html#packagemanager'],
  },
  applies: (ctx) =>
    ctx.model.rootManifest?.packageManager && ctx.model.lockfiles.length
      ? true
      : 'no packageManager field or lockfile',
  evaluate: (ctx) => {
    const declared = ctx.model.rootManifest!.packageManager!;
    const name = declared.split('@')[0]!;
    const managers = new Set(ctx.model.lockfiles.map((l) => LOCK_MANAGER[l.path]));
    const out: FindingDraft[] = [];
    if (!managers.has(name)) {
      out.push({
        identity: [declared.split('@')[0], [...managers].sort()],
        confidence: 'high',
        title: `packageManager declares ${name} but no ${name} lockfile exists`,
        message: `package.json declares "${declared}" while the lockfile(s) belong to ${[...managers].join(', ')}.`,
        actual: ctx.model.lockfiles.map((l) => l.path).join(', '),
        expected: `${name} lockfile`,
        path: 'package.json',
        evidence: [
          {
            kind: 'manifest',
            path: 'package.json',
            pointer: '/packageManager',
            excerpt: `"packageManager": "${declared}"`,
          },
          ...ctx.model.lockfiles.map((l) => ({ kind: 'lockfile' as const, path: l.path })),
        ],
      });
    } else if (name === 'yarn') {
      const ver = declared.split('@')[1] ?? '';
      const lf = ctx.model.lockfiles.find((l) => l.path === 'yarn.lock');
      const classicLock = lf?.manager === 'yarn-classic';
      const classicDecl = /^1\./.test(ver);
      if (lf?.result && classicLock !== classicDecl) {
        out.push({
          identity: ['yarn-generation', classicDecl, classicLock],
          confidence: 'high',
          title: 'Yarn version and yarn.lock generation disagree',
          message: `packageManager declares yarn ${ver} but yarn.lock is in ${classicLock ? 'Classic (v1)' : 'Berry (v2+)'} format.`,
          actual: lf.result.graph.format,
          expected: classicDecl ? 'yarn-classic-v1' : 'yarn-berry',
          path: 'yarn.lock',
          evidence: [
            {
              kind: 'manifest',
              path: 'package.json',
              pointer: '/packageManager',
              excerpt: `"packageManager": "${declared}"`,
            },
            { kind: 'lockfile', path: 'yarn.lock' },
          ],
        });
      }
    }
    return out;
  },
};

export const W004: Rule = {
  id: 'NGL-W004',
  category: 'workspace',
  title: 'Manifest and lockfile out of sync',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'A declared dependency missing from the lockfile, or resolved to a version outside its declared range, means the lockfile is stale; CI installs (npm ci, --frozen-lockfile) fail or install unexpected versions.',
    fix: 'Re-run your package manager install to refresh the lockfile, review the diff, and commit both files together.',
    falsePositives: 'Aliased or protocol dependencies (file:, git:, catalog:) are not compared.',
    sources: ['https://docs.npmjs.com/cli/commands/npm-ci'],
  },
  applies: (ctx) => (ctx.model.graph ? true : 'no parsed lockfile'),
  evaluate: (ctx) => {
    const g = ctx.model.graph!.graph;
    const out: FindingDraft[] = [];
    for (const m of ctx.model.manifests) {
      const dir = m.path === 'package.json' ? '.' : m.path.slice(0, -'/package.json'.length);
      const imp = g.importers.find((i) => i.path === dir);
      if (!imp) {
        if (g.format.startsWith('npm-lockfile-v1') && dir !== '.') continue;
        out.push({
          identity: ['missing-importer', m.path],
          confidence: 'high',
          title: `Workspace package ${m.name ?? dir} is not recorded in the lockfile`,
          message: `${m.path} has no corresponding importer entry in ${g.source}.`,
          path: m.path,
          evidence: [
            { kind: 'manifest', path: m.path },
            { kind: 'lockfile', path: g.source },
          ],
        });
        continue;
      }
      for (const field of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
        for (const [name, spec] of Object.entries(m[field])) {
          const range = rangeOf(spec);
          if (!range || spec.startsWith('workspace:') || spec.startsWith('npm:')) continue;
          const entry = imp.dependencies[name];
          if (!entry) {
            if (field === 'optionalDependencies') continue;
            out.push({
              identity: ['missing', m.path, name],
              confidence: 'high',
              title: `${name} is declared but missing from the lockfile`,
              message: `${m.path} declares ${name}@${spec} in ${field}, but ${g.source} has no entry for it.`,
              actual: 'absent',
              expected: spec,
              path: m.path,
              package: name,
              evidence: [
                {
                  kind: 'manifest',
                  path: m.path,
                  pointer: `/${field}/${name.replace(/\//g, '~1')}`,
                  excerpt: `"${name}": "${spec}"`,
                },
                { kind: 'lockfile', path: g.source },
              ],
            });
            continue;
          }
          if (entry.resolved && entry.resolved !== 'workspace' && !satisfies(entry.resolved, range)) {
            out.push({
              identity: ['range', m.path, name],
              confidence: 'high',
              title: `${name} lockfile version ${entry.resolved} does not satisfy ${spec}`,
              message: `${m.path} declares ${name}@${spec}, but ${g.source} resolves ${entry.resolved}.`,
              actual: entry.resolved,
              expected: spec,
              path: m.path,
              package: name,
              evidence: [
                {
                  kind: 'manifest',
                  path: m.path,
                  pointer: `/${field}/${name.replace(/\//g, '~1')}`,
                  excerpt: `"${name}": "${spec}"`,
                },
                { kind: 'lockfile', path: g.source, pointer: name, excerpt: `${name}@${entry.resolved}` },
              ],
            });
          } else if (
            entry.range &&
            entry.range !== spec &&
            !entry.range.startsWith('(') &&
            !g.format.startsWith('yarn')
          ) {
            out.push({
              identity: ['specifier', m.path, name],
              severity: 'medium',
              confidence: 'high',
              title: `${name} specifier changed since the lockfile was written`,
              message: `${m.path} declares "${spec}" but the lockfile recorded "${entry.range}".`,
              actual: entry.range,
              expected: spec,
              path: m.path,
              package: name,
              evidence: [
                {
                  kind: 'manifest',
                  path: m.path,
                  pointer: `/${field}/${name.replace(/\//g, '~1')}`,
                  excerpt: `"${name}": "${spec}"`,
                },
                { kind: 'lockfile', path: g.source, pointer: name, excerpt: `specifier ${entry.range}` },
              ],
            });
          }
        }
      }
    }
    return out;
  },
};

export const W005: Rule = {
  id: 'NGL-W005',
  category: 'workspace',
  title: 'No Angular or Nx workspace detected',
  defaultSeverity: 'info',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'NgLaunch rules target Angular CLI and Nx workspaces; without them most checks are not applicable.',
    fix: 'Point --workspace at the directory that contains angular.json, nx.json or the root package.json.',
    falsePositives:
      'Workspaces whose configuration exists only in JS/TS files, which NgLaunch never evaluates.',
    sources: [],
  },
  applies: () => true,
  evaluate: (ctx) => {
    const m = ctx.model;
    const hasAngular = m.manifests.some(
      (x) => x.dependencies['@angular/core'] || x.devDependencies['@angular/core'],
    );
    if (m.angularJson || m.nxJson || hasAngular) return [];
    return [
      {
        identity: ['no-angular-nx'],
        confidence: 'high',
        status: 'unknown',
        title: 'No Angular or Nx workspace detected',
        message: 'Neither angular.json, nx.json nor an @angular/core dependency was found.',
        evidence: m.rootManifest ? [{ kind: 'manifest', path: 'package.json' }] : [],
      },
    ];
  },
};

export const W006: Rule = {
  id: 'NGL-W006',
  category: 'workspace',
  title: 'Unreadable or malformed metadata file',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'Malformed manifests or configs break tooling and leave NgLaunch with incomplete coverage.',
    fix: 'Fix the syntax error reported in the evidence, then re-run the scan.',
    falsePositives: 'Files intentionally excluded from tooling; move them out of the workspace scan scope.',
    sources: [],
  },
  applies: (ctx) => (ctx.model.errors.length ? true : 'no read or parse errors'),
  evaluate: (ctx) =>
    ctx.model.errors
      .filter((e) => e.path && ['E_PARSE', 'E_INPUT_TOO_LARGE', 'E_PATH_ESCAPE'].includes(e.code))
      .map((e) => ({
        identity: [e.code, e.path],
        severity: e.code === 'E_PATH_ESCAPE' ? ('medium' as const) : undefined,
        confidence: 'high' as const,
        status: 'partial' as const,
        title:
          e.code === 'E_PATH_ESCAPE' ? `Symlink escapes workspace: ${e.path}` : `Could not analyze ${e.path}`,
        message: e.message,
        path: e.path,
        evidence: [{ kind: 'config' as const, path: e.path!, excerpt: e.message }],
        limitations: ['Analyses depending on this file report partial coverage.'],
      })),
};

export const W007: Rule = {
  id: 'NGL-W007',
  category: 'workspace',
  title: 'Unsupported lockfile',
  defaultSeverity: 'low',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'NgLaunch could not build a dependency graph from this lockfile; dependency checks fall back to declared ranges.',
    fix: 'Use a supported lockfile format (see docs/reference/capability-matrix.md) or accept reduced coverage.',
    falsePositives: 'None: this reports a coverage limitation, not a defect in your project.',
    sources: [],
  },
  applies: (ctx) =>
    ctx.model.lockfiles.some((l) => l.error || l.result?.graph.status === 'unknown')
      ? true
      : 'all lockfiles supported',
  evaluate: (ctx) =>
    ctx.model.lockfiles
      .filter((l) => l.error || l.result?.graph.status === 'unknown')
      .map((l) => ({
        identity: [l.path],
        confidence: 'high' as const,
        status: 'unknown' as const,
        title: `Lockfile ${l.path} could not be analyzed`,
        message: l.error ?? l.result?.graph.limitations.join(' ') ?? 'unsupported',
        path: l.path,
        evidence: [{ kind: 'lockfile' as const, path: l.path }],
      })),
};

export const workspaceRules: Rule[] = [W001, W002, W003, W004, W005, W006, W007];

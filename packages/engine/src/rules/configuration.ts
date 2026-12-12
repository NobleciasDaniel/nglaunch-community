import type { FileSource } from '@nglaunch/core';
import {
  asString,
  type FindingDraft,
  isRecord,
  normalizeRelative,
  type RuleDefinition,
  rangeSubset,
  rangesIntersect,
} from '@nglaunch/core';
import semver from 'semver';
import { type AnalysisContext, angularRow, inScope, ruleDataEvidence, versionOf } from '../context.js';

type Rule = RuleDefinition<AnalysisContext>;

const posixDir = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** Joins a config-relative path; returns undefined if it escapes the workspace (not analyzable). */
export function joinRel(baseDir: string, rel: string): string | undefined {
  try {
    return normalizeRelative(baseDir ? `${baseDir}/${rel}` : rel);
  } catch {
    return undefined;
  }
}

async function dirExists(src: FileSource, dir: string): Promise<boolean> {
  if (dir === '') return true;
  return (await src.list(dir)).length > 0;
}

function extendsList(data: Record<string, unknown>): string[] {
  const e = data.extends;
  if (typeof e === 'string') return [e];
  if (Array.isArray(e)) return e.filter((x): x is string => typeof x === 'string');
  return [];
}

function resolveExtends(from: string, spec: string): string | undefined {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return undefined; // package specifier: not resolvable without installs
  const p = joinRel(posixDir(from), spec);
  if (!p) return undefined;
  return p.endsWith('.json') ? p : `${p}.json`;
}

export const G001: Rule = {
  id: 'NGL-G001',
  category: 'configuration',
  title: 'tsconfig extends a missing file',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'TypeScript fails when an extended configuration cannot be found.',
    fix: 'Correct the "extends" path or restore the referenced tsconfig file.',
    falsePositives:
      'Package-based extends (e.g. "@tsconfig/strictest") are not checked because they depend on installed packages.',
    sources: ['https://www.typescriptlang.org/tsconfig#extends'],
  },
  applies: (ctx) => (ctx.model.tsconfigs.size ? true : 'no tsconfig files'),
  evaluate: async (ctx) => {
    const out: FindingDraft[] = [];
    for (const [file, t] of [...ctx.model.tsconfigs].sort(([a], [b]) => a.localeCompare(b))) {
      if (!t.data) continue;
      for (const spec of extendsList(t.data)) {
        const target = resolveExtends(file, spec);
        if (!target || ctx.model.tsconfigs.has(target) || (await ctx.model.source.exists(target))) continue;
        out.push({
          identity: [file, spec],
          confidence: 'high',
          title: `${file} extends missing ${spec}`,
          message: `"extends": "${spec}" resolves to ${target}, which does not exist.`,
          actual: target,
          path: file,
          evidence: [{ kind: 'config', path: file, pointer: '/extends', excerpt: `"extends": "${spec}"` }],
        });
      }
    }
    return out;
  },
};

export const G002: Rule = {
  id: 'NGL-G002',
  category: 'configuration',
  title: 'tsconfig extends cycle',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'Circular "extends" chains make TypeScript report errors and tools loop.',
    fix: 'Break the cycle so the base configuration does not extend its descendants.',
    falsePositives: 'None known.',
    sources: ['https://www.typescriptlang.org/tsconfig#extends'],
  },
  applies: (ctx) => (ctx.model.tsconfigs.size ? true : 'no tsconfig files'),
  evaluate: (ctx) => {
    const edges = new Map<string, string[]>();
    for (const [file, t] of ctx.model.tsconfigs) {
      if (!t.data) continue;
      edges.set(
        file,
        extendsList(t.data)
          .map((s) => resolveExtends(file, s))
          .filter((x): x is string => !!x),
      );
    }
    const cycles = new Set<string>();
    const visit = (node: string, stack: string[]) => {
      const i = stack.indexOf(node);
      if (i !== -1) {
        const cyc = stack.slice(i);
        const min = [...cyc].sort()[0]!;
        const start = cyc.indexOf(min);
        cycles.add([...cyc.slice(start), ...cyc.slice(0, start)].join(' -> '));
        return;
      }
      if (stack.length > 32) return;
      for (const n of edges.get(node) ?? []) visit(n, [...stack, node]);
    };
    for (const f of [...edges.keys()].sort()) visit(f, []);
    return [...cycles].sort().map((c) => ({
      identity: [c],
      confidence: 'high' as const,
      title: 'Circular tsconfig "extends" chain',
      message: `${c} -> ${c.split(' -> ')[0]}`,
      path: c.split(' -> ')[0],
      evidence: c.split(' -> ').map((f) => ({ kind: 'config' as const, path: f, pointer: '/extends' })),
    }));
  },
};

export const G003: Rule = {
  id: 'NGL-G003',
  category: 'configuration',
  title: 'tsconfig project reference is missing',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'Project references to missing paths break `tsc --build` and editor project loading.',
    fix: 'Remove the stale reference or restore the referenced project.',
    falsePositives: 'None known.',
    sources: ['https://www.typescriptlang.org/docs/handbook/project-references.html'],
  },
  applies: (ctx) =>
    [...ctx.model.tsconfigs.values()].some((t) => Array.isArray(t.data?.references))
      ? true
      : 'no project references',
  evaluate: async (ctx) => {
    const out: FindingDraft[] = [];
    for (const [file, t] of [...ctx.model.tsconfigs].sort(([a], [b]) => a.localeCompare(b))) {
      const refs = Array.isArray(t.data?.references) ? (t.data!.references as unknown[]) : [];
      for (const [i, r] of refs.entries()) {
        const p = isRecord(r) ? asString(r.path) : undefined;
        if (!p) continue;
        const target = joinRel(posixDir(file), p);
        if (!target) continue;
        const asFile = target.endsWith('.json') ? target : `${target}/tsconfig.json`;
        if (await ctx.model.source.exists(asFile)) continue;
        out.push({
          identity: [file, p],
          confidence: 'high',
          title: `${file} references missing project ${p}`,
          message: `Reference ${p} resolves to ${asFile}, which does not exist.`,
          path: file,
          evidence: [
            { kind: 'config', path: file, pointer: `/references/${i}/path`, excerpt: `{ "path": "${p}" }` },
          ],
        });
      }
    }
    return out;
  },
};

export const G004: Rule = {
  id: 'NGL-G004',
  category: 'configuration',
  title: 'Project root or sourceRoot does not exist',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Projects pointing at missing directories fail to build and confuse affected-project analysis.',
    fix: 'Fix the root/sourceRoot path in angular.json or project.json, or remove the stale project.',
    falsePositives: 'Generated directories that are created during the build.',
    sources: ['https://angular.dev/reference/configs/workspace-config'],
  },
  applies: (ctx) =>
    ctx.model.snapshot.projects.some((p) => p.origin !== 'package.json') ? true : 'no configured projects',
  evaluate: async (ctx) => {
    const out: FindingDraft[] = [];
    for (const p of ctx.model.snapshot.projects) {
      if (p.origin === 'package.json' || !inScope(ctx, p.name)) continue;
      const cfg = p.origin === 'angular.json' ? 'angular.json' : `${p.root ? `${p.root}/` : ''}project.json`;
      for (const [field, value] of [
        ['root', p.root],
        ['sourceRoot', p.sourceRoot],
      ] as const) {
        if (value === undefined || value === '') continue;
        const rel = joinRel('', value);
        if (!rel) {
          out.push({
            identity: [p.name, field, 'escape'],
            confidence: 'high',
            title: `Project ${p.name} ${field} points outside the workspace`,
            message: `${field}: "${value}" escapes the workspace root.`,
            project: p.name,
            path: cfg,
            evidence: [
              {
                kind: 'config',
                path: cfg,
                pointer: `/projects/${p.name}/${field}`,
                excerpt: `"${field}": "${value}"`,
              },
            ],
          });
          continue;
        }
        if (await dirExists(ctx.model.source, rel)) continue;
        out.push({
          identity: [p.name, field, rel],
          confidence: 'high',
          title: `Project ${p.name} ${field} "${value}" does not exist`,
          message: `The ${field} directory of project ${p.name} is missing or empty.`,
          project: p.name,
          path: cfg,
          evidence: [
            {
              kind: 'config',
              path: cfg,
              pointer: p.origin === 'angular.json' ? `/projects/${p.name}/${field}` : `/${field}`,
              excerpt: `"${field}": "${value}"`,
            },
          ],
        });
      }
    }
    return out;
  },
};

export const G005: Rule = {
  id: 'NGL-G005',
  category: 'configuration',
  title: 'Legacy Angular builder in use',
  defaultSeverity: 'low',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Angular v17+ provides the esbuild-based application builder; legacy webpack builders and @nguniversal builders are migration-sensitive.',
    fix: 'Follow the official build-system migration guide (ng update offers an automated migration).',
    falsePositives:
      'Advisory: legacy builders may still work. Suppress with a reason if you intentionally keep webpack.',
    sources: ['https://angular.dev/tools/cli/build-system-migration'],
  },
  applies: (ctx) =>
    ctx.model.snapshot.projects.some((p) => p.targets.some((t) => t.executor))
      ? true
      : 'no builders configured',
  evaluate: (ctx) => {
    const ng = versionOf(ctx, '@angular/core');
    const major = ng ? semver.major(ng.version) : undefined;
    const out: FindingDraft[] = [];
    for (const p of ctx.model.snapshot.projects) {
      if (!inScope(ctx, p.name)) continue;
      for (const t of p.targets) {
        const row = ctx.data.legacyBuilders.builders.find((b) => b.builder === t.executor);
        if (!row) continue;
        if (major !== undefined && major < row.since) continue;
        const cfg =
          p.origin === 'angular.json' ? 'angular.json' : `${p.root ? `${p.root}/` : ''}project.json`;
        out.push({
          identity: [p.name, t.name, t.executor],
          severity: row.severity,
          confidence: 'medium',
          status: 'warn',
          title: `Project ${p.name} target "${t.name}" uses ${row.kind} builder ${t.executor}`,
          message: `Recommended replacement: ${row.replacement}.${row.note ? ` ${row.note}` : ''}`,
          actual: t.executor,
          expected: row.replacement,
          project: p.name,
          path: cfg,
          evidence: [
            {
              kind: 'config',
              path: cfg,
              pointer:
                p.origin === 'angular.json'
                  ? `/projects/${p.name}/architect/${t.name}/builder`
                  : `/targets/${t.name}/executor`,
              excerpt: t.executor,
            },
            ruleDataEvidence('legacy-builders', ctx.data, `${row.builder}: ${row.kind}`),
          ],
          dataSources: ['legacy-builders'],
          limitations: major === undefined ? ['Angular version unknown; applicability assumed.'] : [],
        });
      }
    }
    return out;
  },
};

export const G006: Rule = {
  id: 'NGL-G006',
  category: 'configuration',
  title: 'Nx plugin configured but not declared',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Plugins listed in nx.json "plugins" must be installed; otherwise every Nx command fails to compute the project graph.',
    fix: 'Add the plugin package to devDependencies at the same version as nx, or remove it from nx.json.',
    falsePositives: 'Local plugins referenced by relative path are not checked.',
    sources: ['https://nx.dev/docs/reference/nx-json'],
  },
  applies: (ctx) =>
    ctx.model.nxJson && Array.isArray(ctx.model.nxJson.data.plugins) ? true : 'no nx.json plugins',
  evaluate: (ctx) => {
    const plugins = (ctx.model.nxJson!.data.plugins as unknown[])
      .map((p, i) => ({ i, name: typeof p === 'string' ? p : isRecord(p) ? asString(p.plugin) : undefined }))
      .filter(
        (p): p is { i: number; name: string } =>
          !!p.name && !p.name.startsWith('.') && !p.name.startsWith('/'),
      );
    const declared = new Set(
      ctx.model.manifests.flatMap((m) => [...Object.keys(m.dependencies), ...Object.keys(m.devDependencies)]),
    );
    const pkgOf = (n: string) => (n.startsWith('@') ? n.split('/').slice(0, 2).join('/') : n.split('/')[0]!);
    return plugins
      .filter((p) => !declared.has(pkgOf(p.name)))
      .map((p) => ({
        identity: [p.name],
        confidence: 'high' as const,
        title: `nx.json plugin ${p.name} is not declared in package.json`,
        message: `${pkgOf(p.name)} is configured as an Nx plugin but no manifest declares it.`,
        package: pkgOf(p.name),
        path: 'nx.json',
        evidence: [{ kind: 'config' as const, path: 'nx.json', pointer: `/plugins/${p.i}`, excerpt: p.name }],
      }));
  },
};

function nodeSpecToRange(v: string): string | undefined {
  const s = v.trim().replace(/^v/, '');
  if (/^(lts\/|node$|latest|current|file:)/.test(s)) return undefined;
  if (semver.valid(s)) return s;
  if (/^\d+(\.\d+)?(\.x)?$/.test(s)) return s.endsWith('.x') ? s : `${s}.x`;
  return semver.validRange(s) ? s : undefined;
}

export const G007: Rule = {
  id: 'NGL-G007',
  category: 'configuration',
  title: 'CI Node.js version drifts from supported or declared versions',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'CI that runs a Node.js line Angular does not support, or a different line than developers declare, yields failures that do not reproduce locally.',
    fix: 'Use node-version-file in setup-node, or align the CI node-version with your declaration and the Angular-supported range.',
    falsePositives: 'Matrix jobs that intentionally test additional Node.js versions; suppress with reason.',
    sources: ['https://github.com/actions/setup-node', 'https://angular.dev/reference/versions'],
  },
  applies: (ctx) => (ctx.model.ciNode.length ? true : 'no CI Node.js versions found'),
  evaluate: (ctx) => {
    const ng = versionOf(ctx, '@angular/core');
    const row = ng ? angularRow(ctx.data, ng.version) : undefined;
    const decl =
      ctx.model.nodeDecls.find((d) => d.source === '.nvmrc' || d.source === '.node-version') ??
      ctx.model.nodeDecls[0];
    const declRange = decl
      ? decl.source.includes('engines')
        ? decl.value
        : nodeSpecToRange(decl.value)
      : undefined;
    const out: FindingDraft[] = [];
    for (const c of ctx.model.ciNode) {
      const r = nodeSpecToRange(c.value);
      if (!r) continue;
      if (row && !rangesIntersect(r, row.node)) {
        out.push({
          identity: [c.path, c.pointer, c.value, 'angular'],
          confidence: 'high',
          title: `CI uses Node.js ${c.value}, unsupported by Angular ${ng!.version}`,
          message: `${c.path} sets node-version ${c.value}; Angular ${ng!.version} supports ${row.node}.`,
          actual: c.value,
          expected: row.node,
          path: c.path,
          evidence: [
            { kind: 'ci', path: c.path, pointer: c.pointer, excerpt: `node-version: ${c.value}` },
            ruleDataEvidence('angular-versions', ctx.data, `node ${row.node}`),
          ],
          dataSources: ['angular-versions'],
        });
      } else if (declRange && !rangesIntersect(r, declRange)) {
        out.push({
          identity: [c.path, c.pointer, c.value, 'declared'],
          severity: 'low',
          confidence: 'high',
          status: 'warn',
          title: `CI Node.js ${c.value} differs from ${decl!.source} (${decl!.value})`,
          message: `${c.path} runs a Node.js version outside the declared ${decl!.value}.`,
          actual: c.value,
          expected: decl!.value,
          path: c.path,
          evidence: [
            { kind: 'ci', path: c.path, pointer: c.pointer, excerpt: `node-version: ${c.value}` },
            { kind: 'engine-file', path: decl!.source.split('#')[0]!, excerpt: decl!.value },
          ],
        });
      }
    }
    return out;
  },
};

export const G008: Rule = {
  id: 'NGL-G008',
  category: 'configuration',
  title: 'Node.js declarations disagree',
  defaultSeverity: 'low',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'engines.node, .nvmrc, .node-version, volta and .tool-versions should describe the same Node.js line.',
    fix: 'Pick one source of truth (for example .nvmrc) and align the others with it.',
    falsePositives:
      'engines ranges intentionally wider than the pinned development version are accepted when they contain it.',
    sources: ['https://docs.npmjs.com/cli/configuring-npm/package-json#engines'],
  },
  applies: (ctx) => (ctx.model.nodeDecls.length > 1 ? true : 'fewer than two Node.js declarations'),
  evaluate: (ctx) => {
    const decls = ctx.model.nodeDecls
      .map((d) => ({
        ...d,
        range: d.source.includes('engines')
          ? (semver.validRange(d.value) ?? undefined)
          : nodeSpecToRange(d.value),
      }))
      .filter((d): d is typeof d & { range: string } => !!d.range);
    const out: FindingDraft[] = [];
    for (let i = 0; i < decls.length; i++) {
      for (let j = i + 1; j < decls.length; j++) {
        const a = decls[i]!;
        const b = decls[j]!;
        const pin = a.source.includes('engines') ? b : a;
        const other = pin === a ? b : a;
        const ok = other.source.includes('engines')
          ? rangeSubset(pin.range, other.range) || rangesIntersect(pin.range, other.range)
          : rangesIntersect(a.range, b.range);
        if (ok) continue;
        out.push({
          identity: [a.source, b.source],
          confidence: 'high',
          status: 'warn',
          title: `Node.js ${a.source} (${a.value}) and ${b.source} (${b.value}) disagree`,
          message: 'Developers and tools may run different Node.js versions.',
          actual: `${a.value} vs ${b.value}`,
          path: a.source.split('#')[0],
          evidence: [
            { kind: 'engine-file', path: a.source.split('#')[0]!, excerpt: a.value },
            { kind: 'engine-file', path: b.source.split('#')[0]!, excerpt: b.value },
          ],
        });
      }
    }
    return out;
  },
};

export const G009: Rule = {
  id: 'NGL-G009',
  category: 'configuration',
  title: 'Target option references a missing file',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'Build/test targets whose tsConfig or entry file is missing fail immediately.',
    fix: 'Correct the path in the target options or restore the file.',
    falsePositives:
      'Paths produced by code generation before the build; options using unresolved interpolation tokens are skipped.',
    sources: ['https://angular.dev/reference/configs/workspace-config'],
  },
  applies: (ctx) =>
    ctx.model.angularJson || ctx.model.projectJsons.length ? true : 'no angular.json or project.json',
  evaluate: async (ctx) => {
    const out: FindingDraft[] = [];
    const check = async (
      project: string,
      cfg: string,
      pointerBase: string,
      root: string,
      targets: unknown,
    ) => {
      if (!isRecord(targets) || !inScope(ctx, project)) return;
      for (const [tname, t] of Object.entries(targets)) {
        if (!isRecord(t) || !isRecord(t.options)) continue;
        for (const key of ['tsConfig', 'main', 'browser']) {
          const raw = asString(t.options[key]);
          if (!raw) continue;
          const v = raw.replace(/\{projectRoot\}/g, root || '.').replace(/\{workspaceRoot\}\/?/g, '');
          if (/[{}$]/.test(v)) continue;
          const rel = joinRel('', v);
          if (!rel || (await ctx.model.source.exists(rel))) continue;
          out.push({
            identity: [project, tname, key, rel],
            confidence: 'high',
            title: `Project ${project} target "${tname}" option ${key} points to missing ${rel}`,
            message: `${cfg} references ${raw}, which does not exist.`,
            project,
            path: cfg,
            evidence: [
              {
                kind: 'config',
                path: cfg,
                pointer: `${pointerBase}/${tname}/options/${key}`,
                excerpt: `"${key}": "${raw}"`,
              },
            ],
          });
        }
      }
    };
    const projects =
      ctx.model.angularJson && isRecord(ctx.model.angularJson.data.projects)
        ? ctx.model.angularJson.data.projects
        : {};
    for (const [name, p] of Object.entries(projects)) {
      if (isRecord(p))
        await check(
          name,
          'angular.json',
          `/projects/${name}/architect`,
          asString(p.root) ?? '',
          p.architect ?? p.targets,
        );
    }
    for (const doc of ctx.model.projectJsons) {
      const root = doc.path === 'project.json' ? '' : doc.path.slice(0, -'/project.json'.length);
      await check(asString(doc.data.name) ?? root, doc.path, '/targets', root, doc.data.targets);
    }
    return out;
  },
};

export const configurationRules: Rule[] = [G001, G002, G003, G004, G005, G006, G007, G008, G009];

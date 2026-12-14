import type { WorkspaceModel } from '@nglaunch/adapters';
import {
  type Edition,
  isValidVersion,
  minVersion,
  type ObservationAssessment,
  rangeOf,
  satisfies,
  type VersionFact,
} from '@nglaunch/core';
import {
  type AngularVersionRow,
  type NxMatrixRow,
  type RegistryMinorRow,
  type RuleData,
  ruleData,
} from '@nglaunch/rule-data';
import semver from 'semver';

export interface AnalysisContext {
  model: WorkspaceModel;
  observations?: ObservationAssessment;
  observationKeys?: Map<string, string>;
  observationRows?: Map<string, number>;
  data: RuleData;
  edition: Edition;
  now: Date;
  /** Restrict project-scoped rules to these projects (undefined = all). */
  projects?: string[];
  /** Maximum dependency paths per finding (Community 1, Pro 5). */
  maxPaths: number;
}

export function createContext(
  model: WorkspaceModel,
  edition: Edition,
  opts: { now?: Date; projects?: string[] } = {},
): AnalysisContext {
  const ctx: AnalysisContext = {
    model,
    data: ruleData,
    edition,
    now: opts.now ?? new Date(),
    maxPaths: edition === 'pro' ? 5 : 1,
  };
  if (opts.projects?.length) ctx.projects = opts.projects;
  return ctx;
}

export interface ResolvedVersion {
  version: string;
  kind: VersionFact['kind'];
  source: string;
  /** Raw declared spec when kind is 'inferred'. */
  declared?: string;
  /** Manifest field of the declaration when kind is 'inferred'. */
  field?: string;
}

/**
 * Best available version of a package for the workspace root, in order: installed (if requested),
 * resolved from the primary lockfile (root importer, then unique graph version), then the minimum
 * version admitted by the declared range (kind 'inferred', never presented as installed).
 */
export function versionOf(ctx: AnalysisContext, name: string): ResolvedVersion | undefined {
  const m = ctx.model;
  const inst = m.installed.get(name);
  if (inst) return { version: inst.version, kind: 'installed', source: inst.path };
  const g = m.graph;
  if (g) {
    const rootImp = g.graph.importers.find((i) => i.path === '.');
    const r = rootImp?.dependencies[name]?.resolved;
    if (r && isValidVersion(r)) return { version: r, kind: 'resolved', source: g.graph.source };
    for (const imp of g.graph.importers) {
      const v = imp.dependencies[name]?.resolved;
      if (v && isValidVersion(v)) return { version: v, kind: 'resolved', source: g.graph.source };
    }
    const all = g.versionsOf(name);
    if (all.length === 1 && isValidVersion(all[0]))
      return { version: all[0], kind: 'resolved', source: g.graph.source };
  }
  for (const man of m.manifests) {
    const field = (['dependencies', 'devDependencies', 'optionalDependencies'] as const).find(
      (f) => man[f][name],
    );
    if (!field) continue;
    const spec = man[field][name]!;
    const range = rangeOf(spec);
    const min = range ? minVersion(range) : undefined;
    if (min && range !== '*')
      return { version: min, kind: 'inferred', source: man.path, declared: spec, field };
  }
  return undefined;
}

export function declaredSpecs(
  ctx: AnalysisContext,
  name: string,
): { spec: string; source: string; field: string }[] {
  const out: { spec: string; source: string; field: string }[] = [];
  for (const m of ctx.model.manifests) {
    for (const field of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
    ] as const) {
      const s = m[field][name];
      if (s) out.push({ spec: s, source: m.path, field });
    }
  }
  return out;
}

export function hasPackage(ctx: AnalysisContext, name: string): boolean {
  return declaredSpecs(ctx, name).length > 0 || (ctx.model.graph?.versionsOf(name).length ?? 0) > 0;
}

export function angularRow(data: RuleData, version: string): AngularVersionRow | undefined {
  return data.angularVersions.rows.find((r) => satisfies(version, r.angular));
}

export function registryRow(data: RuleData, version: string): RegistryMinorRow | undefined {
  const v = semver.parse(version);
  if (!v) return undefined;
  return data.registry.minors.find((r) => r.minor === `${v.major}.${v.minor}`);
}

export function nxRowFor(data: RuleData, angularVersion: string): NxMatrixRow | undefined {
  return data.nxMatrix.rows.find((r) => satisfies(angularVersion, r.angular));
}

export function confidenceFor(kind: VersionFact['kind']): 'high' | 'medium' | 'low' {
  return kind === 'installed' || kind === 'resolved' ? 'high' : kind === 'declared' ? 'medium' : 'medium';
}

export function versionLimitations(rv: ResolvedVersion): string[] {
  if (rv.kind === 'inferred') {
    return [
      `No lockfile or installed version was available; ${rv.version} is the lowest version admitted by the declared range "${rv.declared}" and the actual installed version may differ.`,
    ];
  }
  return [];
}

export function evidenceForVersion(rv: ResolvedVersion, name: string) {
  return {
    kind: rv.kind === 'resolved' ? ('lockfile' as const) : ('manifest' as const),
    path: rv.source,
    pointer: rv.kind === 'resolved' ? name : `/${rv.field ?? 'dependencies'}/${name.replace(/\//g, '~1')}`,
    excerpt: rv.kind === 'inferred' ? `"${name}": "${rv.declared}"` : `${name}@${rv.version} (${rv.kind})`,
  };
}

export function ruleDataEvidence(name: string, data: RuleData, detail: string) {
  const src =
    name === 'angular-versions'
      ? data.angularVersions
      : name === 'nx-angular-matrix'
        ? data.nxMatrix
        : name === 'angular-releases'
          ? data.angularReleases
          : name === 'legacy-builders'
            ? data.legacyBuilders
            : data.registry;
  return {
    kind: 'rule-data' as const,
    path: name,
    excerpt: `${detail} (source: ${src.source}, retrieved ${src.retrieved})`,
  };
}

export function inScope(ctx: AnalysisContext, project: string | undefined): boolean {
  return !ctx.projects || !project || ctx.projects.includes(project);
}

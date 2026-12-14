import semver from 'semver';

export type DeclaredSpec =
  | { kind: 'range'; range: string }
  | { kind: 'alias'; aliasOf: string; range: string }
  | { kind: 'workspace'; range: string }
  | { kind: 'tag'; tag: string }
  | { kind: 'url' | 'file' | 'git' | 'catalog' | 'invalid'; raw: string };

/** Classifies a dependency specifier from package.json without guessing an installed version. */
export function classifySpec(raw: string): DeclaredSpec {
  const spec = raw.trim();
  if (spec.startsWith('workspace:'))
    return { kind: 'workspace', range: spec.slice('workspace:'.length) || '*' };
  if (spec.startsWith('catalog:')) return { kind: 'catalog', raw: spec };
  if (spec.startsWith('npm:')) {
    const rest = spec.slice(4);
    const at = rest.lastIndexOf('@');
    if (at > 0) return { kind: 'alias', aliasOf: rest.slice(0, at), range: rest.slice(at + 1) || '*' };
    return { kind: 'alias', aliasOf: rest, range: '*' };
  }
  if (/^(file|link|portal|patch|exec):/.test(spec)) return { kind: 'file', raw: spec };
  if (/^(git\+|git:|github:|gitlab:|bitbucket:)/.test(spec) || /^[\w-]+\/[\w.-]+(#.*)?$/.test(spec)) {
    return { kind: 'git', raw: spec };
  }
  if (/^https?:/.test(spec)) return { kind: 'url', raw: spec };
  if (spec === '' || spec === '*' || spec === 'x') return { kind: 'range', range: '*' };
  if (semver.validRange(spec, { loose: true })) return { kind: 'range', range: spec };
  if (/^[a-z][\w.-]*$/i.test(spec)) return { kind: 'tag', tag: spec };
  return { kind: 'invalid', raw: spec };
}

export function rangeOf(raw: string): string | undefined {
  const s = classifySpec(raw);
  return s.kind === 'range' || s.kind === 'alias' || s.kind === 'workspace' ? s.range : undefined;
}

export function isValidVersion(v: string | undefined): v is string {
  return !!v && semver.valid(v) !== null;
}

/** npm peers exclude prereleases unless a comparator explicitly opts in for that tuple.
 * Keep this separate from the framework compatibility matrix. */
export function satisfiesPeer(version: string, range: string): boolean {
  return semver.valid(version) !== null && semver.satisfies(version, range, { loose: true });
}

export function satisfies(version: string, range: string): boolean {
  if (!semver.valid(version) || !semver.validRange(range, { loose: true })) return false;
  return semver.satisfies(version, range, { includePrerelease: true, loose: true });
}

/** Lowest version a range admits, e.g. "^17.3.0" -> "17.3.0". Undefined for invalid ranges. */
export function minVersion(range: string): string | undefined {
  try {
    return semver.minVersion(range, { loose: true })?.version;
  } catch {
    return undefined;
  }
}

export function majorOf(versionOrRange: string | undefined): number | undefined {
  if (!versionOrRange) return undefined;
  if (semver.valid(versionOrRange)) return semver.major(versionOrRange);
  const min = minVersion(versionOrRange);
  return min ? semver.major(min) : undefined;
}

export function rangesIntersect(a: string, b: string): boolean {
  try {
    return semver.intersects(a, b, { includePrerelease: true, loose: true });
  } catch {
    return false;
  }
}

/** True when every version admitted by `inner` is admitted by `outer`. */
export function rangeSubset(inner: string, outer: string): boolean {
  try {
    return semver.subset(inner, outer, { includePrerelease: true, loose: true });
  } catch {
    return false;
  }
}

export function compareVersions(a: string, b: string): number {
  return semver.compare(a, b, { loose: true });
}

export function coerceVersion(input: string): string | undefined {
  return semver.coerce(input, { includePrerelease: true })?.version;
}

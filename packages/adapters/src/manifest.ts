import { asString, asStringRecord, isRecord, parseJsonSafe } from '@nglaunch/core';

export interface PackageManifest {
  path: string;
  name?: string;
  version?: string;
  private?: boolean;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  peerOptional: string[];
  engines: Record<string, string>;
  packageManager?: string;
  workspaces: string[];
  overrides: Record<string, string>;
  resolutions: Record<string, string>;
  pnpmOverrides: Record<string, string>;
  volta: Record<string, string>;
  nx?: unknown;
  exports?: unknown;
}

export const DEP_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
] as const;

/** Flattens npm `overrides` (which may nest) into "selector -> spec" pairs. */
function flattenOverrides(v: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    const key = prefix ? `${prefix} > ${k}` : k;
    if (typeof val === 'string') out[key] = val;
    else if (isRecord(val)) {
      if (typeof val['.'] === 'string') out[key] = val['.'];
      Object.assign(
        out,
        flattenOverrides(Object.fromEntries(Object.entries(val).filter(([kk]) => kk !== '.')), key),
      );
    }
  }
  return out;
}

export function parseManifest(text: string, path: string): PackageManifest {
  const raw = parseJsonSafe(text, 64, path);
  if (!isRecord(raw)) throw new Error(`${path} is not a JSON object`);
  const ws = raw.workspaces;
  const workspaces = Array.isArray(ws)
    ? ws.filter((x): x is string => typeof x === 'string')
    : isRecord(ws) && Array.isArray(ws.packages)
      ? ws.packages.filter((x): x is string => typeof x === 'string')
      : [];
  const meta = isRecord(raw.peerDependenciesMeta) ? raw.peerDependenciesMeta : {};
  const peerOptional = Object.entries(meta)
    .filter(([, m]) => isRecord(m) && m.optional === true)
    .map(([k]) => k)
    .sort();
  const pnpm = isRecord(raw.pnpm) ? raw.pnpm : {};
  const m: PackageManifest = {
    path,
    dependencies: asStringRecord(raw.dependencies),
    devDependencies: asStringRecord(raw.devDependencies),
    peerDependencies: asStringRecord(raw.peerDependencies),
    optionalDependencies: asStringRecord(raw.optionalDependencies),
    peerOptional,
    engines: asStringRecord(raw.engines),
    workspaces,
    overrides: flattenOverrides(raw.overrides),
    resolutions: asStringRecord(raw.resolutions),
    pnpmOverrides: asStringRecord(pnpm.overrides),
    volta: asStringRecord(raw.volta),
  };
  const name = asString(raw.name);
  if (name) m.name = name;
  const version = asString(raw.version);
  if (version) m.version = version;
  if (raw.private === true) m.private = true;
  const pmField = asString(raw.packageManager);
  if (pmField) m.packageManager = pmField;
  if (raw.exports !== undefined) m.exports = raw.exports;
  if (raw.nx !== undefined) m.nx = raw.nx;
  return m;
}

/** All declared dependency specs of a manifest with their field. */
export function declaredDeps(
  m: PackageManifest,
): { name: string; spec: string; field: (typeof DEP_FIELDS)[number] }[] {
  const out: { name: string; spec: string; field: (typeof DEP_FIELDS)[number] }[] = [];
  for (const field of DEP_FIELDS)
    for (const [name, spec] of Object.entries(m[field])) out.push({ name, spec, field });
  return out;
}

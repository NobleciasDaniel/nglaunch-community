import { asString, asStringRecord, isRecord, NgLaunchError, parseYamlSafe } from '@nglaunch/core';
import { GraphBuilder, importerId, type LockfileParseResult } from './types.js';

interface Key {
  name: string;
  version: string;
}

/** Parses pnpm package keys for lockfile v5 ("/@s/a/1.0.0_peer"), v6 ("/@s/a@1.0.0(peer@1)") and v9 ("@s/a@1.0.0(peer@1)"). */
export function parsePnpmKey(key: string, major: number): Key | undefined {
  let k = key.startsWith('/') ? key.slice(1) : key;
  if (major < 6) {
    const us = k.indexOf('_');
    if (us !== -1) k = k.slice(0, us);
    const slash = k.lastIndexOf('/');
    if (slash <= 0) return undefined;
    return { name: k.slice(0, slash), version: k.slice(slash + 1) };
  }
  const paren = k.indexOf('(');
  if (paren !== -1) k = k.slice(0, paren);
  const at = k.lastIndexOf('@');
  if (at <= 0) return undefined;
  return { name: k.slice(0, at), version: k.slice(at + 1) };
}

/** A dependency reference value: "1.2.3(peer@x)", "link:../lib", "npm-alias@1.0.0", "/a/1.0.0". */
function refToKey(dep: string, ref: string, major: number): Key | { link: string } | undefined {
  if (ref.startsWith('link:') || ref.startsWith('workspace:'))
    return { link: ref.replace(/^(link|workspace):/, '') };
  if (ref.startsWith('file:')) return undefined;
  const base = ref.split('(')[0]!;
  if (major < 6 && base.startsWith('/')) return parsePnpmKey(base, major);
  if (major < 6) return { name: dep, version: base.split('_')[0]! };
  if (base.startsWith('/')) return parsePnpmKey(base, major);
  const at = base.lastIndexOf('@');
  if (at > 0) return { name: base.slice(0, at), version: base.slice(at + 1) };
  return { name: dep, version: base };
}

export function parsePnpmLockfile(text: string, source: string, maxNodes: number): LockfileParseResult {
  const raw = parseYamlSafe(text, 256, source);
  if (!isRecord(raw)) throw new NgLaunchError('E_PARSE', `${source} is not a YAML mapping`);
  const lv = String(raw.lockfileVersion ?? '');
  const major = Number.parseFloat(lv);
  const g = new GraphBuilder(source, `pnpm-lockfile-v${lv || 'unknown'}`, maxNodes);
  if (!Number.isFinite(major) || major < 5 || major >= 10) {
    g.limit(`Unsupported pnpm lockfileVersion "${lv}"; supported: 5.x (partial), 6.x, 9.x.`, 'unknown');
    return { graph: g.build(), peerMetadata: 'unknown' };
  }
  if (major < 6) g.limit('pnpm lockfile v5 support is partial (peer suffix parsing is heuristic).');

  const packages = isRecord(raw.packages) ? raw.packages : {};
  const snapshots = isRecord(raw.snapshots) ? raw.snapshots : undefined;
  const ids = new Map<string, string>();
  const keyId = (k: Key) => `${k.name}@${k.version}`;

  // Nodes from `packages` (metadata incl. peers).
  for (const [key, entry] of Object.entries(packages)) {
    const k = parsePnpmKey(key, major);
    if (!k || !isRecord(entry)) continue;
    const meta = isRecord(entry.peerDependenciesMeta) ? entry.peerDependenciesMeta : {};
    const id = g.addNode({
      name: asString(entry.name) ?? k.name,
      version: asString(entry.version) ?? k.version,
      path: key,
      dev: entry.dev === true ? true : entry.dev === false ? false : undefined,
      optional: entry.optional === true,
      peerDependencies: asStringRecord(entry.peerDependencies),
      peerOptional: Object.entries(meta)
        .filter(([, m]) => isRecord(m) && m.optional === true)
        .map(([n]) => n),
    });
    ids.set(key, id);
  }

  const addDepEdges = (fromId: string, entry: Record<string, unknown>, includeDev: boolean) => {
    const groups: [string, 'prod' | 'dev' | 'optional'][] = [
      ['dependencies', 'prod'],
      ['optionalDependencies', 'optional'],
    ];
    if (includeDev) groups.push(['devDependencies', 'dev']);
    for (const [field, type] of groups) {
      const deps = entry[field];
      if (!isRecord(deps)) continue;
      for (const [dep, val] of Object.entries(deps)) {
        const ref = typeof val === 'string' ? val : isRecord(val) ? asString(val.version) : undefined;
        if (!ref) continue;
        const target = refToKey(dep, ref, major);
        if (!target) continue;
        if ('link' in target) g.addEdge(fromId, importerId(target.link), ref, type);
        else {
          const id = keyId(target);
          if (!g.hasNode(id))
            g.addNode({ name: target.name, version: target.version, path: `(referenced) ${dep}` });
          g.addEdge(fromId, id, ref, type);
        }
      }
    }
  };

  // Edges: v9 keeps them in snapshots; v5/v6 in packages.
  const edgeSource = snapshots ?? packages;
  for (const [key, entry] of Object.entries(edgeSource)) {
    const k = parsePnpmKey(key, major);
    if (!k || !isRecord(entry)) continue;
    const id = keyId(k);
    if (!g.hasNode(id)) g.addNode({ name: k.name, version: k.version, path: key });
    addDepEdges(id, entry, false);
  }

  // Importers (v5.4+/v6/v9: `importers`; single-project v5: top-level deps).
  const importers: Record<string, unknown> = isRecord(raw.importers) ? raw.importers : { '.': raw };
  for (const [path, imp] of Object.entries(importers)) {
    if (!isRecord(imp)) continue;
    const specifiers = asStringRecord(imp.specifiers);
    const dependencies: Record<string, { range: string; resolved?: string }> = {};
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      const deps = imp[field];
      if (!isRecord(deps)) continue;
      for (const [dep, val] of Object.entries(deps)) {
        const ref = typeof val === 'string' ? val : isRecord(val) ? asString(val.version) : undefined;
        const spec = isRecord(val) ? asString(val.specifier) : specifiers[dep];
        if (!ref) continue;
        const target = refToKey(dep, ref, major);
        const entry: { range: string; resolved?: string } = { range: spec ?? '(unrecorded)' };
        if (target && 'link' in target) entry.resolved = 'workspace';
        else if (target) entry.resolved = target.version;
        dependencies[dep] = entry;
      }
    }
    addDepEdges(importerId(path === '.' ? '' : path), imp, true);
    g.importers.push({ path, dependencies });
  }
  return { graph: g.build(), peerMetadata: major >= 6 ? 'pass' : 'partial' };
}

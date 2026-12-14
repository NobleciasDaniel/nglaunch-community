import { asString, asStringRecord, isRecord, NgLaunchError, parseJsonSafe } from '@nglaunch/core';
import { GraphBuilder, importerId, type LockfileParseResult, versionOfId } from './types.js';

/** Name of a package from its lockfile location: "node_modules/a/node_modules/@s/b" -> "@s/b". */
export function nameFromLocation(loc: string): string | undefined {
  const idx = loc.lastIndexOf('node_modules/');
  if (idx === -1) return undefined;
  return loc.slice(idx + 'node_modules/'.length) || undefined;
}

/**
 * Parses npm package-lock.json / npm-shrinkwrap.json lockfileVersion 1, 2 and 3.
 * v2/v3 use the flat "packages" map (with peer metadata); v1 uses the nested "dependencies" tree (no peers).
 */
export function parseNpmLockfile(text: string, source: string, maxNodes: number): LockfileParseResult {
  const raw = parseJsonSafe(text, 512, source);
  if (!isRecord(raw)) throw new NgLaunchError('E_PARSE', `${source} is not a JSON object`);
  const version = typeof raw.lockfileVersion === 'number' ? raw.lockfileVersion : undefined;
  const g = new GraphBuilder(source, `npm-lockfile-v${version ?? 'unknown'}`, maxNodes);
  if (version === undefined || version < 1 || version > 3) {
    g.limit(`Unsupported npm lockfileVersion ${String(raw.lockfileVersion)}; supported: 1, 2, 3.`, 'unknown');
    return { graph: g.build(), peerMetadata: 'unknown' };
  }
  if (version >= 2 && isRecord(raw.packages)) return parseV2(raw.packages, g);
  if (isRecord(raw.dependencies)) return parseV1(raw, g);
  g.limit('Lockfile has neither "packages" nor "dependencies".', 'unknown');
  return { graph: g.build(), peerMetadata: 'unknown' };
}

function parseV2(packages: Record<string, unknown>, g: GraphBuilder): LockfileParseResult {
  // location -> node id; also workspace links.
  const variants: NonNullable<LockfileParseResult['variants']> = new Map();
  const locToId = new Map<string, string>();
  const linkTarget = new Map<string, string>();
  const importerLocs: string[] = [];
  for (const [loc, entry] of Object.entries(packages)) {
    if (!isRecord(entry)) continue;
    if (entry.link === true) {
      const resolved = asString(entry.resolved);
      if (resolved !== undefined) linkTarget.set(loc, resolved);
      continue;
    }
    if (loc === '' || !loc.includes('node_modules/')) {
      importerLocs.push(loc);
      continue;
    }
    const name = asString(entry.name) ?? nameFromLocation(loc);
    const ver = asString(entry.version);
    if (!name || !ver) {
      g.limit(`Entry "${loc}" lacks name/version and was skipped.`);
      continue;
    }
    if (name === 'rollup' || name?.startsWith('@rollup/rollup-')) {
      if (name === 'rollup') {
        for (const [pkg, declared] of Object.entries(asStringRecord(entry.optionalDependencies))) {
          const prev = variants.get(pkg);
          variants.set(pkg, {
            ...prev,
            declared,
            ambiguous: !!prev?.ambiguous || !!prev?.declared || loc !== 'node_modules/rollup',
          });
        }
      } else {
        const only = (value: unknown) =>
          Array.isArray(value) && value.length === 1 ? asString(value[0]) : undefined;
        const prev = variants.get(name);
        const abi =
          only(entry.libc) ??
          (entry.libc === undefined
            ? only(entry.os) === 'linux'
              ? name.split('-').at(-1)
              : 'na'
            : undefined);
        variants.set(name, {
          ...prev,
          version: ver,
          os: only(entry.os),
          cpu: only(entry.cpu),
          libc: abi === 'glibc' ? 'gnu' : abi,
          ambiguous: !!prev?.ambiguous || !!prev?.version || loc !== 'node_modules/' + name,
        });
      }
    }
    const meta = isRecord(entry.peerDependenciesMeta) ? entry.peerDependenciesMeta : {};
    const peerOptional = Object.entries(meta)
      .filter(([, m]) => isRecord(m) && m.optional === true)
      .map(([k]) => k);
    const id = g.addNode({
      name,
      version: ver,
      path: loc,
      dev: entry.dev === true || entry.devOptional === true,
      optional: entry.optional === true,
      peerDependencies: asStringRecord(entry.peerDependencies),
      peerOptional,
    });
    locToId.set(loc, id);
  }

  /** Node resolution algorithm over lockfile locations. */
  const resolveFrom = (fromLoc: string, dep: string): string | undefined => {
    let base = fromLoc;
    for (;;) {
      const candidate = base ? `${base}/node_modules/${dep}` : `node_modules/${dep}`;
      const id = locToId.get(candidate);
      if (id) return id;
      const link = linkTarget.get(candidate);
      if (link !== undefined) return importerId(link);
      if (!base) return undefined;
      const idx = base.lastIndexOf('/node_modules/');
      base = idx === -1 ? '' : base.slice(0, idx);
    }
  };

  const edgesFor = (loc: string, entry: Record<string, unknown>, fromId: string, importer: boolean) => {
    const groups: [string, 'prod' | 'dev' | 'optional' | 'peer'][] = [
      ['dependencies', 'prod'],
      ['optionalDependencies', 'optional'],
      ['peerDependencies', 'peer'],
    ];
    if (importer) groups.push(['devDependencies', 'dev']);
    const resolved: Record<string, { range: string; resolved?: string }> = {};
    for (const [field, type] of groups) {
      for (const [dep, range] of Object.entries(asStringRecord(entry[field]))) {
        const to = resolveFrom(loc, dep);
        if (to) {
          g.addEdge(fromId, to, range, type);
          if (importer)
            resolved[dep] = { range, resolved: to.startsWith('<importer>') ? 'workspace' : versionOfId(to) };
        } else if (importer) resolved[dep] = { range };
      }
    }
    return resolved;
  };

  for (const loc of importerLocs.sort()) {
    const entry = packages[loc];
    if (!isRecord(entry)) continue;
    const dependencies = edgesFor(loc, entry, importerId(loc), true);
    const imp: (typeof g.importers)[number] = { path: loc === '' ? '.' : loc, dependencies };
    const name = asString(entry.name);
    if (name) imp.name = name;
    g.importers.push(imp);
  }
  for (const [loc, id] of locToId) {
    const entry = packages[loc];
    if (isRecord(entry)) edgesFor(loc, entry, id, false);
  }
  return { graph: g.build(), peerMetadata: 'pass', variants };
}

function parseV1(raw: Record<string, unknown>, g: GraphBuilder): LockfileParseResult {
  g.limit('npm lockfile v1 records no peerDependencies; peer analysis is unavailable for this lockfile.');
  const rootId = importerId('');
  const rootDeps: Record<string, { range: string; resolved?: string }> = {};
  type Frame = { deps: Record<string, unknown>; loc: string; parentChain: Record<string, unknown>[] };
  const stack: Frame[] = [{ deps: raw.dependencies as Record<string, unknown>, loc: '', parentChain: [] }];
  const pending: { fromId: string; requires: Record<string, string>; chain: Record<string, unknown>[] }[] =
    [];
  const idOf = new Map<Record<string, unknown>, string>();
  while (stack.length) {
    const f = stack.pop()!;
    for (const [name, entry] of Object.entries(f.deps)) {
      if (!isRecord(entry)) continue;
      const ver = asString(entry.version);
      if (!ver) continue;
      const loc = f.loc ? `${f.loc}/node_modules/${name}` : `node_modules/${name}`;
      const isAlias = ver.startsWith('npm:');
      const realName = isAlias ? ver.slice(4, ver.lastIndexOf('@')) : name;
      const realVer = isAlias ? ver.slice(ver.lastIndexOf('@') + 1) : ver;
      const id = g.addNode({
        name: realName,
        version: realVer,
        path: loc,
        dev: entry.dev === true,
        optional: entry.optional === true,
      });
      idOf.set(entry, id);
      if (f.loc === '') rootDeps[name] = { range: '(unrecorded in v1)', resolved: realVer };
      const chain = [f.deps, ...f.parentChain];
      if (isRecord(entry.requires))
        pending.push({
          fromId: id,
          requires: asStringRecord(entry.requires),
          chain: isRecord(entry.dependencies) ? [entry.dependencies, ...chain] : chain,
        });
      if (isRecord(entry.dependencies)) stack.push({ deps: entry.dependencies, loc, parentChain: chain });
    }
  }
  for (const p of pending) {
    for (const [dep, range] of Object.entries(p.requires)) {
      const holder = p.chain.find((c) => isRecord(c[dep]));
      const target = holder ? idOf.get(holder[dep] as Record<string, unknown>) : undefined;
      if (target) g.addEdge(p.fromId, target, range, 'prod');
    }
  }
  for (const [dep, info] of Object.entries(rootDeps)) {
    const entry = (raw.dependencies as Record<string, unknown>)[dep];
    const target = isRecord(entry) ? idOf.get(entry) : undefined;
    if (target) g.addEdge(rootId, target, info.range, isRecord(entry) && entry.dev === true ? 'dev' : 'prod');
  }
  g.importers.push({ path: '.', dependencies: rootDeps });
  return { graph: g.build(), peerMetadata: 'unknown' };
}

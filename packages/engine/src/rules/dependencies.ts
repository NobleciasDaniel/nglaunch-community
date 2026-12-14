import { formatPath, type GraphIndex, isKeyPackage, nameOfId, versionOfId } from '@nglaunch/adapters';
import { type FindingDraft, type RuleDefinition, satisfiesPeer } from '@nglaunch/core';
import type { AnalysisContext } from '../context.js';

type Rule = RuleDefinition<AnalysisContext>;

export interface PeerProblem {
  kind: 'unmet' | 'missing';
  peer: string;
  range: string;
  requiredBy: string;
  /** Versions of the peer visible to the requirer (unmet) */
  visible: string[];
  confidence: 'high' | 'medium';
}

/** Computes peer dependency problems from lockfile metadata. Returns undefined when peer metadata is unavailable. */
export function peerProblems(ctx: AnalysisContext): PeerProblem[] | undefined {
  const lf = ctx.model.primaryLockfile;
  const idx = ctx.model.graph;
  if (!idx || !lf?.result || lf.result.peerMetadata === 'unknown') return undefined;
  const format = idx.graph.format;
  const peerEdges = new Map<string, Map<string, string[]>>();
  for (const e of idx.graph.edges) {
    const name = e.to.startsWith('<importer>') ? undefined : nameOfId(e.to);
    if (!name) continue;
    const byName = peerEdges.get(e.from) ?? new Map<string, string[]>();
    const list = byName.get(name) ?? [];
    list.push(versionOfId(e.to));
    byName.set(name, list);
    peerEdges.set(e.from, byName);
  }
  const out: PeerProblem[] = [];
  for (const node of idx.graph.nodes) {
    const peers = node.peerDependencies;
    if (!peers) continue;
    for (const [peer, range] of Object.entries(peers)) {
      const optional = node.peerOptional?.includes(peer) ?? false;
      let visible: string[];
      let confidence: 'high' | 'medium' = 'high';
      if (format.startsWith('npm-lockfile') || format.startsWith('pnpm')) {
        visible = [...new Set(peerEdges.get(node.id)?.get(peer) ?? [])];
      } else {
        visible = idx.versionsOf(peer);
        confidence = 'medium';
      }
      if (visible.length === 0) {
        if (optional) continue;
        // pnpm with auto-install-peers may omit; treat absent-everywhere as missing.
        if (idx.versionsOf(peer).length > 0 && format.startsWith('pnpm')) continue;
        out.push({ kind: 'missing', peer, range, requiredBy: node.id, visible: [], confidence });
        continue;
      }
      if (!visible.some((v) => satisfiesPeer(v, range))) {
        out.push({ kind: 'unmet', peer, range, requiredBy: node.id, visible: visible.sort(), confidence });
      }
    }
  }
  return out;
}

function pathEvidence(idx: GraphIndex, id: string, max: number) {
  return idx
    .pathsTo(id, max)
    .map((p) => ({ kind: 'graph' as const, path: idx.graph.source, pointer: id, excerpt: formatPath(p) }));
}

export const D001: Rule = {
  id: 'NGL-D001',
  category: 'dependencies',
  title: 'Unmet peer dependency',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '2',
  docs: {
    rationale:
      'A package declares a peer range that the version resolved for it does not satisfy; this commonly breaks Angular builds after partial upgrades.',
    fix: 'Upgrade or downgrade the peer (or the package requiring it) so the resolved peer version satisfies the declared range. Avoid --force/--legacy-peer-deps.',
    falsePositives:
      'Packages with overly strict peer ranges that work in practice; suppress with a reason and expiry after verifying.',
    sources: ['https://docs.npmjs.com/cli/configuring-npm/package-json#peerdependencies'],
  },
  applies: (ctx) => (peerProblems(ctx) ? true : 'peer metadata unavailable for this lockfile format'),
  evaluate: (ctx) => {
    const idx = ctx.model.graph!;
    const problems = peerProblems(ctx)!.filter((p) => p.kind === 'unmet');
    // Group by causal root: the peer instance that fails the ranges.
    const groups = new Map<string, PeerProblem[]>();
    for (const p of problems) {
      const k = `${p.peer}@${p.visible.join('|')}`;
      groups.set(k, [...(groups.get(k) ?? []), p]);
    }
    const out: FindingDraft[] = [];
    for (const [, ps] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      const first = ps[0]!;
      const requirers = ps.map((p) => p.requiredBy).sort();
      const shown = ctx.edition === 'pro' ? requirers : requirers.slice(0, 10);
      const key = isKeyPackage(first.peer) || requirers.some((r) => isKeyPackage(nameOfId(r)));
      out.push({
        identity: [first.peer, first.visible, requirers],
        severity: key ? 'high' : 'medium',
        confidence: ps.every((p) => p.confidence === 'high') ? 'high' : 'medium',
        title: `${first.peer}@${first.visible.join(', ')} does not satisfy ${ps.length} peer requirement(s)`,
        message: `Required by: ${shown.map((r) => `${r} (needs ${ps.find((p) => p.requiredBy === r)!.range})`).join('; ')}${shown.length < requirers.length ? `; and ${requirers.length - shown.length} more` : ''}.`,
        actual: `${first.peer}@${first.visible.join(', ')}`,
        expected: [...new Set(ps.map((p) => p.range))].join(' AND '),
        package: first.peer,
        evidence: [
          ...first.visible.flatMap((v) => pathEvidence(idx, `${first.peer}@${v}`, ctx.maxPaths)),
          ...shown.slice(0, ctx.maxPaths).flatMap((r) => pathEvidence(idx, r, 1)),
        ],
        limitations:
          first.confidence === 'medium'
            ? [
                'This lockfile format does not record which peer instance each package receives; all instances of the peer were considered.',
              ]
            : [],
      });
    }
    return out;
  },
};

export const D002: Rule = {
  id: 'NGL-D002',
  category: 'dependencies',
  title: 'Missing required peer dependency',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'A non-optional peer dependency is not installed anywhere in the dependency graph.',
    fix: 'Add the missing peer as a dependency of the project at a version satisfying the declared range.',
    falsePositives: 'Peers only needed for unused features; prefer declaring them optional upstream.',
    sources: ['https://docs.npmjs.com/cli/configuring-npm/package-json#peerdependenciesmeta'],
  },
  applies: (ctx) => (peerProblems(ctx) ? true : 'peer metadata unavailable for this lockfile format'),
  evaluate: (ctx) => {
    const idx = ctx.model.graph!;
    const problems = peerProblems(ctx)!.filter((p) => p.kind === 'missing');
    const groups = new Map<string, PeerProblem[]>();
    for (const p of problems) groups.set(p.peer, [...(groups.get(p.peer) ?? []), p]);
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([peer, ps]) => ({
        identity: [peer, ps.map((p) => p.requiredBy).sort()],
        severity: isKeyPackage(peer) ? ('high' as const) : ('medium' as const),
        confidence: ps[0]!.confidence,
        title: `Peer dependency ${peer} is not installed`,
        message: `Required (non-optional) by: ${ps.map((p) => `${p.requiredBy} (${p.range})`).join('; ')}.`,
        actual: 'absent',
        expected: [...new Set(ps.map((p) => p.range))].join(' AND '),
        package: peer,
        evidence: ps.slice(0, ctx.maxPaths + 1).flatMap((p) => pathEvidence(idx, p.requiredBy, 1)),
      }));
  },
};

/** Packages that must exist once per application at runtime/compile time. */
export const SINGLETONS = (n: string): boolean =>
  n.startsWith('@angular/') ||
  n === 'rxjs' ||
  n === 'zone.js' ||
  n === 'nx' ||
  n.startsWith('@nx/') ||
  n === 'typescript';

export const D003: Rule = {
  id: 'NGL-D003',
  category: 'dependencies',
  title: 'Duplicate instances of a singleton package',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Multiple versions of Angular packages, RxJS or zone.js in one install cause duplicated injectors, broken instanceof checks, larger bundles and confusing type errors.',
    fix: 'Find which dependency pulls the extra version (see paths) and align it; use overrides/resolutions only as a documented last resort.',
    falsePositives:
      'Duplicates confined to isolated tooling (for example a CLI that bundles its own TypeScript) may be harmless.',
    sources: ['https://docs.npmjs.com/cli/commands/npm-dedupe'],
  },
  applies: (ctx) => (ctx.model.graph ? true : 'no parsed lockfile'),
  evaluate: (ctx) => {
    const idx = ctx.model.graph!;
    const out: FindingDraft[] = [];
    for (const [name, nodes] of [...idx.byName].sort(([a], [b]) => a.localeCompare(b))) {
      if (!SINGLETONS(name)) continue;
      const versions = [...new Set(nodes.map((n) => n.version))].sort();
      if (versions.length < 2) continue;
      const tooling = name === 'typescript';
      out.push({
        identity: [name, versions],
        severity: tooling ? 'low' : name.startsWith('@angular/') ? 'high' : 'medium',
        confidence: tooling ? 'medium' : 'high',
        title: `${versions.length} versions of ${name} are installed`,
        message: `Versions: ${versions.join(', ')}. ${tooling ? 'Multiple TypeScript versions are often harmless (tools may bundle their own) but can make type-checking inconsistent.' : 'Only one instance should be present in an Angular application.'}`,
        actual: versions.join(', '),
        expected: 'one version',
        package: name,
        evidence: versions.flatMap((v) => pathEvidence(idx, `${name}@${v}`, ctx.maxPaths)),
      });
    }
    return out;
  },
};

export const D004: Rule = {
  id: 'NGL-D004',
  category: 'dependencies',
  title: 'Override forces a framework package version',
  defaultSeverity: 'info',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'npm overrides, pnpm overrides and Yarn resolutions bypass declared ranges; they hide peer conflicts and can silently break framework compatibility.',
    fix: 'Document the reason for each override and remove it once upstream ranges allow the desired version.',
    falsePositives: 'Intentional security pins; keep them and suppress with a reason and expiry.',
    sources: ['https://docs.npmjs.com/cli/configuring-npm/package-json#overrides'],
  },
  applies: (ctx) => {
    const m = ctx.model.rootManifest;
    return m && Object.keys({ ...m.overrides, ...m.resolutions, ...m.pnpmOverrides }).length
      ? true
      : 'no overrides';
  },
  evaluate: (ctx) => {
    const m = ctx.model.rootManifest!;
    const out: FindingDraft[] = [];
    for (const [field, map] of [
      ['overrides', m.overrides],
      ['resolutions', m.resolutions],
      ['pnpm.overrides', m.pnpmOverrides],
    ] as const) {
      for (const [sel, spec] of Object.entries(map)) {
        const target = overrideTarget(sel);
        if (!isKeyPackage(target)) continue;
        out.push({
          identity: [field, sel],
          confidence: 'high',
          status: 'warn',
          title: `${field} forces ${target} to "${spec}"`,
          message: `The root manifest overrides ${sel} -> ${spec}. Peer conflicts involving ${target} may be masked.`,
          actual: spec,
          package: target,
          path: 'package.json',
          evidence: [
            {
              kind: 'manifest',
              path: 'package.json',
              pointer: `/${field.replace('.', '/')}`,
              excerpt: `"${sel}": "${spec}"`,
            },
          ],
        });
      }
    }
    return out;
  },
};

/** Package targeted by an override selector: "a > @s/b@1" -> "@s/b", "**\/rxjs" -> "rxjs". */
export function overrideTarget(sel: string): string {
  const last = sel.split('>').at(-1)!.trim();
  const segs = last.split('/').filter((s) => s && s !== '**');
  let name =
    segs.length >= 2 && segs[segs.length - 2]!.startsWith('@')
      ? `${segs[segs.length - 2]}/${segs[segs.length - 1]}`
      : (segs.at(-1) ?? last);
  const at = name.indexOf('@', name.startsWith('@') ? 1 : 0);
  if (at > 0) name = name.slice(0, at);
  return name;
}

export const dependencyRules: Rule[] = [D001, D002, D003, D004];

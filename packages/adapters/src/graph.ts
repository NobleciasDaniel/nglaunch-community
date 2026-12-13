import type { DependencyGraph, GraphNode } from '@nglaunch/core';

/** Read-only indexes over a DependencyGraph, built once per scan and cached by the caller. */
export class GraphIndex {
  readonly byId = new Map<string, GraphNode>();
  readonly byName = new Map<string, GraphNode[]>();
  readonly out = new Map<string, DependencyGraph['edges']>();
  readonly in = new Map<string, DependencyGraph['edges']>();

  constructor(readonly graph: DependencyGraph) {
    for (const n of graph.nodes) {
      this.byId.set(n.id, n);
      const list = this.byName.get(n.name) ?? [];
      list.push(n);
      this.byName.set(n.name, list);
    }
    for (const e of graph.edges) {
      if (e.type === 'peer') continue;
      (this.out.get(e.from) ?? this.out.set(e.from, []).get(e.from)!).push(e);
      (this.in.get(e.to) ?? this.in.set(e.to, []).get(e.to)!).push(e);
    }
  }

  versionsOf(name: string): string[] {
    return [...new Set((this.byName.get(name) ?? []).map((n) => n.version))].sort();
  }

  /**
   * Up to `max` shortest dependency paths from any importer to `targetId`, as arrays of ids
   * ("<importer>:." first). BFS over reverse edges, bounded by `maxVisited` to stay fast on huge graphs.
   */
  pathsTo(targetId: string, max = 5, maxVisited = 50_000, maxDepth = Number.POSITIVE_INFINITY): string[][] {
    const results: string[][] = [];
    const queue: string[][] = [[targetId]];
    const seenDepth = new Map<string, number>([[targetId, 0]]);
    let visited = 0;
    while (queue.length && results.length < max && visited < maxVisited) {
      const path = queue.shift()!;
      const head = path[0]!;
      visited++;
      if (head.startsWith('<importer>:')) {
        results.push(path);
        continue;
      }
      if (path.length > maxDepth) continue;
      for (const e of this.in.get(head) ?? []) {
        if (path.includes(e.from)) continue;
        const d = path.length;
        const prev = seenDepth.get(e.from);
        if (prev !== undefined && prev < d && !e.from.startsWith('<importer>:')) continue;
        seenDepth.set(e.from, d);
        queue.push([e.from, ...path]);
      }
    }
    return results;
  }

  /** Direct dependencies (importer-level) that lead to `targetId`. */
  directRoots(targetId: string, max = 20): string[] {
    const roots = new Set<string>();
    for (const p of this.pathsTo(targetId, max)) {
      const direct = p[1];
      if (direct) roots.add(direct);
    }
    return [...roots].sort();
  }
}

export function formatPath(path: string[]): string {
  return path
    .map((p) => (p.startsWith('<importer>:') ? `(${p.slice('<importer>:'.length)})` : p))
    .join(' > ');
}

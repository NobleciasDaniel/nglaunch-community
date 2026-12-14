import { type CheckStatus, type DependencyGraph, type GraphNode, SCHEMA_VERSION } from '@nglaunch/core';

export type EdgeType = 'prod' | 'dev' | 'optional' | 'peer';

/** Mutable builder that produces a canonical, sorted DependencyGraph. */
export class GraphBuilder {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edges = new Map<string, { from: string; to: string; range: string; type: EdgeType }>();
  readonly importers: DependencyGraph['importers'] = [];
  readonly limitations: string[] = [];
  status: CheckStatus = 'pass';

  constructor(
    readonly source: string,
    readonly format: string,
    private readonly maxNodes: number,
  ) {}

  addNode(n: Omit<GraphNode, 'id' | 'paths'> & { path: string }): string {
    const id = `${n.name}@${n.version}`;
    const prev = this.nodes.get(id);
    if (prev) {
      if (!prev.paths.includes(n.path)) prev.paths.push(n.path);
      if (prev.dev && n.dev === false) prev.dev = false;
      return id;
    }
    if (this.nodes.size >= this.maxNodes) {
      if (this.status !== 'partial') {
        this.status = 'partial';
        this.limitations.push(
          `Graph truncated at ${this.maxNodes} nodes (raise --max-graph-nodes for trusted inputs).`,
        );
      }
      return id;
    }
    const node: GraphNode = { id, name: n.name, version: n.version, paths: [n.path] };
    if (n.dev !== undefined) node.dev = n.dev;
    if (n.optional) node.optional = true;
    if (n.peerDependencies && Object.keys(n.peerDependencies).length)
      node.peerDependencies = n.peerDependencies;
    if (n.peerOptional?.length) node.peerOptional = [...n.peerOptional].sort();
    this.nodes.set(id, node);
    return id;
  }

  hasNode(id: string): boolean {
    return this.nodes.has(id);
  }

  addEdge(from: string, to: string, range: string, type: EdgeType): void {
    const k = `${from}\u0000${to}\u0000${type}`;
    if (!this.edges.has(k)) this.edges.set(k, { from, to, range, type });
  }

  limit(msg: string, status: CheckStatus = 'partial'): void {
    if (!this.limitations.includes(msg)) this.limitations.push(msg);
    if (status === 'partial' && this.status === 'pass') this.status = 'partial';
    if (status === 'unknown' || status === 'skipped') this.status = status;
  }

  build(): DependencyGraph {
    const nodes = [...this.nodes.values()]
      .map((n) => ({ ...n, paths: [...n.paths].sort() }))
      .sort((a, b) => a.id.localeCompare(b.id));
    const edges = [...this.edges.values()].sort(
      (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.type.localeCompare(b.type),
    );
    const importers = [...this.importers].sort((a, b) => a.path.localeCompare(b.path));
    return {
      schemaVersion: SCHEMA_VERSION,
      source: this.source,
      format: this.format,
      status: this.status,
      importers,
      nodes,
      edges,
      limitations: [...this.limitations],
    };
  }
}

export interface LockfileParseResult {
  /** Explicit platform slots only. Never exposed in the serialized graph. */
  variants?: Map<
    string,
    { version?: string; os?: string; cpu?: string; libc?: string; declared?: string; ambiguous?: boolean }
  >;
  graph: DependencyGraph;
  /** Format-level peer metadata availability. */
  peerMetadata: CheckStatus;
}

/** Root id used for importer edges ("<importer>:path"). */
export const importerId = (path: string): string => `<importer>:${path === '' ? '.' : path}`;

/** "@scope/name@1.2.3" -> "1.2.3" */
export const versionOfId = (id: string): string => id.slice(id.lastIndexOf('@') + 1);
/** "@scope/name@1.2.3" -> "@scope/name" */
export const nameOfId = (id: string): string => id.slice(0, id.lastIndexOf('@'));

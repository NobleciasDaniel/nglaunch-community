/** Hard input limits. Override only through explicit, documented CLI options. */
export interface Limits {
  maxFileBytes: number;
  maxLockfileBytes: number;
  maxJsonDepth: number;
  maxWalkEntries: number;
  maxWalkDepth: number;
  maxGraphNodes: number;
  maxPathsPerFinding: number;
  maxEvidenceExcerpt: number;
  gitTimeoutMs: number;
  maxGitOutputBytes: number;
}

export const DEFAULT_LIMITS: Readonly<Limits> = Object.freeze({
  maxFileBytes: 4 * 1024 * 1024,
  maxLockfileBytes: 64 * 1024 * 1024,
  maxJsonDepth: 256,
  maxWalkEntries: 50_000,
  maxWalkDepth: 12,
  maxGraphNodes: 200_000,
  maxPathsPerFinding: 10,
  maxEvidenceExcerpt: 300,
  gitTimeoutMs: 30_000,
  maxGitOutputBytes: 128 * 1024 * 1024,
});

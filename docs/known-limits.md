# Known limits

NgLaunch prefers saying "unknown" over guessing. Current limits of 1.x

- **Evidence scope.** A result file proves only what its producer declares. Suite checks require independent expectations and a trusted CI context. Missing or duplicate JUnit fragments remain inconclusive. No implicit screen or source coverage.
- **Budget changes.** Pro compares declared thresholds. It does not measure build artifacts. A missing finding under partial coverage cannot certify a fix.
- **npm aliases.** A declared alias is not a verified installation. Slot matching needs a corresponding lockfile path. Other managers can omit these paths.

- **Static metadata only.** NgLaunch does not parse TypeScript source, so import-level problems (deep imports, removed APIs) are out of scope. `impact` uses declared project relationships and file ownership, plus an imported Nx graph if you provide one; it is not equivalent to `nx affected`.
- **No registry access.** Remediation and migration candidates (newer versions of a library that might support the target Angular) cannot be verified offline and are labeled _unverified_.
- **Compatibility data is a snapshot.** Bundled rule data was retrieved on 2026-12-11. Angular/Nx releases after that date are reported as not covered (`NGL-C007`) or unknown until the data is refreshed in a new NgLaunch release.
- **pnpm lockfile v5** is parsed partially (peer suffix heuristics); coverage is reported as partial. pnpm lockfile versions other than 5.x/6.x/9.x are reported as unsupported.
- **Yarn Plug'n'Play:** installed package metadata comes from the lockfile only (`.pnp.cjs` is never read).
- **Peer metadata** depends on lockfile contents. npm v1 and Yarn Classic do not provide full third-party peer coverage.
- **CI detection** covers GitHub Actions `setup-node` and GitLab `image: node:*`. Other CI systems and matrix expressions are not interpreted.
- **Git:** `compare`/`impact` need the base commit locally (shallow clones may fail with a clear message). NgLaunch never fetches.
- **Duplicate singleton detection (`NGL-D003`)** counts all instances in the lockfile, including copies pulled only by build tooling; check the paths before acting.
- **Validation** never builds or tests. It interprets JUnit XML and Jest/Vitest JSON summaries you produce.
- **IDE integration** was exercised by an SDK client in an isolated VS Code extension host. Interactive chat with Copilot, Cursor, Claude Code and Codex remains unverified.

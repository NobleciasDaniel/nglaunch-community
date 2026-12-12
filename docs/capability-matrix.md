# Capability matrix

## Inputs

| Input                                                 | Support                                                       | Notes                                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `package.json` (root + workspaces)                    | full                                                          | npm/Yarn `workspaces` (array and object form, negated globs), `pnpm-workspace.yaml`        |
| npm `package-lock.json` / `npm-shrinkwrap.json`       | v1, v2, v3                                                    | peer metadata from v2/v3 only                                                              |
| pnpm `pnpm-lock.yaml`                                 | v6, v9; v5 partial                                            | v5 peer suffixes are parsed heuristically (coverage reported as partial)                   |
| Yarn classic `yarn.lock`                              | v1                                                            |                                                                                            |
| Yarn Berry `yarn.lock`                                | v4 format (Yarn 2+)                                           | `.pnp.cjs` is detected, never read or evaluated                                            |
| `angular.json`                                        | projects, architect/targets, options files                    |                                                                                            |
| Nx `nx.json`, `project.json`, package.json `nx` field | projects, plugins, implicit deps, dependsOn                   | `nx graph --file` JSON can be imported by `impact --nx-graph` (Pro)                        |
| tsconfig (JSONC)                                      | extends chains, references                                    |                                                                                            |
| Node declarations                                     | `engines`, `.nvmrc`, `.node-version`, `.tool-versions`, Volta |                                                                                            |
| CI                                                    | GitHub Actions `setup-node`, GitLab CI `image: node:*`        |                                                                                            |
| Installed packages                                    | `node_modules/<pkg>/package.json` for key packages            | opt-in with `--installed`                                                                  |
| Audit JSON                                            | npm v1/v2, pnpm, Yarn classic, Yarn Berry                     | produced by you; NgLaunch never runs an audit                                              |
| Git                                                   | any local refs                                                | read-only (`rev-parse`, `diff`, `ls-tree`, `cat-file`); no fetch, checkout, reset or stash |

Not read, ever: `.env*`, `.npmrc`, `.yarnrc(.yml)`, `.pnpmrc`, `.netrc`, private keys, `.pnp.cjs`,
`.ssh`/`.aws`/`.config` directories, source code.

## Compatibility data

Bundled official data with source URL and retrieval date (current revision retrieved 2026-12-11):
Angular version table (Node/TypeScript/RxJS per minor), Angular release/support schedule, Nx↔Angular
version matrix, legacy builders, and npm registry peer/engine facts for framework packages. Rows not in
the official sources are reported as **unknown**, never inferred. `npm run rule-data:check` fails when
sources are older than 120 days.

## Tested analysis scenarios

The metadata suite in `packages/engine/test/matrix.test.ts` checks one pinned minor per major
from Angular 16 through 22 with Angular CLI, integrated Nx and package-based Nx. Each case checks
compatible declarations and then invalid TypeScript and, where applicable, Nx. Separate Angular 17
fixtures cover npm v3, pnpm v9, Yarn Classic v1 and Berry v10 lockfile metadata. These are static
analyses. Other combinations and full framework builds have not been systematically exercised.
Yarn Classic lacks complete peer metadata. PnP runtime resolution is unsupported.

Migration stages and the overall plan use the most severe applicable state in this order
`fail`, `unknown`, `partial`, `warn`, `pass`. Missing Node declarations and missing lockfile data
remain visible even when another check blocks the upgrade.

## Platforms

| Platform                            | Status                                      |
| ----------------------------------- | ------------------------------------------- |
| Linux x64, Node 22.12 / 22.x / 24.x | verified in GitHub Actions                  |
| Windows, Node 22.x / 24.x           | verified in GitHub Actions                  |
| macOS, Node 22.x / 24.x             | local arm64 Node 22.23.5 and GitHub Actions |
| Node < 22.12                        | not supported (`engines` enforced)          |

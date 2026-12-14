# NgLaunch Community

![NgLaunch — Repeatable Angular and Nx checks. Local CLI, no model calls.](docs/assets/nglaunch-traza.png)

**Trace the cause. Repeat the check.**

NgLaunch identifies Angular and Nx version conflicts, broken dependency chains and configuration
errors. Each finding points to the file, JSON field or lockfile entry behind it. Run the same
checks locally, in CI or through an AI coding agent.

- **Local and read-only.** Analysis runs without project scripts or installation. Only explicit output options write files.
- **Offline.** No network access, no telemetry, no account. Works in air-gapped CI.
- **Private by design.** Blocks sensitive paths such as `.env` and `.npmrc` and masks common secrets. Inspect reports before sharing. MCP clients can forward results.
- **Agent-ready.** The same analyses are exposed as an MCP server (stdio) for Codex, Claude Code, Cursor and VS Code.

**Using 1.0.0?** Keep the [supplemental Yarn license notice](NOTICE-1.0.0.md) with your copy.

[Install Community for free](#five-minute-quickstart) · [Compare licenses and check Pro availability](https://nglaunch.dev/pricing.html) · [Read the terms in Spanish](https://nglaunch.dev/legal.html#licencia-pro)

Community remains free under MIT. Pro adds staged upgrade plans, branch comparisons and CI policies. Individual covers one named developer. Team covers up to ten in one organization. Both include released 1.x updates while licensed. Ko-fi contributions do not purchase a license.

## Five-minute quickstart

Install [NgLaunch Community](https://www.npmjs.com/package/@nglaunch/cli) with Node.js 22.12 or later.

```sh
npm install --global @nglaunch/cli
nglaunch --version
nglaunch doctor -w path/to/your/workspace
nglaunch dependencies -w path/to/your/workspace --package rxjs
nglaunch doctor -w path/to/your/workspace --fail-on high
```

### Try the sample from source

Run a diagnostic on the included Nx example with npm 10. This path does not require a global installation.

```sh
git clone https://github.com/NobleciasDaniel/nglaunch-community.git
cd nglaunch-community
npm ci --ignore-scripts
npm run build
node dist/community/bin/nglaunch.mjs doctor -w fixtures/synthetic/nx-monorepo
```

See the [quickstart](docs/quickstart.md) to build a tarball for offline installation.

Example output (real, from [`fixtures/synthetic/nx-monorepo`](fixtures/synthetic/nx-monorepo)):

```text
NgLaunch Community 1.2.0 · doctor
Workspace: nx-integrated, npm-workspaces · package manager npm · 3 project(s)
Versions: Angular 19.2.14 (resolved) · Nx 20.8.2 (resolved)

HIGH NGL-G001 apps/admin/tsconfig.app.json extends missing ../../tsconfig.missing.json
  evidence: apps/admin/tsconfig.app.json#/extends — "extends": "../../tsconfig.missing.json"
  fix: Correct the "extends" path or restore the referenced tsconfig file.
MEDIUM NGL-G007 CI uses Node.js 16, unsupported by Angular 19.2.14
MEDIUM NGL-D003 3 versions of rxjs are installed
...
```

More: [quickstart](docs/quickstart.md) · [inicio rápido (español)](docs/es/inicio-rapido.md) ·
[sample outputs](examples/output/) (Community JSON and Markdown).

See [optional observation checks](docs/guides/observations.md) for requirements, fact reports and limits. The catalogs include eight opt-in Community checks and nine further opt-in Pro checks. An ordinary scan does not run these checks.

## Editions

This repository contains the MIT-licensed Community edition. Pro is developed separately.

| Capability                                                              | Community (`nglaunch`, MIT) | Pro (`nglaunch-pro`, commercial)                                          |
| ----------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------- |
| Workspace inventory, compatibility, dependency and configuration checks | ✓ (41 rules)                | ✓ (59 rules)                                                              |
| Explain why a package is installed                                      | 1 path                      | up to 5 paths                                                             |
| Import npm/pnpm/Yarn audit JSON and correlate with the lockfile         | ✓                           | ✓ + root causes and remediation candidates checked against your framework |
| Staged Angular/Nx migration plan (`migrate`)                            |                             | ✓                                                                         |
| Compare Git refs (`compare`), affected projects (`impact`)              |                             | ✓                                                                         |
| Baselines, policies and CI gate (`baseline`, `validate`, `ci`)          | `--fail-on` thresholds      | ✓                                                                         |
| Output formats                                                          | terminal, Markdown, JSON    | + HTML, SARIF 2.1.0, agent context                                        |
| MCP tools                                                               | 5                           | 12                                                                        |

Details: [docs/editions.md](docs/editions.md) · [capability matrix](docs/capability-matrix.md).

## Use it with AI coding agents (MCP)

```sh
claude mcp add --transport stdio nglaunch -- nglaunch mcp --workspace /path/to/workspace
codex mcp add nglaunch -- nglaunch mcp --workspace /path/to/workspace
```

Client-specific configuration (Codex, Claude Code, Cursor, VS Code, Windows paths with spaces):
[docs/guides/mcp.md](docs/guides/mcp.md).

## Documentation

- [Quickstart](docs/quickstart.md) · [Inicio rápido](docs/es/inicio-rapido.md)
- [CLI reference](docs/reference/cli.md) · [Exit codes](docs/reference/exit-codes.md) · [Rule catalog](docs/reference/rules.md) · [Report schemas](docs/reference/report-schemas.md)
- Guides: [MCP clients](docs/guides/mcp.md) · [CI](docs/guides/ci.md) · [Install, upgrade, uninstall](docs/guides/install.md)
- [Privacy and offline behavior](docs/privacy.md) · [Security policy](SECURITY.md) · [Threat model](docs/security/threat-model.md)
- [Known limits](docs/known-limits.md) · [FAQ and troubleshooting](docs/faq.md)
- [Benchmarks](bench/README.md) · [Competitor comparison](docs/market/competitor-matrix.md)
- [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Versioning](docs/versioning.md)

## Build from source

Requires Node.js >= 22.12 and npm 10.

```sh
npm ci --ignore-scripts
npm run verify        # lint, types, schemas, coverage, build, edition isolation, CLI and MCP tests
npm run verify:release  # + benchmarks, SBOM, checksums -> release/
```

## Support NgLaunch Community

If a diagnosis saved you time, you can [buy Daniel a coffee on Ko-fi](https://ko-fi.com/daniellopez).
Tips help maintain compatibility checks and test new Angular and Nx releases. Community is free
under the MIT license. Contributions are optional and do not include a Pro license.

## License

NgLaunch Community is [MIT](LICENSE). This covers the CLI, MCP server and shared Community packages in this repository. Pro and its reporting module are separate commercial software. Bundled third-party licenses are listed in each
distribution's `THIRD_PARTY_NOTICES.md`.

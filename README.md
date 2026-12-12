# NgLaunch Community

![NgLaunch — Repeatable Angular and Nx checks. Local CLI, no model calls.](docs/assets/nglaunch-traza.png)

**Trace the cause. Repeat the check.**

NgLaunch identifies Angular and Nx version conflicts, broken dependency chains and configuration
errors. Each finding points to the file, JSON field or lockfile entry behind it. Run the same
checks locally, in CI or through an AI coding agent.

- **Local and read-only.** Never executes project code or scripts, never installs, never writes to your repository.
- **Offline.** No network access, no telemetry, no account. Works in air-gapped CI.
- **Private by design.** Never reads `.env`, `.npmrc`, `.yarnrc.yml`, keys or `.pnp.cjs`; redacts credentials, tokens and absolute paths.
- **Agent-ready.** The same analyses are exposed as an MCP server (stdio) for Codex, Claude Code, Cursor and VS Code.

> **Community 1.0.0 release candidate.** Build from source with Node.js 22.12+ and npm 10.
> The npm package `@nglaunch/cli` is pending publication.

## Five-minute quickstart

Try a real diagnostic on the included Nx example without installing a global CLI.

```sh
git clone https://github.com/NobleciasDaniel/nglaunch-community.git
cd nglaunch-community
npm ci --ignore-scripts
npm run build
node dist/community/bin/nglaunch.mjs doctor -w fixtures/synthetic/nx-monorepo
```

To install the CLI from this checkout, run `npm run smoke` to pack and test it, then run

```sh
npm install --global --offline --ignore-scripts ./release/nglaunch-cli-1.0.0.tgz
nglaunch doctor -w path/to/your/workspace
nglaunch dependencies -w path/to/your/workspace --package rxjs
nglaunch doctor -w path/to/your/workspace --fail-on high   # CI gate: exit 1 on high+ findings
```

Example output (real, from [`fixtures/synthetic/nx-monorepo`](fixtures/synthetic/nx-monorepo)):

```text
NgLaunch Community 1.0.0 · doctor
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

## Editions

This repository contains the MIT-licensed Community edition. Pro is developed separately.

| Capability                                                              | Community (`nglaunch`, MIT) | Pro (`nglaunch-pro`, commercial)                                          |
| ----------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------- |
| Workspace inventory, compatibility, dependency and configuration checks | ✓ (32 rules)                | ✓ (41 rules)                                                              |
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

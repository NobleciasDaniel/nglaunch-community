# ADR-0001: Toolchain

- **TypeScript ~6.0** instead of 7.0 (latest): `nx@24` declares `peerOptional typescript ^5.8 || ^6.0`; TS 6.0 also matches Angular 22's supported range.
- **Nx 24 as task runner over npm workspaces**, no Nx plugins/inference, `neverConnectToCloud`. Consumers never need Nx at runtime.
- **Vitest 5** (single test runner, V8 coverage), **Biome 2** (single formatter + linter).
- **esbuild** bundles each published entrypoint (Community, Pro) into self-contained ESM files with third-party code inlined, so packages install without internal or private registries and with zero runtime dependencies.
- **Zod 4** for contracts; JSON Schemas in `schemas/` are generated from the same Zod definitions.
- **MCP TypeScript SDK v2** (`@modelcontextprotocol/server@2.5.0`, stdio). v1 (`@modelcontextprotocol/sdk`) is not imported anywhere.
- Internal packages are source-only (`exports` -> `src/*.ts`) to avoid a separate per-package build graph.

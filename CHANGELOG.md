# Changelog

All notable changes to NgLaunch are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). JSON report contracts are versioned separately by
`schemaVersion` (see `schemas/`).

## [Unreleased]

## [1.2.0] - 2026-12-14

- Community can compare declared scope with an updater response and an installed dependency tree. Separate temporary package installation failures from application manager declarations.
- Pro adds nine optional report checks, including application builder transitions with fresh build results and cache transfer budgets with verified delivery receipts. Studio shows observations and baseline comparisons preserve unverified findings.
- Add optional requirements and observation reports to doctor and workspace or configuration MCP scans. Eight shared checks compare declared scope with local metadata or independently supplied facts. Missing and incompatible results remain inconclusive.

## [1.1.0] - 2026-12-14

- Reject invalid calendar dates and non-string expiry values. Dated exceptions remain valid through the last millisecond of the UTC day.
- Pro adds local Studio, test evidence expectations, pinning of compared revisions, historical dependency impact and budget changes. Pro respects explicit configuration bypass across scans and comparisons.

- Check both paths of static Angular and Nx file replacements and preserve their configuration pointers.
- Apply normal prerelease matching to resolved peer dependencies. Explain npm alias declarations and corroborated lockfile slots.

## [1.0.2] - 2026-12-12

- Check file references in named Angular and Nx build configurations (NGL-G009).
- Flag missing default configurations (NGL-G012), including inherited Nx target defaults.
- Compare an optional Angular `target` in `check_compatibility` and limit dependency paths with `depth` in `analyze_dependencies`.
- Keep existing report schema versions and default calls compatible.

## [1.0.1] - 2026-12-12

- Restore the complete BSD-2-Clause notice for `@yarnpkg/parsers` 3.1.0. Users keeping 1.0.0 can save [the supplemental notice](NOTICE-1.0.0.md) alongside that version.
- Reject sensitive inputs, hard-linked inputs, parent traversal and linked output directories. Use a direct local output path. Output files are private by default where supported.
- Mask additional sensitive values in CLI and MCP responses and neutralize untrusted Markdown formatting. Review any output before sharing it.
- Preserve the v1.0.0 report schemas and existing CLI names. Analysis remains offline.

## [1.0.0] - 2026-12-12

First public release of [NgLaunch Community on npm](https://www.npmjs.com/package/@nglaunch/cli/v/1.0.0).

### Community (`nglaunch`, MIT)

- `doctor`, `compatibility`, `dependencies`, `config`, `audit`, `explain`, `rules` and `mcp` commands.
- Offline, read-only analysis of manifests, npm (v1–v3), pnpm (v6, v9; v5 partial) and Yarn (classic, Berry) lockfiles, `angular.json`, `nx.json`/`project.json`, tsconfig and CI Node versions. Yarn Plug'n'Play is detected without evaluating `.pnp.cjs`.
- 32 Community rules (workspace, compatibility, dependencies, configuration, audit import) backed by bundled official Angular/Nx compatibility data with source and retrieval date.
- Terminal, Markdown and JSON output; exit codes 0/1/2/3/4; `--fail-on`, `--min-confidence`, `--require-complete`.
- MCP server (stdio) with 5 read-only tools, pagination, response bounding, timeouts and cancellation.

### Candidate corrections

- Enforce file exclusions on requested names and resolved destinations.
- Preserve all findings across UTF-8 page limits. Distinguish cancellation from timeouts.

### Security

- Never executes project code or scripts, never reads `.env`, `.npmrc`, `.yarnrc.yml`, keys or `.pnp.cjs`; path containment with realpath checks; prototype-pollution-safe parsing; YAML alias limits; redaction of credentials, tokens and absolute paths; no telemetry and no network access.

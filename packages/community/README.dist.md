# NgLaunch Community (`nglaunch`)

Offline, read-only diagnostics for Angular and Nx workspaces. NgLaunch reads your manifests,
lockfiles and configuration (never your source code, never `.env` or `.npmrc` credentials), never
executes project code, and never touches the network.

```sh
nglaunch doctor -w path/to/workspace          # everything
nglaunch compatibility                        # Angular/Node/TypeScript/RxJS/zone.js/Nx
nglaunch dependencies --package rxjs          # peer conflicts, duplicates, why a package is installed
nglaunch config                               # tsconfig, angular.json/project.json, Nx plugins, CI Node
nglaunch audit -i audit.json                  # correlate an npm/pnpm/yarn audit you produced
nglaunch mcp --workspace path/to/workspace    # MCP server for AI coding agents (stdio)
```

Exit codes: 0 ok · 1 policy violation (`--fail-on`) · 2 usage/config error · 3 required evidence
incomplete (`--require-complete`) · 4 internal error.

[Documentation](https://github.com/NobleciasDaniel/nglaunch-community/tree/main/docs) · Node.js >= 22.12.
License: MIT. Bundled third-party licenses: THIRD_PARTY_NOTICES.md.

Package name: `@nglaunch/cli`. Executable: `nglaunch`.

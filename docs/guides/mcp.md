# MCP guide: Codex, Claude Code, Cursor, VS Code

`nglaunch mcp --workspace <dir>` starts a Model Context Protocol server over stdio for exactly one
workspace root. Tools are read-only, offline and cannot reach outside that root.

| Option                  | Default  | Meaning                                                                                                 |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| `--workspace <dir>`     | required | The only directory the server may read. Use an absolute path.                                           |
| `--max-response-kb <n>` | 256      | UTF-8 budget for the JSON result. Large pages resume by cursor. Oversized single items return an error. |
| `--tool-timeout-ms <n>` | 60000    | Per-tool time limit; tools also honor client cancellation.                                              |

Logs go to stderr; stdout carries only JSON-RPC.

## Tools

| Tool                   | Edition   | What it returns                                                             |
| ---------------------- | --------- | --------------------------------------------------------------------------- |
| `workspace_health`     | Community | Inventory, coverage and all findings (paginated).                           |
| `check_compatibility`  | Community | Angular/Node/TypeScript/RxJS/zone.js/Nx compatibility findings.             |
| `configuration_health` | Community | tsconfig, angular.json/project.json, Nx plugin, Node and CI findings.       |
| `analyze_dependencies` | Community | Peer conflicts, duplicates, overrides; with `package`, why it is installed. |
| `explain_finding`      | Community | Rule rationale, fix and sources; with `fingerprint`, the full evidence.     |

`check_compatibility` accepts an Angular `target` such as `{"target":20}`, `{"target":"20.2.1"}` or `{"target":"angular@20.2"}`.
Current findings stay unchanged. The additional `target` object compares TypeScript, RxJS, Node
declarations and Nx (when present) against each matching range. Unlisted versions have unknown
coverage. A partial match means some versions in the declared range fall outside the requirement.

Use `analyze_dependencies` with `{"package":"tslib","depth":2}` to include dependency paths up to
two hops from an importer. A direct dependency is one hop. The optional integer `depth` (1–50)
requires `package` and limits the paths and counts, leaving all findings and package instances visible.

All tools declare `readOnlyHint: true`, `destructiveHint: false`, `openWorldHint: false`. Strings
taken from the repository are marked as untrusted data in every response.

Configuration formats below were checked against each client's official documentation on
2026-12-11. Clients change quickly; if a format stops working, consult the linked page.

## Claude Code

```sh
claude mcp add --transport stdio nglaunch -- nglaunch mcp --workspace /abs/path/to/workspace
```

Add `--scope project` to write a shareable `.mcp.json`:

```json
{
  "mcpServers": {
    "nglaunch": {
      "command": "nglaunch",
      "args": ["mcp", "--workspace", "/abs/path/to/workspace"]
    }
  }
}
```

Source: <https://code.claude.com/docs/en/mcp>

## Codex (CLI and IDE extension)

```sh
codex mcp add nglaunch -- nglaunch mcp --workspace /abs/path/to/workspace
```

Or in `~/.codex/config.toml` (or a trusted project's `.codex/config.toml`):

```toml
[mcp_servers.nglaunch]
command = "nglaunch"
args = ["mcp", "--workspace", "/abs/path/to/workspace"]
startup_timeout_sec = 10
tool_timeout_sec = 120
```

Source: <https://developers.openai.com/codex/mcp>

## VS Code (GitHub Copilot agent mode)

`.vscode/mcp.json` uses a top-level `servers` key and supports `${workspaceFolder}`:

```json
{
  "servers": {
    "nglaunch": {
      "type": "stdio",
      "command": "nglaunch",
      "args": ["mcp", "--workspace", "${workspaceFolder}"]
    }
  }
}
```

Source: <https://code.visualstudio.com/docs/agents/reference/mcp-configuration>. VS Code's documentation
notes that newer Copilot setups may also read `mcpServers` from `.mcp.json`; the Claude Code example
above has that shape.

## Cursor

Project file `.cursor/mcp.json` (or global `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "nglaunch": {
      "command": "nglaunch",
      "args": ["mcp", "--workspace", "/abs/path/to/workspace"]
    }
  }
}
```

**Verification status:** on 2026-12-11 Cursor's documentation URL redirected to another host and
could not be re-checked; this is the long-standing Cursor format. Confirm in Cursor's MCP settings.

## Windows

- Prefer absolute paths. In JSON, escape backslashes or use forward slashes: `"C:/Users/Ana Lopez/src/shop"` or `"C:\\Users\\Ana Lopez\\src\\shop"`.
- Paths with spaces are safe in `args` arrays; each element is passed as one argument (no shell).
- If the client cannot find `nglaunch`, use the full path to the shim, e.g. `"command": "C:\\Users\\Ana Lopez\\AppData\\Roaming\\npm\\nglaunch.cmd"`, or run Node directly: `"command": "node", "args": ["C:/Users/Ana Lopez/AppData/Roaming/npm/node_modules/@nglaunch/cli/bin/nglaunch.mjs", "mcp", "--workspace", "C:/Users/Ana Lopez/src/shop"]`.

## IDE smoke test

Automated tests launch the installed binaries with a real MCP client, list tools, call each tool,
check errors, cancellation, path/ref injection and stdout purity. An isolated VS Code extension host also ran an SDK client against the installed Community server
using the workspace configuration above. It retrieved NGL-G001 with its `/extends` evidence.
A local test extension in the VS Code 1.148.0 development host also submitted two English
questions through its chat handler using Apple Foundation Models. The model chose
`workspace_health`, then `explain_finding` for `NGL-G001`. The second request passed the
fingerprint from the first response and returned `apps/admin/tsconfig.app.json#/extends`.
The model shortened a filename incorrectly in its first summary. Verify the tool evidence.
Built-in interactive chat and other IDE clients remain unverified. Repeat these steps per client.

1. Configure the server as above for `fixtures/synthetic/nx-monorepo` (absolute path).
2. Ask the agent: "Use NgLaunch to list workspace health findings."
3. Expect a `workspace_health` call and findings including `NGL-G001` and `NGL-G007`.
4. Ask: "Explain finding NGL-G001 with its evidence." Expect `explain_finding` with the tsconfig pointer.
5. Record client name, version, OS and result in `docs/verification/`.

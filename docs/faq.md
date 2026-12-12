# FAQ and troubleshooting

**Does NgLaunch need network access or an account?** No. It never connects anywhere.

**Will it change my repository?** No. It is read-only. Only `--output` files you name are written.

**Why "unknown" instead of an answer?** When official data has no row for your version (for example a
new Angular minor), NgLaunch reports unknown rather than inferring compatibility.

**Exit code 2 with "Path resolves outside the workspace root".** A file inside the workspace is a
symlink/junction pointing outside it. NgLaunch refuses to follow it. Move the target inside the
workspace or exclude it.

**"Refusing to read sensitive file".** You passed a deny-listed path (for example `.env` or `.npmrc`)
as an input. Those files are never read.

**`compare` says the reference was not found.** The commit is not in your local clone. Fetch it
yourself (`git fetch origin main`) or use `fetch-depth: 0` in CI.

**Too many D003 duplicates.** Some copies may come from build tooling only. Use
`nglaunch dependencies --package rxjs` to see who requires each copy, then suppress with a reason
in `nglaunch.config.json` if the duplication is harmless.

**MCP client shows no tools.** Check that `--workspace` is an absolute path that exists, and that the
client can find the `nglaunch` executable (see the Windows notes in guides/mcp.md). Server logs are on stderr.

**Colors in CI logs.** Set `NO_COLOR=1` or pass `--no-color`. `FORCE_COLOR=1` forces colors.

**How fresh is the compatibility data?** Every report prints the rule-data revision and source
retrieval date. See the capability matrix.

# Privacy and offline behavior

**Short version:** NgLaunch runs entirely on your machine, reads only workspace metadata, sends
nothing anywhere and stores nothing except files you explicitly ask it to write.

- **No network.** v1.0 has no online mode. `--online` exits with code 2. There is no update check, telemetry, crash reporting or license check.
- **No code execution.** NgLaunch never runs package scripts, never evaluates `*.js`/`*.ts` configs or `.pnp.cjs`, never runs `npm`, `ng`, `nx` or audits. The only external program it runs is `git` (Pro `compare`/`impact` only), with hardened read-only options: hooks, pagers, external diff, fsmonitor, credential helpers and protocols disabled.
- **Minimal reads.** Only manifests, lockfiles, workspace/Nx/Angular config, tsconfig, Node version files and CI files. Credentials and environment files are on a hard deny list (see capability matrix).
- **No writes.** Nothing in the analyzed repository is modified (verified by tests that hash the workspace before and after). Output is written only to the explicit `--output` path, atomically, never through a symlink and never inside `.git` or `node_modules`.
- **Redaction.** Evidence excerpts redact URL credentials, token-like strings (GitHub, npm, AWS, JWT, generic secrets) and absolute paths. Reports use workspace-relative paths.
- **MCP.** The server is bound to one workspace root chosen at launch; tool arguments cannot widen it. Responses mark repository strings as untrusted. The client you choose can forward tool results to an external model or retain chat history. Check its settings before using private projects.

If you find behavior that contradicts this page, please report it as a security issue (SECURITY.md).

#!/usr/bin/env node
import { communityScanFormats, runCli } from './cli.js';
import { processIo } from './io.js';
import { registerCommunityTools, startStdioServer } from './mcp/server.js';

const io = processIo();
const code = await runCli(process.argv.slice(2), {
  io,
  edition: 'community',
  binName: 'nglaunch',
  extraRules: [],
  extraRuleMeta: [],
  scanFormats: communityScanFormats,
  startMcp: (root, o) =>
    startStdioServer({
      root,
      edition: 'community',
      extraRules: [],
      maxResponseBytes: o.maxResponseBytes ?? 256 * 1024,
      timeoutMs: o.timeoutMs ?? 60_000,
      log: (m) => process.stderr.write(`[nglaunch-mcp] ${m}\n`),
      registrars: [registerCommunityTools],
    }),
});
process.exitCode = code;

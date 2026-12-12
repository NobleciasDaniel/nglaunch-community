import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

export const REPO_ROOT = resolve(import.meta.dirname, '../../..');
/** Cross-platform TypeScript runner: `node --import tsx` (no .cmd shims, works on Windows). */
export const NODE_TS = [process.execPath, '--import', 'tsx'] as const;
export const BINS = {
  community: resolve(REPO_ROOT, 'packages/community/src/bin.ts'),
} as const;

export interface McpSession {
  client: Client;
  stderr: () => string;
  close: () => Promise<void>;
}

/** Spawns an NgLaunch MCP server over stdio and connects a real MCP client to it. */
export async function startMcp(
  edition: keyof typeof BINS,
  workspace: string,
  extraArgs: string[] = [],
  command?: { command: string; args: string[] },
): Promise<McpSession> {
  const transport = new StdioClientTransport({
    command: command?.command ?? NODE_TS[0],
    args: command?.args ?? [
      ...NODE_TS.slice(1),
      BINS[edition],
      'mcp',
      '--workspace',
      workspace,
      ...extraArgs,
    ],
    env: {
      PATH: process.env.PATH ?? '',
      NGLAUNCH_NOW: '2026-12-11T00:00:00Z',
      ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
    },
    cwd: REPO_ROOT,
    stderr: 'pipe',
  });
  let err = '';
  const client = new Client({ name: 'nglaunch-test', version: '0.0.0' });
  const connecting = client.connect(transport);
  transport.stderr?.on('data', (d: Buffer) => {
    err += d.toString();
  });
  await connecting;
  return { client, stderr: () => err, close: () => client.close() };
}

/** Extracts structured content (or parses the first text block) from a tool result. */
export function structured(result: unknown): Record<string, unknown> {
  const r = result as {
    structuredContent?: Record<string, unknown>;
    content?: { type: string; text?: string }[];
  };
  if (r.structuredContent) return r.structuredContent;
  const t = r.content?.find((c) => c.type === 'text')?.text ?? '{}';
  return JSON.parse(t) as Record<string, unknown>;
}

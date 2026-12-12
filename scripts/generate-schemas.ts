/**
 * Generates versioned JSON Schemas (draft 2020-12) for NgLaunch's external contracts from the zod
 * definitions in @nglaunch/core. `--check` fails when committed schemas are out of date.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CONTRACTS, SCHEMA_VERSION } from '@nglaunch/core';
import { z } from 'zod';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'schemas', `v${SCHEMA_VERSION.split('.')[0]}`);
const check = process.argv.includes('--check');

const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
let stale = 0;
mkdirSync(OUT, { recursive: true });
const index: Record<string, string> = {};
for (const [name, schema] of Object.entries(CONTRACTS)) {
  const file = `${kebab(name)}.schema.json`;
  index[name] = file;
  const json = {
    $id: `https://nglaunch.invalid/schemas/v${SCHEMA_VERSION.split('.')[0]}/${file}`,
    title: `NgLaunch ${name}`,
    description: `NgLaunch ${name} contract, schemaVersion ${SCHEMA_VERSION}. Generated from packages/core/src/schemas.ts; do not edit.`,
    ...z.toJSONSchema(schema as z.ZodType, {
      target: 'draft-2020-12',
      io: name === 'Policy' ? 'input' : 'output',
      unrepresentable: 'any',
    }),
  };
  const text = `${JSON.stringify(json, null, 2)}\n`;
  const path = join(OUT, file);
  let current: string | undefined;
  try {
    current = readFileSync(path, 'utf8');
  } catch {
    current = undefined;
  }
  if (current !== text) {
    stale++;
    if (!check) writeFileSync(path, text);
  }
}
const idxText = `${JSON.stringify({ schemaVersion: SCHEMA_VERSION, contracts: index }, null, 2)}\n`;
const idxPath = join(OUT, 'index.json');
let idxCur: string | undefined;
try {
  idxCur = readFileSync(idxPath, 'utf8');
} catch {
  idxCur = undefined;
}
if (idxCur !== idxText) {
  stale++;
  if (!check) writeFileSync(idxPath, idxText);
}
if (check && stale) {
  console.error(`schemas: ${stale} file(s) out of date; run npm run schemas`);
  process.exit(1);
}
console.log(
  `schemas: ${Object.keys(CONTRACTS).length} contracts ${check ? 'up to date' : 'written'} in ${OUT.slice(ROOT.length + 1)}`,
);

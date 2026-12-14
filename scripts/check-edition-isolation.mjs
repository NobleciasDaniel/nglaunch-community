#!/usr/bin/env node
/**
 * Proves the Community distributable contains no Pro code: no Pro source inputs in the bundle graph
 * and no Pro-only identifiers in the output. Also checks Pro is a superset (all Community tools present).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const problems = [];
const meta = JSON.parse(readFileSync(join(ROOT, 'dist/community/meta.json'), 'utf8'));
const inputs = Object.keys(meta.inputs);
for (const i of inputs) {
  if (/packages\/pro\//.test(i) || /packages\/reporting\/src\/pro\//.test(i))
    problems.push(`Pro source bundled into Community: ${i}`);
}
const community = readFileSync(join(ROOT, 'dist/community/bin/nglaunch.mjs'), 'utf8');
if (existsSync(join(ROOT, 'dist/community/studio.html')) || community.includes('studio.html'))
  problems.push('Private viewer leaked into Community');
const hasPro = existsSync(join(ROOT, 'dist/pro/bin/nglaunch-pro.mjs'));
const pro = hasPro ? readFileSync(join(ROOT, 'dist/pro/bin/nglaunch-pro.mjs'), 'utf8') : undefined;
const PRO_ONLY = [
  'NGL-O001',
  'NGL-O005',
  'NGL-O006',
  'NGL-O007',
  'NGL-O016',
  'NGL-O018',
  'NGL-O020',
  'NGL-O027',
  'NGL-O028',
  'NGL-M001',
  'NGL-M002',
  'NGL-M003',
  'NGL-M004',
  'NGL-M005',
  'NGL-M006',
  'NGL-G010',
  'NGL-G011',
  'NGL-A003',
  'migration_blockers',
  'migration_plan',
  'audit_root_cause',
  'compare_branches',
  'affected_projects',
  'validate_changes',
  'get_report_context',
  'buildMigrationPlan',
  'compareRefs',
  'computeImpact',
  'validateAgainstBaseline',
  'enrichAuditReport',
  'renderSarif',
  'renderHtml',
  'buildAgentContext',
  'LICENSE-PRO',
];
for (const s of PRO_ONLY) {
  if (community.includes(s)) problems.push(`Pro identifier "${s}" found in Community bundle`);
  if (pro !== undefined && !pro.includes(s)) problems.push(`Pro identifier "${s}" missing from Pro bundle`);
}
for (const s of [
  'NGL-O004',
  'NGL-O010',
  'NGL-O011',
  'NGL-O012',
  'NGL-O013',
  'NGL-O014',
  'NGL-O023',
  'NGL-O025',
  'workspace_health',
  'check_compatibility',
  'configuration_health',
  'analyze_dependencies',
  'explain_finding',
]) {
  if (!community.includes(s)) problems.push(`Community tool ${s} missing from Community bundle`);
  if (pro !== undefined && !pro.includes(s))
    problems.push(`Community tool ${s} missing from Pro bundle (Pro must be a superset)`);
}
const cpkg = JSON.parse(readFileSync(join(ROOT, 'dist/community/package.json'), 'utf8'));
if (cpkg.license !== 'MIT') problems.push('Community package must be MIT');
if (cpkg.files.includes('LICENSE-PRO.md')) problems.push('Community package lists LICENSE-PRO.md');
const ppkg = hasPro
  ? JSON.parse(readFileSync(join(ROOT, 'dist/pro/package.json'), 'utf8'))
  : { private: true };
if (ppkg.private !== true)
  problems.push('Pro package must be private (never published to a public registry)');
if (problems.length) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
console.log(
  `edition isolation: OK (${inputs.length} community inputs checked, ${PRO_ONLY.length} pro-only identifiers absent)`,
);

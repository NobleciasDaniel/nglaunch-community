import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GraphIndex,
  parseManifest,
  parseNpmLockfile,
  parsePnpmLockfile,
  parseYarnLockfile,
} from '../src/index.js';

const fx = (p: string) => readFileSync(join(import.meta.dirname, '../../../fixtures/integration', p), 'utf8');

function check(g: ReturnType<typeof parseNpmLockfile>['graph']) {
  const idx = new GraphIndex(g);
  expect(idx.versionsOf('@angular/core')).toEqual(['17.3.0']);
  expect(idx.versionsOf('rxjs')).toEqual(['7.8.2']);
  expect(idx.versionsOf('zone.js')).toEqual(['0.14.10']);
  expect(idx.versionsOf('typescript')).toEqual(['5.4.5']);
  const root = g.importers.find((i) => i.path === '.');
  expect(root?.dependencies['@angular/core']?.resolved).toBe('17.3.0');
  const paths = idx.pathsTo('tslib@2.9.1', 10);
  expect(paths.length).toBeGreaterThan(0);
  expect(paths.every((p) => p[0]?.startsWith('<importer>:'))).toBe(true);
  return idx;
}

describe('lockfile parsers on generated fixtures', () => {
  it('npm v3', () => {
    const r = parseNpmLockfile(fx('lock-npm/package-lock.json'), 'package-lock.json', 1000);
    expect(r.graph.format).toBe('npm-lockfile-v3');
    expect(r.peerMetadata).toBe('pass');
    const idx = check(r.graph);
    expect(idx.byId.get('@angular/core@17.3.0')?.peerDependencies?.['zone.js']).toBe('~0.14.0');
  });
  it('pnpm v9', () => {
    const r = parsePnpmLockfile(fx('lock-pnpm/pnpm-lock.yaml'), 'pnpm-lock.yaml', 1000);
    expect(r.graph.format).toBe('pnpm-lockfile-v9.0');
    const idx = check(r.graph);
    expect(idx.byId.get('@angular/common@17.3.0')?.peerDependencies?.['@angular/core']).toBe('17.3.0');
  });
  it('yarn classic', () => {
    const m = parseManifest(fx('lock-yarn1/package.json'), 'package.json');
    const r = parseYarnLockfile(fx('lock-yarn1/yarn.lock'), 'yarn.lock', 1000, [m], new Map());
    expect(r.graph.format).toBe('yarn-classic-v1');
    expect(r.peerMetadata).toBe('unknown');
    check(r.graph);
  });
  it('yarn berry', () => {
    const m = parseManifest(fx('lock-berry/package.json'), 'package.json');
    const r = parseYarnLockfile(fx('lock-berry/yarn.lock'), 'yarn.lock', 1000, [m], new Map());
    expect(r.graph.format).toMatch(/^yarn-berry-v/);
    expect(r.peerMetadata).toBe('pass');
    check(r.graph);
  });
});

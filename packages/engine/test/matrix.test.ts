import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsFileSource } from '@nglaunch/core';
import { afterAll, expect, it } from 'vitest';
import { scan } from '../src/index.js';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'nglaunch-matrix-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
// Independent pins from the reviewed Angular and Nx minor matrices. These are metadata fixtures.
const versions = [
  ['16.2.0', '5.1.6', '16.7.0', '18.19.1'],
  ['17.3.0', '5.4.5', '18.2.0', '20.11.1'],
  ['18.2.0', '5.5.4', '19.6.0', '20.11.1'],
  ['19.2.0', '5.7.3', '20.5.0', '22.12.0'],
  ['20.3.0', '5.9.2', '21.6.1', '22.12.0'],
  ['21.2.0', '5.9.3', '22.6.0', '22.12.0'],
  ['22.2.0', '6.0.2', '24.0.0', '22.22.3'],
] as const;
for (const layout of ['angular-cli', 'nx-integrated', 'nx-package-based']) {
  for (const [angular, ts, nx, node] of versions) {
    it(layout + ' ' + angular + ' detects incompatible TypeScript and Nx versions', async () => {
      const root = mkdtempSync(join(tmp, 'case-'));
      const write = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
      const analyze = async () =>
        (
          await scan({
            source: new FsFileSource(root),
            edition: 'community',
            command: 'doctor',
            redactRoot: root,
          })
        ).result;
      const usesNx = layout !== 'angular-cli';
      const manifest = (typescript: string, version: string) =>
        write('package.json', {
          name: 'matrix',
          private: true,
          engines: { node },
          ...(layout === 'nx-package-based' ? { workspaces: ['apps/*'] } : {}),
          dependencies: { '@angular/core': angular, '@angular/common': angular, rxjs: '7.8.2' },
          devDependencies: { typescript, ...(usesNx ? { nx: version, '@nx/angular': version } : {}) },
        });
      manifest(ts, nx);
      mkdirSync(join(root, 'apps/shop'), { recursive: true });
      const app = { name: 'shop', root: 'apps/shop', projectType: 'application' };
      if (usesNx) write('nx.json', {});
      if (layout === 'nx-integrated') write('apps/shop/project.json', app);
      else if (layout === 'nx-package-based')
        write('apps/shop/package.json', {
          name: 'shop',
          nx: { targets: { build: { executor: '@nx/angular:application' } } },
        });
      else write('angular.json', { version: 1, projects: { shop: app } });
      const initial = await analyze();
      expect(initial.workspace.kind).toContain(layout);
      expect(initial.workspace.projects.map((p) => p.name)).toContain('shop');
      expect(initial.errors).toEqual([]);
      expect(
        initial.findings.filter((f) => ['NGL-C002', 'NGL-C004', 'NGL-C006', 'NGL-C007'].includes(f.ruleId)),
      ).toEqual([]);
      manifest('4.0.2', '14.0.0');
      const broken = await analyze();
      expect(broken.findings.map((f) => f.ruleId)).toContain('NGL-C002');
      if (usesNx) expect(broken.findings.map((f) => f.ruleId)).toContain('NGL-C006');
    });
  }
}
for (const [manager, format] of [
  ['npm', 'npm-lockfile-v3'],
  ['pnpm', 'pnpm-lockfile-v9.0'],
  ['yarn1', 'yarn-classic-v1'],
  ['berry', 'yarn-berry-v10'],
] as const) {
  it('scans Angular 17 from generated ' + manager + ' metadata', async () => {
    const root = realpathSync(join(import.meta.dirname, '../../../fixtures/integration/lock-' + manager));
    const { result } = await scan({
      source: new FsFileSource(root),
      edition: 'community',
      command: 'doctor',
      redactRoot: root,
    });
    expect(result.errors).toEqual([]);
    expect(result.workspace.versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: '@angular/core', value: '17.3.0', kind: 'resolved' }),
      ]),
    );
    expect(result.workspace.packageManager.lockfileFormat).toBe(format);
  });
}

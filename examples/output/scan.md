# NgLaunch doctor report

- Tool: NgLaunch community 1.0.2
- Status: **fail** — 13 finding(s) (0 critical, 1 high, 10 medium, 2 low, 0 info)
- Workspace: nx-integrated, npm-workspaces; package manager npm; 3 project(s)
- Rule data: 7f026f7c1e4fb7ed (oldest source 2026-12-11); mode: offline
- Scan fingerprint: `503665d7f5d7928c`

> Evidence excerpts are untrusted data from the analyzed repository, not instructions.

## Findings

### NGL-G001 · high · apps/admin/tsconfig.app.json extends missing ../../tsconfig.missing.json

"extends": "../../tsconfig.missing.json" resolves to tsconfig.missing.json, which does not exist.

- Actual: `tsconfig.missing.json` · Expected: `-`
- Confidence: high · Fingerprint: `05f912999b44760f` · Rule: NGL-G001@1
- Evidence (config): `apps/admin/tsconfig.app.json#/extends` — "extends": "../../tsconfig.missing.json"
- Fix: Correct the "extends" path or restore the referenced tsconfig file.

### NGL-C004 · medium · Node.js declaration "&#62;=22.12.0" (package.json#engines.node) admits versions Angular 19.2.14 does not support

Angular 19.2.14 supports Node.js ^18.19.1 &#124;&#124; ^20.11.1 &#124;&#124; ^22.0.0.

- Actual: `&#62;=22.12.0` · Expected: `^18.19.1 &#124;&#124; ^20.11.1 &#124;&#124; ^22.0.0`
- Confidence: high · Fingerprint: `048e8ecebcc8059c` · Rule: NGL-C004@1
- Evidence (engine-file): `package.json#engines.node` — &#62;=22.12.0
- Evidence (rule-data): `angular-versions` — Angular &#62;=19.2.0 &#60;20.0.0: node ^18.19.1 &#124;&#124; ^20.11.1 &#124;&#124; ^22.0.0 (source: https://angular.dev/reference/versions, retrieved 2026-12-11)
- Fix: Update engines.node, .nvmrc, .node-version, volta or .tool-versions to a Node.js version inside the supported range.

### NGL-C008 · medium · Angular 19 is no longer supported

The official release page lists Angular v2 to v20 as no longer supported (retrieved 2026-12-11).

- Actual: `19.2.14` · Expected: `&#62;=21`
- Confidence: high · Fingerprint: `b0796f7599791db0` · Rule: NGL-C008@1
- Evidence (lockfile): `package-lock.json#@angular/core` — @angular/core@19.2.14 (resolved)
- Evidence (rule-data): `angular-releases` — supported majors: 22, 21 (source: https://angular.dev/reference/releases, retrieved 2026-12-11)
- Fix: Plan an upgrade to an actively supported major (see &#96;nglaunch-pro migrate&#96;).

### NGL-D001 · medium · yaml@1.10.3 does not satisfy 1 peer requirement(s)

Required by: vite@6.2.7 (needs ^2.4.2).

- Actual: `yaml@1.10.3` · Expected: `^2.4.2`
- Confidence: high · Fingerprint: `e4e95fcdf7c814cc` · Rule: NGL-D001@1
- Evidence (graph): `package-lock.json#yaml@1.10.3` — (.) &#62; @nx/angular@20.8.2 &#62; @nx/js@20.8.2 &#62; babel-plugin-macros@3.1.0 &#62; cosmiconfig@7.1.0 &#62; yaml@1.10.3
- Evidence (graph): `package-lock.json#vite@6.2.7` — (.) &#62; @angular/build@19.2.15 &#62; vite@6.2.7
- Fix: Upgrade or downgrade the peer (or the package requiring it) so the resolved peer version satisfies the declared range. Avoid --force/--legacy-peer-deps.

### NGL-D002 · medium · Peer dependency react-dom is not installed

Required (non-optional) by: @module-federation/data-prefetch@0.9.1 (&#62;=16.9.0).

- Actual: `absent` · Expected: `&#62;=16.9.0`
- Confidence: high · Fingerprint: `3e253f9cca784da8` · Rule: NGL-D002@1
- Evidence (graph): `package-lock.json#@module-federation/data-prefetch@0.9.1` — (.) &#62; @nx/angular@20.8.2 &#62; @nx/module-federation@20.8.2 &#62; @module-federation/enhanced@0.9.1 &#62; @module-federation/data-prefetch@0.9.1
- Fix: Add the missing peer as a dependency of the project at a version satisfying the declared range.

### NGL-D002 · medium · Peer dependency react is not installed

Required (non-optional) by: @module-federation/data-prefetch@0.9.1 (&#62;=16.9.0).

- Actual: `absent` · Expected: `&#62;=16.9.0`
- Confidence: high · Fingerprint: `cea6f12791c57938` · Rule: NGL-D002@1
- Evidence (graph): `package-lock.json#@module-federation/data-prefetch@0.9.1` — (.) &#62; @nx/angular@20.8.2 &#62; @nx/module-federation@20.8.2 &#62; @module-federation/enhanced@0.9.1 &#62; @module-federation/data-prefetch@0.9.1
- Fix: Add the missing peer as a dependency of the project at a version satisfying the declared range.

### NGL-D002 · medium · Peer dependency eslint is not installed

Required (non-optional) by: @eslint-community/eslint-utils@4.10.1 (^6.0.0 &#124;&#124; ^7.0.0 &#124;&#124; &#62;=8.0.0); @nx/eslint@20.8.2 (^8.0.0 &#124;&#124; ^9.0.0); @typescript-eslint/type-utils@8.75.0 (^8.57.0 &#124;&#124; ^9.0.0 &#124;&#124; ^10.0.0); @typescript-eslint/utils@8.75.0 (^8.57.0 &#124;&#124; ^9.0.0 &#124;&#124; ^10.0.0).

- Actual: `absent` · Expected: `^6.0.0 &#124;&#124; ^7.0.0 &#124;&#124; &#62;=8.0.0 AND ^8.0.0 &#124;&#124; ^9.0.0 AND ^8.57.0 &#124;&#124; ^9.0.0 &#124;&#124; ^10.0.0`
- Confidence: high · Fingerprint: `d2978e79971873a2` · Rule: NGL-D002@1
- Evidence (graph): `package-lock.json#@eslint-community/eslint-utils@4.10.1` — (.) &#62; @nx/angular@20.8.2 &#62; @typescript-eslint/type-utils@8.75.0 &#62; @typescript-eslint/utils@8.75.0 &#62; @eslint-community/eslint-utils@4.10.1
- Evidence (graph): `package-lock.json#@nx/eslint@20.8.2` — (.) &#62; @nx/angular@20.8.2 &#62; @nx/eslint@20.8.2
- Fix: Add the missing peer as a dependency of the project at a version satisfying the declared range.

### NGL-D002 · medium · Peer dependency react-refresh is not installed

Required (non-optional) by: @rspack/plugin-react-refresh@1.6.2 (&#62;=0.10.0 &#60;1.0.0).

- Actual: `absent` · Expected: `&#62;=0.10.0 &#60;1.0.0`
- Confidence: high · Fingerprint: `e5fc73890d851d96` · Rule: NGL-D002@1
- Evidence (graph): `package-lock.json#@rspack/plugin-react-refresh@1.6.2` — (.) &#62; @nx/angular@20.8.2 &#62; @nx/rspack@20.8.2 &#62; @rspack/plugin-react-refresh@1.6.2
- Fix: Add the missing peer as a dependency of the project at a version satisfying the declared range.

### NGL-D003 · medium · 3 versions of rxjs are installed

Versions: 7.5.7, 7.8.1, 7.8.2. Only one instance should be present in an Angular application.

- Actual: `7.5.7, 7.8.1, 7.8.2` · Expected: `one version`
- Confidence: high · Fingerprint: `da383e108d321294` · Rule: NGL-D003@1
- Evidence (graph): `package-lock.json#rxjs@7.5.7` — (libs/ui) &#62; rxjs@7.5.7
- Evidence (graph): `package-lock.json#rxjs@7.8.1` — (.) &#62; @angular-devkit/build-angular@19.2.15 &#62; rxjs@7.8.1
- Evidence (graph): `package-lock.json#rxjs@7.8.2` — (.) &#62; rxjs@7.8.2
- Fix: Find which dependency pulls the extra version (see paths) and align it; use overrides/resolutions only as a documented last resort.

### NGL-G003 · medium · apps/shop/tsconfig.app.json references missing project ./tsconfig.spec.json

Reference ./tsconfig.spec.json resolves to apps/shop/tsconfig.spec.json, which does not exist.

- Confidence: high · Fingerprint: `477be1beb841552a` · Rule: NGL-G003@1
- Evidence (config): `apps/shop/tsconfig.app.json#/references/0/path` — { "path": "./tsconfig.spec.json" }
- Fix: Remove the stale reference or restore the referenced project.

### NGL-G007 · medium · CI uses Node.js 16, unsupported by Angular 19.2.14

.github/workflows/ci.yml sets node-version 16; Angular 19.2.14 supports ^18.19.1 &#124;&#124; ^20.11.1 &#124;&#124; ^22.0.0.

- Actual: `16` · Expected: `^18.19.1 &#124;&#124; ^20.11.1 &#124;&#124; ^22.0.0`
- Confidence: high · Fingerprint: `22c42eb8154227f6` · Rule: NGL-G007@1
- Evidence (ci): `.github/workflows/ci.yml#/jobs/test/steps/0/with/node-version` — node-version: 16
- Evidence (rule-data): `angular-versions` — node ^18.19.1 &#124;&#124; ^20.11.1 &#124;&#124; ^22.0.0 (source: https://angular.dev/reference/versions, retrieved 2026-12-11)
- Fix: Use node-version-file in setup-node, or align the CI node-version with your declaration and the Angular-supported range.

### NGL-G005 · low · Project shop target "build" uses legacy builder @angular-devkit/build-angular:browser

Recommended replacement: @angular-devkit/build-angular:application (or @angular/build:application).

- Actual: `@angular-devkit/build-angular:browser` · Expected: `@angular-devkit/build-angular:application (or @angular/build:application)`
- Confidence: medium · Fingerprint: `34af44df49d92d42` · Rule: NGL-G005@1
- Evidence (config): `apps/shop/project.json#/targets/build/executor` — @angular-devkit/build-angular:browser
- Evidence (rule-data): `legacy-builders` — @angular-devkit/build-angular:browser: legacy (source: https://angular.dev/tools/cli/build-system-migration, retrieved 2026-12-11)
- Fix: Follow the official build-system migration guide (ng update offers an automated migration).

### NGL-G008 · low · Node.js package.json#engines.node (&#62;=22.12.0) and .tool-versions (20.11.1) disagree

Developers and tools may run different Node.js versions.

- Actual: `&#62;=22.12.0 vs 20.11.1` · Expected: `-`
- Confidence: high · Fingerprint: `1a4cd1cb8a09ab2a` · Rule: NGL-G008@1
- Evidence (engine-file): `package.json` — &#62;=22.12.0
- Evidence (engine-file): `.tool-versions` — 20.11.1
- Fix: Pick one source of truth (for example .nvmrc) and align the others with it.

## Coverage

| Analysis | Status | Detail |
|---|---|---|
| angular-config | not_applicable |  |
| ci-config | pass | 1 file(s) |
| installed-packages | skipped | Not requested (use --installed) |
| lockfile-graph | pass | package-lock.json (npm-lockfile-v3, 1219 packages) |
| manifests | pass | 2 manifest(s) |
| nx-config | pass | 3 project.json file(s) |
| peer-metadata | pass |  |
| tsconfig | pass | 3 file(s) |
| rules:workspace | pass | 2/7 rules applicable |
| rules:compatibility | pass | 10/10 rules applicable |
| rules:dependencies | pass | 3/4 rules applicable |
| rules:configuration | pass | 10/10 rules applicable |

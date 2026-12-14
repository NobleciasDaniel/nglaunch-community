# Rule catalog

41 Community rules. Every finding carries evidence (file + JSON pointer or lockfile entry), a confidence level, the rule revision and the data sources used. Use `nglaunch explain --rule <ID>` for the same information in the terminal.

| ID | Title | Edition | Category | Default severity |
| --- | --- | --- | --- | --- |
| [NGL-A001](#ngl-a001) | Imported audit advisory | community | audit | medium |
| [NGL-A002](#ngl-a002) | Imported audit report is stale | community | audit | low |
| [NGL-C001](#ngl-c001) | Angular framework packages are not aligned | community | compatibility | high |
| [NGL-C002](#ngl-c002) | TypeScript version unsupported by Angular | community | compatibility | high |
| [NGL-C003](#ngl-c003) | RxJS version unsupported by Angular | community | compatibility | high |
| [NGL-C004](#ngl-c004) | Declared Node.js version unsupported by Angular | community | compatibility | high |
| [NGL-C005](#ngl-c005) | Nx core and plugin versions differ | community | compatibility | high |
| [NGL-C006](#ngl-c006) | Angular and Nx versions are incompatible | community | compatibility | high |
| [NGL-C007](#ngl-c007) | Angular version not covered by bundled rule data | community | compatibility | info |
| [NGL-C008](#ngl-c008) | Angular major version is out of support | community | compatibility | medium |
| [NGL-C009](#ngl-c009) | Angular tooling major differs from @angular/core | community | compatibility | high |
| [NGL-C010](#ngl-c010) | zone.js version outside @angular/core peer range | community | compatibility | medium |
| [NGL-D001](#ngl-d001) | Unmet peer dependency | community | dependencies | medium |
| [NGL-D002](#ngl-d002) | Missing required peer dependency | community | dependencies | medium |
| [NGL-D003](#ngl-d003) | Duplicate instances of a singleton package | community | dependencies | medium |
| [NGL-D004](#ngl-d004) | Override forces a framework package version | community | dependencies | info |
| [NGL-G001](#ngl-g001) | tsconfig extends a missing file | community | configuration | high |
| [NGL-G002](#ngl-g002) | tsconfig extends cycle | community | configuration | high |
| [NGL-G003](#ngl-g003) | tsconfig project reference is missing | community | configuration | medium |
| [NGL-G004](#ngl-g004) | Project root or sourceRoot does not exist | community | configuration | high |
| [NGL-G005](#ngl-g005) | Legacy Angular builder in use | community | configuration | low |
| [NGL-G006](#ngl-g006) | Nx plugin configured but not declared | community | configuration | high |
| [NGL-G007](#ngl-g007) | CI Node.js version drifts from supported or declared versions | community | configuration | medium |
| [NGL-G008](#ngl-g008) | Node.js declarations disagree | community | configuration | low |
| [NGL-G009](#ngl-g009) | Target option references a missing file | community | configuration | high |
| [NGL-G012](#ngl-g012) | Default target configuration is missing | community | configuration | high |
| [NGL-O004](#ngl-o004) | Angular asset route overlaps a reserved URL prefix | community | configuration | medium |
| [NGL-O010](#ngl-o010) | A package uses a dependency it does not declare | community | configuration | medium |
| [NGL-O011](#ngl-o011) | Required optional package variant is missing or incompatible | community | configuration | medium |
| [NGL-O012](#ngl-o012) | Updater scope or dependency lookup conflicts with its manifest | community | configuration | medium |
| [NGL-O013](#ngl-o013) | The same project name resolves to multiple active roots | community | configuration | medium |
| [NGL-O014](#ngl-o014) | Plugin secondary entry is not exported or its target is missing | community | configuration | medium |
| [NGL-O023](#ngl-o023) | Unsupported Jest coverage argument reached the runner | community | configuration | medium |
| [NGL-O025](#ngl-o025) | A package manager, lookup or installation phase conflicts with the requirement | community | configuration | medium |
| [NGL-W001](#ngl-w001) | Multiple lockfiles | community | workspace | medium |
| [NGL-W002](#ngl-w002) | Missing lockfile | community | workspace | medium |
| [NGL-W003](#ngl-w003) | packageManager field disagrees with lockfile | community | workspace | medium |
| [NGL-W004](#ngl-w004) | Manifest and lockfile out of sync | community | workspace | high |
| [NGL-W005](#ngl-w005) | No Angular or Nx workspace detected | community | workspace | info |
| [NGL-W006](#ngl-w006) | Unreadable or malformed metadata file | community | workspace | high |
| [NGL-W007](#ngl-w007) | Unsupported lockfile | community | workspace | low |

## NGL-A001

**Imported audit advisory** · community · audit · default severity medium · revision 1

- **Why it matters:** The imported audit report lists a known advisory affecting an installed package version.
- **How to fix:** Review the advisory, then upgrade the affected direct dependency to a version whose dependency tree excludes the vulnerable range. Never apply `npm audit fix --force` without checking framework compatibility.
- **False positives / when to ignore:** Development-only or unreachable code paths; document risk acceptance with a suppression reason and expiry.
- **Sources:** <https://docs.npmjs.com/auditing-package-dependencies-for-security-vulnerabilities>

## NGL-A002

**Imported audit report is stale** · community · audit · default severity low · revision 1

- **Why it matters:** Advisory databases change daily; an old audit export can miss new advisories.
- **How to fix:** Re-run your package manager audit command and import the fresh JSON.
- **False positives / when to ignore:** File timestamps may be reset by checkouts or copies; pass --audit-date to state the real date.

## NGL-C001

**Angular framework packages are not aligned** · community · compatibility · default severity high · revision 1

- **Why it matters:** Angular framework packages are released together and declare exact peer versions of each other; mixing versions causes peer conflicts and runtime/compiler mismatches.
- **How to fix:** Update all @angular/* framework packages to the same version, preferably with `ng update @angular/core@<version>`.
- **False positives / when to ignore:** None for exact framework packages; CLI/tooling packages are covered by NGL-C009.
- **Sources:** <https://angular.dev/reference/versions>, <https://angular.dev/update-guide>

## NGL-C002

**TypeScript version unsupported by Angular** · community · compatibility · default severity high · revision 1

- **Why it matters:** The Angular compiler supports a narrow TypeScript range per release; outside it, builds fail or behave unpredictably.
- **How to fix:** Install a TypeScript version inside the supported range shown in the finding (devDependency "typescript").
- **False positives / when to ignore:** Projects that do not compile Angular code with this TypeScript installation.
- **Sources:** <https://angular.dev/reference/versions>

## NGL-C003

**RxJS version unsupported by Angular** · community · compatibility · default severity high · revision 1

- **Why it matters:** @angular/core declares a peer dependency range on rxjs.
- **How to fix:** Install an RxJS version inside the supported range.
- **False positives / when to ignore:** None known.
- **Sources:** <https://angular.dev/reference/versions>

## NGL-C004

**Declared Node.js version unsupported by Angular** · community · compatibility · default severity high · revision 1

- **Why it matters:** Each Angular release supports specific Node.js lines; the Angular CLI refuses or misbehaves on others.
- **How to fix:** Update engines.node, .nvmrc, .node-version, volta or .tool-versions to a Node.js version inside the supported range.
- **False positives / when to ignore:** Declarations used for non-Angular tooling in the same repository.
- **Sources:** <https://angular.dev/reference/versions>

## NGL-C005

**Nx core and plugin versions differ** · community · compatibility · default severity high · revision 1

- **Why it matters:** Nx plugins (@nx/*) are released in lockstep with nx and must match its exact version.
- **How to fix:** Run `nx migrate <version>` to move nx and every @nx/* plugin to the same version.
- **False positives / when to ignore:** Community plugins outside the @nx scope are not checked.
- **Sources:** <https://nx.dev/docs/features/automate-updating-dependencies>

## NGL-C006

**Angular and Nx versions are incompatible** · community · compatibility · default severity high · revision 1

- **Why it matters:** Each Nx release supports specific Angular minors (official Nx/Angular version matrix).
- **How to fix:** Choose an Nx version inside the range listed for your Angular minor, or migrate Angular and Nx together with `nx migrate`.
- **False positives / when to ignore:** Nx workspaces that do not use @nx/angular may tolerate other combinations; the matrix covers @nx/angular.
- **Sources:** <https://nx.dev/docs/technologies/angular/guides/angular-nx-version-matrix>

## NGL-C007

**Angular version not covered by bundled rule data** · community · compatibility · default severity info · revision 1

- **Why it matters:** Compatibility facts exist only for versions listed in the official Angular version table at rule-data retrieval time.
- **How to fix:** Update NgLaunch rule data, or treat Node/TypeScript/RxJS compatibility for this version as unverified.
- **False positives / when to ignore:** None: this reports missing knowledge, not a defect.
- **Sources:** <https://angular.dev/reference/versions>

## NGL-C008

**Angular major version is out of support** · community · compatibility · default severity medium · revision 1

- **Why it matters:** Unsupported Angular majors receive no security fixes. This is reported separately from blocking compatibility.
- **How to fix:** Plan an upgrade to an actively supported major (see `nglaunch-pro migrate`).
- **False positives / when to ignore:** Organizations with third-party extended support contracts.
- **Sources:** <https://angular.dev/reference/releases>

## NGL-C009

**Angular tooling major differs from @angular/core** · community · compatibility · default severity high · revision 1

- **Why it matters:** Angular CLI, build tooling, CDK and Material are released per Angular major; a different major is unsupported.
- **How to fix:** Update the listed packages to the same major as @angular/core (ng update handles them together).
- **False positives / when to ignore:** None known.
- **Sources:** <https://angular.dev/update-guide>

## NGL-C010

**zone.js version outside @angular/core peer range** · community · compatibility · default severity medium · revision 1

- **Why it matters:** @angular/core declares a peer range on zone.js; zoneless applications may omit zone.js entirely.
- **How to fix:** Install zone.js within the peer range, or remove it if the application is zoneless.
- **False positives / when to ignore:** Zoneless applications that keep zone.js only for tests.
- **Sources:** <https://registry.npmjs.org/@angular/core>

## NGL-D001

**Unmet peer dependency** · community · dependencies · default severity medium · revision 2

- **Why it matters:** A package declares a peer range that the version resolved for it does not satisfy; this commonly breaks Angular builds after partial upgrades.
- **How to fix:** Upgrade or downgrade the peer (or the package requiring it) so the resolved peer version satisfies the declared range. Avoid --force/--legacy-peer-deps.
- **False positives / when to ignore:** Packages with overly strict peer ranges that work in practice; suppress with a reason and expiry after verifying.
- **Sources:** <https://docs.npmjs.com/cli/configuring-npm/package-json#peerdependencies>

## NGL-D002

**Missing required peer dependency** · community · dependencies · default severity medium · revision 1

- **Why it matters:** A non-optional peer dependency is not installed anywhere in the dependency graph.
- **How to fix:** Add the missing peer as a dependency of the project at a version satisfying the declared range.
- **False positives / when to ignore:** Peers only needed for unused features; prefer declaring them optional upstream.
- **Sources:** <https://docs.npmjs.com/cli/configuring-npm/package-json#peerdependenciesmeta>

## NGL-D003

**Duplicate instances of a singleton package** · community · dependencies · default severity medium · revision 1

- **Why it matters:** Multiple versions of Angular packages, RxJS or zone.js in one install cause duplicated injectors, broken instanceof checks, larger bundles and confusing type errors.
- **How to fix:** Find which dependency pulls the extra version (see paths) and align it; use overrides/resolutions only as a documented last resort.
- **False positives / when to ignore:** Duplicates confined to isolated tooling (for example a CLI that bundles its own TypeScript) may be harmless.
- **Sources:** <https://docs.npmjs.com/cli/commands/npm-dedupe>

## NGL-D004

**Override forces a framework package version** · community · dependencies · default severity info · revision 1

- **Why it matters:** npm overrides, pnpm overrides and Yarn resolutions bypass declared ranges; they hide peer conflicts and can silently break framework compatibility.
- **How to fix:** Document the reason for each override and remove it once upstream ranges allow the desired version.
- **False positives / when to ignore:** Intentional security pins; keep them and suppress with a reason and expiry.
- **Sources:** <https://docs.npmjs.com/cli/configuring-npm/package-json#overrides>

## NGL-G001

**tsconfig extends a missing file** · community · configuration · default severity high · revision 1

- **Why it matters:** TypeScript fails when an extended configuration cannot be found.
- **How to fix:** Correct the "extends" path or restore the referenced tsconfig file.
- **False positives / when to ignore:** Package-based extends (e.g. "@tsconfig/strictest") are not checked because they depend on installed packages.
- **Sources:** <https://www.typescriptlang.org/tsconfig#extends>

## NGL-G002

**tsconfig extends cycle** · community · configuration · default severity high · revision 1

- **Why it matters:** Circular "extends" chains make TypeScript report errors and tools loop.
- **How to fix:** Break the cycle so the base configuration does not extend its descendants.
- **False positives / when to ignore:** None known.
- **Sources:** <https://www.typescriptlang.org/tsconfig#extends>

## NGL-G003

**tsconfig project reference is missing** · community · configuration · default severity medium · revision 1

- **Why it matters:** Project references to missing paths break `tsc --build` and editor project loading.
- **How to fix:** Remove the stale reference or restore the referenced project.
- **False positives / when to ignore:** None known.
- **Sources:** <https://www.typescriptlang.org/docs/handbook/project-references.html>

## NGL-G004

**Project root or sourceRoot does not exist** · community · configuration · default severity high · revision 1

- **Why it matters:** Projects pointing at missing directories fail to build and confuse affected-project analysis.
- **How to fix:** Fix the root/sourceRoot path in angular.json or project.json, or remove the stale project.
- **False positives / when to ignore:** Generated directories that are created during the build.
- **Sources:** <https://angular.dev/reference/configs/workspace-config>

## NGL-G005

**Legacy Angular builder in use** · community · configuration · default severity low · revision 1

- **Why it matters:** Angular v17+ provides the esbuild-based application builder; legacy webpack builders and @nguniversal builders are migration-sensitive.
- **How to fix:** Follow the official build-system migration guide (ng update offers an automated migration).
- **False positives / when to ignore:** Advisory: legacy builders may still work. Suppress with a reason if you intentionally keep webpack.
- **Sources:** <https://angular.dev/tools/cli/build-system-migration>

## NGL-G006

**Nx plugin configured but not declared** · community · configuration · default severity high · revision 1

- **Why it matters:** Plugins listed in nx.json "plugins" must be installed; otherwise every Nx command fails to compute the project graph.
- **How to fix:** Add the plugin package to devDependencies at the same version as nx, or remove it from nx.json.
- **False positives / when to ignore:** Local plugins referenced by relative path are not checked.
- **Sources:** <https://nx.dev/docs/reference/nx-json>

## NGL-G007

**CI Node.js version drifts from supported or declared versions** · community · configuration · default severity medium · revision 1

- **Why it matters:** CI that runs a Node.js line Angular does not support, or a different line than developers declare, yields failures that do not reproduce locally.
- **How to fix:** Use node-version-file in setup-node, or align the CI node-version with your declaration and the Angular-supported range.
- **False positives / when to ignore:** Matrix jobs that intentionally test additional Node.js versions; suppress with reason.
- **Sources:** <https://github.com/actions/setup-node>, <https://angular.dev/reference/versions>

## NGL-G008

**Node.js declarations disagree** · community · configuration · default severity low · revision 1

- **Why it matters:** engines.node, .nvmrc, .node-version, volta and .tool-versions should describe the same Node.js line.
- **How to fix:** Pick one source of truth (for example .nvmrc) and align the others with it.
- **False positives / when to ignore:** engines ranges intentionally wider than the pinned development version are accepted when they contain it.
- **Sources:** <https://docs.npmjs.com/cli/configuring-npm/package-json#engines>

## NGL-G009

**Target option references a missing file** · community · configuration · default severity high · revision 3

- **Why it matters:** A missing tsConfig, entry file or file replacement can break a build or test, even in one named configuration.
- **How to fix:** Correct the path in the indicated options or named configuration, or restore the file.
- **False positives / when to ignore:** Paths generated before a build. Unresolved interpolation tokens are skipped.
- **Sources:** <https://angular.dev/reference/configs/workspace-config>

## NGL-G012

**Default target configuration is missing** · community · configuration · default severity high · revision 1

- **Why it matters:** The selected defaultConfiguration must refer to a named configuration of the same target.
- **How to fix:** Use an existing configuration name, define the missing configuration or remove the default.
- **False positives / when to ignore:** Nx plugins or external presets may supply configurations dynamically. Check the resolved Nx project before editing.
- **Sources:** <https://angular.dev/reference/configs/workspace-config>, <https://nx.dev/docs/reference/project-configuration>

## NGL-O004

**Angular asset route overlaps a reserved URL prefix** · community · configuration · default severity medium · revision 1

- **Why it matters:** Angular asset route overlaps a reserved URL prefix. This check only runs when explicitly required.
- **How to fix:** Use a separate asset prefix or move the server route. Verify one request to each route.
- **False positives / when to ignore:** Literal URL prefixes only. Supply the effective route after rewrites or configuration overrides.
- **Sources:** NgLaunch observation contract v1

## NGL-O010

**A package uses a dependency it does not declare** · community · configuration · default severity medium · revision 1

- **Why it matters:** A package uses a dependency it does not declare. This check only runs when explicitly required.
- **How to fix:** Declare the dependency at its consumer in the correct dependency group and test an isolated install.
- **False positives / when to ignore:** The import inventory must come from the project. Exclude built-ins, local aliases and type-only usage. No source is read.
- **Sources:** NgLaunch observation contract v1

## NGL-O011

**Required optional package variant is missing or incompatible** · community · configuration · default severity medium · revision 1

- **Why it matters:** Required optional package variant is missing or incompatible. This check only runs when explicitly required.
- **How to fix:** Regenerate the lockfile in a clean install and verify the required OS, CPU and ABI in the target environment.
- **False positives / when to ignore:** Checks explicit npm v3 targets only. Local lookup covers unambiguous Rollup variants. Not an installation test.
- **Sources:** NgLaunch observation contract v1

## NGL-O012

**Updater scope or dependency lookup conflicts with its manifest** · community · configuration · default severity medium · revision 2

- **Why it matters:** Updater scope or dependency lookup conflicts with its manifest. This check only runs when explicitly required.
- **How to fix:** Check the effective manifest, workspace root and updater output in the same execution.
- **False positives / when to ignore:** The selected scope is an input. Agreement alone does not establish migration success.
- **Sources:** NgLaunch observation contract v1

## NGL-O013

**The same project name resolves to multiple active roots** · community · configuration · default severity medium · revision 1

- **Why it matters:** The same project name resolves to multiple active roots. This check only runs when explicitly required.
- **How to fix:** Compare the named roots with Nx discovery. Exclude generated outputs or disambiguate the names, then rebuild the graph.
- **False positives / when to ignore:** Repeated declarations at one root are valid. Only a confirmed discovery inventory establishes which roots are active.
- **Sources:** NgLaunch observation contract v1

## NGL-O014

**Plugin secondary entry is not exported or its target is missing** · community · configuration · default severity medium · revision 1

- **Why it matters:** Plugin secondary entry is not exported or its target is missing. This check only runs when explicitly required.
- **How to fix:** Expose the exact subpath or point the plugin at a supported entry. Verify it from the consumer.
- **False positives / when to ignore:** Only plain subpath exports are supported. A missing target may need a library build.
- **Sources:** NgLaunch observation contract v1

## NGL-O023

**Unsupported Jest coverage argument reached the runner** · community · configuration · default severity medium · revision 1

- **Why it matters:** Unsupported Jest coverage argument reached the runner. This check only runs when explicitly required.
- **How to fix:** Check the executor-to-Jest mapping and send --coverage to this Jest CLI.
- **False positives / when to ignore:** Only final argument names for Jest 29.7.0. An Nx configuration key alone is insufficient.
- **Sources:** NgLaunch observation contract v1

## NGL-O025

**A package manager, lookup or installation phase conflicts with the requirement** · community · configuration · default severity medium · revision 2

- **Why it matters:** A package manager, lookup or installation phase conflicts with the requirement. This check only runs when explicitly required.
- **How to fix:** Check the effective manager and the failed phase. Inspect accepted options before changing a declaration.
- **False positives / when to ignore:** An inferred manager or lockfile alone cannot identify what the updater read.
- **Sources:** NgLaunch observation contract v1

## NGL-W001

**Multiple lockfiles** · community · workspace · default severity medium · revision 1

- **Why it matters:** Lockfiles from different package managers resolve dependencies independently; installs can diverge between developers and CI.
- **How to fix:** Keep the lockfile of the package manager you use (see the packageManager field) and delete the others.
- **False positives / when to ignore:** Intentional during a package-manager migration; suppress with a reason and expiry.
- **Sources:** <https://docs.npmjs.com/cli/configuring-npm/package-lock-json>

## NGL-W002

**Missing lockfile** · community · workspace · default severity medium · revision 1

- **Why it matters:** Without a lockfile, every install may resolve different versions; compatibility analysis falls back to declared ranges.
- **How to fix:** Generate and commit a lockfile with your package manager (for example `npm install --package-lock-only`).
- **False positives / when to ignore:** Libraries that intentionally do not commit lockfiles.
- **Sources:** <https://docs.npmjs.com/cli/configuring-npm/package-lock-json>

## NGL-W003

**packageManager field disagrees with lockfile** · community · workspace · default severity medium · revision 1

- **Why it matters:** Corepack and CI use the packageManager field; a different lockfile means the declared tool is not the one maintaining dependencies.
- **How to fix:** Align the packageManager field with the lockfile actually committed, or regenerate the lockfile with the declared tool.
- **False positives / when to ignore:** Repositories in the middle of a package-manager migration.
- **Sources:** <https://nodejs.org/api/packages.html#packagemanager>

## NGL-W004

**Manifest and lockfile out of sync** · community · workspace · default severity high · revision 1

- **Why it matters:** A declared dependency missing from the lockfile, or resolved to a version outside its declared range, means the lockfile is stale; CI installs (npm ci, --frozen-lockfile) fail or install unexpected versions.
- **How to fix:** Re-run your package manager install to refresh the lockfile, review the diff, and commit both files together.
- **False positives / when to ignore:** Aliased or protocol dependencies (file:, git:, catalog:) are not compared.
- **Sources:** <https://docs.npmjs.com/cli/commands/npm-ci>

## NGL-W005

**No Angular or Nx workspace detected** · community · workspace · default severity info · revision 1

- **Why it matters:** NgLaunch rules target Angular CLI and Nx workspaces; without them most checks are not applicable.
- **How to fix:** Point --workspace at the directory that contains angular.json, nx.json or the root package.json.
- **False positives / when to ignore:** Workspaces whose configuration exists only in JS/TS files, which NgLaunch never evaluates.

## NGL-W006

**Unreadable or malformed metadata file** · community · workspace · default severity high · revision 1

- **Why it matters:** Malformed manifests or configs break tooling and leave NgLaunch with incomplete coverage.
- **How to fix:** Fix the syntax error reported in the evidence, then re-run the scan.
- **False positives / when to ignore:** Files intentionally excluded from tooling; move them out of the workspace scan scope.

## NGL-W007

**Unsupported lockfile** · community · workspace · default severity low · revision 1

- **Why it matters:** NgLaunch could not build a dependency graph from this lockfile; dependency checks fall back to declared ranges.
- **How to fix:** Use a supported lockfile format (see docs/reference/capability-matrix.md) or accept reduced coverage.
- **False positives / when to ignore:** None: this reports a coverage limitation, not a defect in your project.

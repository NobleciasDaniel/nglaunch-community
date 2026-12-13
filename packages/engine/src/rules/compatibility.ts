import {
  coerceVersion,
  type FindingDraft,
  majorOf,
  type RuleDefinition,
  rangeOf,
  rangeSubset,
  rangesIntersect,
  satisfies,
} from '@nglaunch/core';
import semver from 'semver';
import {
  type AnalysisContext,
  angularRow,
  confidenceFor,
  evidenceForVersion,
  hasPackage,
  nxRowFor,
  registryRow,
  ruleDataEvidence,
  versionLimitations,
  versionOf,
} from '../context.js';

type Rule = RuleDefinition<AnalysisContext>;

/** Target ranges may span several Angular minors. Keep their requirements separate. */
export function checkAngularTarget(ctx: AnalysisContext, angular: string) {
  function check(actual: string | undefined, expected: string) {
    const range = actual && rangeOf(actual);
    const status = !range
      ? 'unknown'
      : rangeSubset(range, expected)
        ? 'compatible'
        : rangesIntersect(range, expected)
          ? 'partial'
          : 'incompatible';
    return { actual: actual ?? null, expected, status };
  }
  function dependency(name: string, expected: string) {
    const fact = versionOf(ctx, name);
    return { ...check(fact?.declared ?? fact?.version, expected), kind: fact?.kind ?? 'unknown' };
  }
  const { angularVersions, nxMatrix } = ctx.data;
  const matches = (row: { angular: string }) => rangesIntersect(angular, row.angular);
  const requirements = angularVersions.rows.filter(matches).map((row) => ({
    angular: row.angular,
    typescript: dependency('typescript', row.typescript),
    rxjs: dependency('rxjs', row.rxjs),
    node: ctx.model.nodeDecls.length
      ? ctx.model.nodeDecls.map((d) => ({ source: d.source, ...check(d.value, row.node) }))
      : [check(undefined, row.node)],
  }));
  const nx = hasPackage(ctx, 'nx')
    ? nxMatrix.rows.filter(matches).map((row) => ({
        angular: row.angular,
        ...dependency('nx', row.nx),
      }))
    : undefined;
  return {
    angular,
    coverage: requirements.length ? 'listed' : 'unknown',
    requirements,
    ...(nx ? { nx, nxCoverage: nx.length ? 'listed' : 'unknown' } : {}),
    sources: [angularVersions, ...(nx ? [nxMatrix] : [])].map(({ source, retrieved }) => ({
      source,
      retrieved,
    })),
  };
}

/** Packages released in lockstep with @angular/core (same exact version). */
export const FRAMEWORK_PACKAGES = [
  '@angular/animations',
  '@angular/common',
  '@angular/compiler',
  '@angular/compiler-cli',
  '@angular/core',
  '@angular/elements',
  '@angular/forms',
  '@angular/language-service',
  '@angular/localize',
  '@angular/platform-browser',
  '@angular/platform-browser-dynamic',
  '@angular/platform-server',
  '@angular/router',
  '@angular/service-worker',
  '@angular/upgrade',
];
/** Packages expected to share @angular/core's major version. */
export const SAME_MAJOR_PACKAGES = [
  '@angular/cli',
  '@angular-devkit/build-angular',
  '@angular-devkit/core',
  '@angular-devkit/schematics',
  '@angular/build',
  '@angular/ssr',
  '@schematics/angular',
  '@angular/cdk',
  '@angular/material',
];

const angularApplies = (ctx: AnalysisContext): true | string =>
  versionOf(ctx, '@angular/core') ? true : '@angular/core not found';

export const C001: Rule = {
  id: 'NGL-C001',
  category: 'compatibility',
  title: 'Angular framework packages are not aligned',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Angular framework packages are released together and declare exact peer versions of each other; mixing versions causes peer conflicts and runtime/compiler mismatches.',
    fix: 'Update all @angular/* framework packages to the same version, preferably with `ng update @angular/core@<version>`.',
    falsePositives: 'None for exact framework packages; CLI/tooling packages are covered by NGL-C009.',
    sources: ['https://angular.dev/reference/versions', 'https://angular.dev/update-guide'],
  },
  applies: angularApplies,
  evaluate: (ctx) => {
    const found: { name: string; version: string; kind: string; source: string }[] = [];
    for (const name of FRAMEWORK_PACKAGES) {
      if (!hasPackage(ctx, name)) continue;
      const rv = versionOf(ctx, name);
      if (rv) found.push({ name, version: rv.version, kind: rv.kind, source: rv.source });
    }
    const versions = [...new Set(found.map((f) => f.version))].sort(semver.compare);
    if (versions.length <= 1) return [];
    const majors = new Set(versions.map((v) => semver.major(v)));
    const core = found.find((f) => f.name === '@angular/core');
    return [
      {
        identity: ['framework-alignment'],
        severity: majors.size > 1 ? 'critical' : 'high',
        confidence: found.every((f) => f.kind !== 'inferred') ? 'high' : 'medium',
        title: `Angular framework packages use ${versions.length} different versions`,
        message: `Framework packages must share one version. Found: ${versions
          .map(
            (v) =>
              `${v} (${found
                .filter((f) => f.version === v)
                .map((f) => f.name)
                .join(', ')})`,
          )
          .join('; ')}.`,
        actual: versions.join(', '),
        expected: core ? `all at ${core.version}` : 'one version',
        package: '@angular/core',
        evidence: found.map((f) => ({
          kind: f.kind === 'resolved' ? ('lockfile' as const) : ('manifest' as const),
          path: f.source,
          pointer: f.name,
          excerpt: `${f.name}@${f.version} (${f.kind})`,
        })),
        guidance: core
          ? `Align every framework package to ${core.version} (or run \`ng update @angular/core@${semver.major(core.version)}\`), then reinstall.`
          : undefined,
      },
    ];
  },
};

function rangeCheck(
  id: string,
  pkg: string,
  pick: (
    ctx: AnalysisContext,
    angular: string,
  ) => { range: string | null | undefined; source: string; label: string } | undefined,
  meta: Omit<Rule, 'applies' | 'evaluate' | 'id'>,
): Rule {
  return {
    ...meta,
    id,
    applies: (ctx) =>
      angularApplies(ctx) === true && versionOf(ctx, pkg) ? true : `${pkg} or @angular/core not found`,
    evaluate: (ctx) => {
      const ng = versionOf(ctx, '@angular/core')!;
      const req = pick(ctx, ng.version);
      if (!req?.range) return [];
      const rv = versionOf(ctx, pkg)!;
      if (satisfies(rv.version, req.range)) return [];
      return [
        {
          identity: [pkg, rv.version, ng.version],
          confidence: rv.kind === 'inferred' || ng.kind === 'inferred' ? 'medium' : 'high',
          title: `${pkg} ${rv.version} is outside the range supported by Angular ${ng.version}`,
          message: `Angular ${ng.version} supports ${pkg} ${req.range} (${req.label}); the workspace uses ${rv.version} (${rv.kind}).`,
          actual: rv.version,
          expected: req.range,
          package: pkg,
          evidence: [
            evidenceForVersion(rv, pkg),
            evidenceForVersion(ng, '@angular/core'),
            ruleDataEvidence(req.source, ctx.data, `Angular ${ng.version}: ${pkg} ${req.range}`),
          ],
          dataSources: [req.source],
          limitations: [...versionLimitations(rv), ...versionLimitations(ng)],
        },
      ];
    },
  };
}

export const C002 = rangeCheck(
  'NGL-C002',
  'typescript',
  (ctx, ng) => {
    const row = angularRow(ctx.data, ng);
    return row
      ? { range: row.typescript, source: 'angular-versions', label: 'angular.dev version table' }
      : undefined;
  },
  {
    category: 'compatibility',
    title: 'TypeScript version unsupported by Angular',
    defaultSeverity: 'high',
    edition: 'community',
    revision: '1',
    docs: {
      rationale:
        'The Angular compiler supports a narrow TypeScript range per release; outside it, builds fail or behave unpredictably.',
      fix: 'Install a TypeScript version inside the supported range shown in the finding (devDependency "typescript").',
      falsePositives: 'Projects that do not compile Angular code with this TypeScript installation.',
      sources: ['https://angular.dev/reference/versions'],
    },
  },
);

export const C003 = rangeCheck(
  'NGL-C003',
  'rxjs',
  (ctx, ng) => {
    const row = angularRow(ctx.data, ng);
    return row
      ? { range: row.rxjs, source: 'angular-versions', label: 'angular.dev version table' }
      : undefined;
  },
  {
    category: 'compatibility',
    title: 'RxJS version unsupported by Angular',
    defaultSeverity: 'high',
    edition: 'community',
    revision: '1',
    docs: {
      rationale: '@angular/core declares a peer dependency range on rxjs.',
      fix: 'Install an RxJS version inside the supported range.',
      falsePositives: 'None known.',
      sources: ['https://angular.dev/reference/versions'],
    },
  },
);

export const C010 = rangeCheck(
  'NGL-C010',
  'zone.js',
  (ctx, ng) => {
    const row = registryRow(ctx.data, ng);
    return row?.zoneJs
      ? { range: row.zoneJs, source: 'npm-registry', label: '@angular/core peerDependencies' }
      : undefined;
  },
  {
    category: 'compatibility',
    title: 'zone.js version outside @angular/core peer range',
    defaultSeverity: 'medium',
    edition: 'community',
    revision: '1',
    docs: {
      rationale:
        '@angular/core declares a peer range on zone.js; zoneless applications may omit zone.js entirely.',
      fix: 'Install zone.js within the peer range, or remove it if the application is zoneless.',
      falsePositives: 'Zoneless applications that keep zone.js only for tests.',
      sources: ['https://registry.npmjs.org/@angular/core'],
    },
  },
);

export const C004: Rule = {
  id: 'NGL-C004',
  category: 'compatibility',
  title: 'Declared Node.js version unsupported by Angular',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Each Angular release supports specific Node.js lines; the Angular CLI refuses or misbehaves on others.',
    fix: 'Update engines.node, .nvmrc, .node-version, volta or .tool-versions to a Node.js version inside the supported range.',
    falsePositives: 'Declarations used for non-Angular tooling in the same repository.',
    sources: ['https://angular.dev/reference/versions'],
  },
  applies: (ctx) =>
    angularApplies(ctx) === true && ctx.model.nodeDecls.length ? true : 'no Node.js declaration or Angular',
  evaluate: (ctx) => {
    const ng = versionOf(ctx, '@angular/core')!;
    const row = angularRow(ctx.data, ng.version);
    if (!row) return [];
    const out: FindingDraft[] = [];
    for (const d of ctx.model.nodeDecls) {
      const isRange = d.source.includes('engines');
      const exact = isRange ? undefined : semver.valid(d.value) ? d.value : undefined;
      const declRange =
        exact ?? (isRange ? rangeOf(d.value) : semver.validRange(`${d.value}`) ? d.value : undefined);
      if (!declRange) continue;
      const disjoint = !rangesIntersect(declRange, row.node);
      const subset = rangeSubset(declRange, row.node);
      if (subset) continue;
      if (!disjoint && !isRange && !exact) {
        // e.g. ".nvmrc: 20" with Angular requiring ^20.19.0: some 20.x versions qualify, others do not.
      }
      out.push({
        identity: [d.source, d.value, row.angular],
        severity: disjoint ? 'high' : 'medium',
        confidence: 'high',
        status: disjoint ? 'fail' : 'warn',
        title: disjoint
          ? `Node.js ${d.value} (${d.source}) is not supported by Angular ${ng.version}`
          : `Node.js declaration "${d.value}" (${d.source}) admits versions Angular ${ng.version} does not support`,
        message: `Angular ${ng.version} supports Node.js ${row.node}.`,
        actual: d.value,
        expected: row.node,
        path: d.source.split('#')[0],
        evidence: [
          {
            kind: 'engine-file',
            path: d.source.split('#')[0]!,
            pointer: d.source.includes('#') ? d.source.split('#')[1] : undefined,
            excerpt: d.value,
          },
          ruleDataEvidence('angular-versions', ctx.data, `Angular ${row.angular}: node ${row.node}`),
        ],
        dataSources: ['angular-versions'],
        limitations: versionLimitations(ng),
      });
    }
    return out;
  },
};

const nxPackages = (ctx: AnalysisContext): string[] => {
  const names = new Set<string>();
  for (const m of ctx.model.manifests) {
    for (const n of [...Object.keys(m.dependencies), ...Object.keys(m.devDependencies)]) {
      if (n === 'nx' || n.startsWith('@nx/') || n.startsWith('@nrwl/')) names.add(n);
    }
  }
  return [...names].sort();
};

export const C005: Rule = {
  id: 'NGL-C005',
  category: 'compatibility',
  title: 'Nx core and plugin versions differ',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'Nx plugins (@nx/*) are released in lockstep with nx and must match its exact version.',
    fix: 'Run `nx migrate <version>` to move nx and every @nx/* plugin to the same version.',
    falsePositives: 'Community plugins outside the @nx scope are not checked.',
    sources: ['https://nx.dev/docs/features/automate-updating-dependencies'],
  },
  applies: (ctx) => (versionOf(ctx, 'nx') ? true : 'nx not found'),
  evaluate: (ctx) => {
    const nx = versionOf(ctx, 'nx')!;
    const out: FindingDraft[] = [];
    for (const p of nxPackages(ctx)) {
      if (p === 'nx') continue;
      const rv = versionOf(ctx, p);
      if (!rv) continue;
      if (p.startsWith('@nrwl/')) {
        if (semver.major(rv.version) >= 16 || semver.major(nx.version) >= 16) {
          out.push({
            identity: [p, 'legacy-scope'],
            severity: 'medium',
            confidence: 'high',
            title: `Legacy @nrwl scope package ${p}`,
            message: `Nx 16 renamed @nrwl/* packages to @nx/*; ${p}@${rv.version} is used alongside nx ${nx.version}.`,
            actual: `${p}@${rv.version}`,
            expected: `${p.replace('@nrwl/', '@nx/')}@${nx.version}`,
            package: p,
            evidence: [evidenceForVersion(rv, p), evidenceForVersion(nx, 'nx')],
          });
        }
        continue;
      }
      if (rv.version !== nx.version) {
        out.push({
          identity: [p, rv.version, nx.version],
          severity: semver.major(rv.version) !== semver.major(nx.version) ? 'critical' : 'high',
          confidence: rv.kind !== 'inferred' && nx.kind !== 'inferred' ? 'high' : 'medium',
          title: `${p} ${rv.version} does not match nx ${nx.version}`,
          message: `Nx plugins must use the same version as nx.`,
          actual: rv.version,
          expected: nx.version,
          package: p,
          evidence: [evidenceForVersion(rv, p), evidenceForVersion(nx, 'nx')],
          limitations: [...versionLimitations(rv), ...versionLimitations(nx)],
        });
      }
    }
    return out;
  },
};

export const C006: Rule = {
  id: 'NGL-C006',
  category: 'compatibility',
  title: 'Angular and Nx versions are incompatible',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale: 'Each Nx release supports specific Angular minors (official Nx/Angular version matrix).',
    fix: 'Choose an Nx version inside the range listed for your Angular minor, or migrate Angular and Nx together with `nx migrate`.',
    falsePositives:
      'Nx workspaces that do not use @nx/angular may tolerate other combinations; the matrix covers @nx/angular.',
    sources: ['https://nx.dev/docs/technologies/angular/guides/angular-nx-version-matrix'],
  },
  applies: (ctx) =>
    angularApplies(ctx) === true && versionOf(ctx, 'nx') ? true : 'Angular and nx not both present',
  evaluate: (ctx) => {
    const ng = versionOf(ctx, '@angular/core')!;
    const nx = versionOf(ctx, 'nx')!;
    const row = nxRowFor(ctx.data, ng.version);
    if (!row) {
      return [
        {
          identity: ['nx-matrix-missing', `${semver.major(ng.version)}.${semver.minor(ng.version)}`],
          severity: 'info',
          confidence: 'high',
          status: 'unknown',
          title: `Angular ${semver.major(ng.version)}.${semver.minor(ng.version)} is not listed in the bundled Nx/Angular matrix`,
          message: `Compatibility of nx ${nx.version} with Angular ${ng.version} cannot be confirmed from the official matrix (retrieved ${ctx.data.nxMatrix.retrieved}).`,
          package: 'nx',
          evidence: [
            evidenceForVersion(ng, '@angular/core'),
            evidenceForVersion(nx, 'nx'),
            ruleDataEvidence('nx-angular-matrix', ctx.data, 'no matching row'),
          ],
          dataSources: ['nx-angular-matrix'],
          limitations: [
            'Missing matrix rows are reported as unknown, never inferred. Refresh rule data when Nx publishes a row.',
          ],
        },
      ];
    }
    if (satisfies(nx.version, row.nx)) return [];
    return [
      {
        identity: [ng.version, nx.version],
        confidence: ng.kind !== 'inferred' && nx.kind !== 'inferred' ? 'high' : 'medium',
        title: `nx ${nx.version} is not compatible with Angular ${ng.version}`,
        message: `The official Nx/Angular matrix lists nx ${row.nx} for Angular ${row.angular} (recommended: ${row.recommended}).`,
        actual: nx.version,
        expected: row.nx,
        package: 'nx',
        evidence: [
          evidenceForVersion(nx, 'nx'),
          evidenceForVersion(ng, '@angular/core'),
          ruleDataEvidence('nx-angular-matrix', ctx.data, `Angular ${row.angular}: nx ${row.nx}`),
        ],
        dataSources: ['nx-angular-matrix'],
        limitations: [...versionLimitations(ng), ...versionLimitations(nx)],
      },
    ];
  },
};

export const C007: Rule = {
  id: 'NGL-C007',
  category: 'compatibility',
  title: 'Angular version not covered by bundled rule data',
  defaultSeverity: 'info',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Compatibility facts exist only for versions listed in the official Angular version table at rule-data retrieval time.',
    fix: 'Update NgLaunch rule data, or treat Node/TypeScript/RxJS compatibility for this version as unverified.',
    falsePositives: 'None: this reports missing knowledge, not a defect.',
    sources: ['https://angular.dev/reference/versions'],
  },
  applies: angularApplies,
  evaluate: (ctx) => {
    const ng = versionOf(ctx, '@angular/core')!;
    if (angularRow(ctx.data, ng.version)) return [];
    return [
      {
        identity: [semver.major(ng.version)],
        confidence: 'high',
        status: 'unknown',
        title: `No compatibility data for Angular ${ng.version}`,
        message: `The bundled angular.dev data (retrieved ${ctx.data.angularVersions.retrieved}) covers Angular 16-22. TypeScript/Node/RxJS checks were skipped.`,
        actual: ng.version,
        package: '@angular/core',
        evidence: [
          evidenceForVersion(ng, '@angular/core'),
          ruleDataEvidence('angular-versions', ctx.data, 'no matching row'),
        ],
        dataSources: ['angular-versions'],
      },
    ];
  },
};

export const C008: Rule = {
  id: 'NGL-C008',
  category: 'compatibility',
  title: 'Angular major version is out of support',
  defaultSeverity: 'medium',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Unsupported Angular majors receive no security fixes. This is reported separately from blocking compatibility.',
    fix: 'Plan an upgrade to an actively supported major (see `nglaunch-pro migrate`).',
    falsePositives: 'Organizations with third-party extended support contracts.',
    sources: ['https://angular.dev/reference/releases'],
  },
  applies: angularApplies,
  evaluate: (ctx) => {
    const ng = versionOf(ctx, '@angular/core')!;
    const major = semver.major(ng.version);
    const rel = ctx.data.angularReleases;
    const row = rel.majors.find((m) => m.major === major);
    const ltsEnded = row ? Date.parse(`${row.ltsEnds}-28T00:00:00Z`) < ctx.now.getTime() : false;
    if (row && !ltsEnded) return [];
    if (!row && major >= rel.unsupportedBelowMajor) return [];
    return [
      {
        identity: [major],
        confidence: 'high',
        status: 'warn',
        title: `Angular ${major} is no longer supported`,
        message: row
          ? `Angular ${major} LTS ended ${row.ltsEnds}.`
          : `The official release page lists Angular v2 to v${rel.unsupportedBelowMajor - 1} as no longer supported (retrieved ${rel.retrieved}).`,
        actual: ng.version,
        expected: `>=${rel.unsupportedBelowMajor}`,
        package: '@angular/core',
        evidence: [
          evidenceForVersion(ng, '@angular/core'),
          ruleDataEvidence(
            'angular-releases',
            ctx.data,
            `supported majors: ${rel.majors.map((m) => m.major).join(', ')}`,
          ),
        ],
        dataSources: ['angular-releases'],
      },
    ];
  },
};

export const C009: Rule = {
  id: 'NGL-C009',
  category: 'compatibility',
  title: 'Angular tooling major differs from @angular/core',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: {
    rationale:
      'Angular CLI, build tooling, CDK and Material are released per Angular major; a different major is unsupported.',
    fix: 'Update the listed packages to the same major as @angular/core (ng update handles them together).',
    falsePositives: 'None known.',
    sources: ['https://angular.dev/update-guide'],
  },
  applies: angularApplies,
  evaluate: (ctx) => {
    const ng = versionOf(ctx, '@angular/core')!;
    const major = semver.major(ng.version);
    const out: FindingDraft[] = [];
    for (const p of SAME_MAJOR_PACKAGES) {
      if (!hasPackage(ctx, p)) continue;
      const rv = versionOf(ctx, p);
      if (!rv || semver.major(rv.version) === major) continue;
      out.push({
        identity: [p, semver.major(rv.version), major],
        confidence: confidenceFor(rv.kind),
        title: `${p} ${rv.version} does not match Angular ${major}`,
        message: `${p} must use major ${major} to match @angular/core ${ng.version}.`,
        actual: rv.version,
        expected: `^${major}.0.0`,
        package: p,
        evidence: [evidenceForVersion(rv, p), evidenceForVersion(ng, '@angular/core')],
        limitations: versionLimitations(rv),
      });
    }
    return out;
  },
};

export function coerceMajor(v: string): number | undefined {
  return majorOf(coerceVersion(v) ?? v);
}

export const compatibilityRules: Rule[] = [C001, C002, C003, C004, C005, C006, C007, C008, C009, C010];

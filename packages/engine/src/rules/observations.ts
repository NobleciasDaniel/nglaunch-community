import { isRecord } from '@nglaunch/core';
import { z } from 'zod';
import {
  decide,
  defineObservation,
  exactVersion,
  listOf,
  logicalPath,
  packageName,
  token,
  unsure,
} from '../observations.js';
import { projectTargets } from './configuration.js';

const edition = 'community';
const prefix = z
  .string()
  .min(3)
  .max(242)
  .refine((s) => s.startsWith('/') && s.endsWith('/') && logicalPath.safeParse(s.slice(1, -1)).success);
const platform = {
  pkg: packageName,
  os: token,
  cpu: token,
  libc: z.enum(['gnu', 'musl', 'na']),
  version: exactVersion,
};
const manager = z.enum(['npm', 'yarn', 'pnpm']);
const lookup = z.enum(['present', 'absent', 'unobserved']);
const imports = z
  .array(
    z.strictObject({
      owner: logicalPath,
      name: packageName,
      scope: z.enum(['runtime', 'development', 'unresolved']),
    }),
  )
  .min(1)
  .max(256);
const rootOf = (path: string) => (path === 'package.json' ? 'root' : path.slice(0, -'/package.json'.length));
const roots = z
  .array(z.strictObject({ name: token, root: logicalPath, included: z.boolean() }))
  .min(1)
  .max(256);

export const sharedObservations = [
  defineObservation({
    id: 'NGL-O004',
    edition,
    title: 'Angular asset route overlaps a reserved URL prefix',
    fix: 'Use a separate asset prefix or move the server route. Verify one request to each route.',
    limit: 'Literal URL prefixes only. Supply the effective route after rewrites or configuration overrides.',
    policy: z.strictObject({
      reserved: listOf(prefix, 1),
      base: prefix.optional(),
      configuration: token.optional(),
    }),
    data: z.strictObject({ media: prefix, mapping: z.enum(['literal', 'dynamic']) }),
    local: (ctx, p, project) => {
      const targets = [...projectTargets(ctx)].filter((t) => t.project === project && t.name === 'build');
      if (targets.length !== 1) return;
      const t = targets[0]!.target;
      const builder = t.builder ?? t.executor;
      if (builder !== '@angular/build:application' && builder !== '@angular-devkit/build-angular:application')
        return;
      const config = p.configuration ?? t.defaultConfiguration;
      const extra =
        config === undefined
          ? {}
          : typeof config === 'string' && isRecord(t.configurations)
            ? t.configurations[config]
            : undefined;
      if (!isRecord(extra)) return;
      const options = { ...(isRecord(t.options) ? t.options : {}), ...extra };
      const out = options.outputPath;
      if (
        !isRecord(out) ||
        typeof out.media !== 'string' ||
        options.deployUrl ||
        (options.baseHref && !p.base)
      )
        return;
      return { media: (p.base ?? '/') + out.media + '/', mapping: 'literal' };
    },
    test: (p, d) => {
      if (d.mapping !== 'literal') return unsure('Supply a resolved route after rewriting.');
      const conflict = p.reserved.find((r) => d.media.startsWith(r) || r.startsWith(d.media));
      return decide(
        !!conflict,
        conflict
          ? `${d.media} overlaps reserved ${conflict}.`
          : `${d.media} is outside the declared reserved routes.`,
      );
    },
  }),
  defineObservation({
    id: 'NGL-O010',
    edition,
    title: 'A package uses a dependency it does not declare',
    fix: 'Declare the dependency at its consumer in the correct dependency group and test an isolated install.',
    limit:
      'The import inventory must come from the project. Exclude built-ins, local aliases and type-only usage. No source is read.',
    policy: z.strictObject({ ownership: z.enum(['each-package', 'shared']), imports: imports.optional() }),
    data: z.strictObject({
      imports,
      packages: z
        .array(
          z.strictObject({
            root: logicalPath,
            runtime: listOf(packageName),
            development: listOf(packageName),
          }),
        )
        .min(1)
        .max(256),
    }),
    local: ({ model }, p) => ({
      imports: p.imports,
      packages: model.manifests.map((m) => ({
        root: rootOf(m.path),
        runtime: Object.keys({ ...m.dependencies, ...m.peerDependencies, ...m.optionalDependencies }),
        development: Object.keys(m.devDependencies),
      })),
    }),
    test: (p, d) => {
      if (p.ownership !== 'each-package')
        return unsure('Shared dependency ownership needs the project policy.');
      const packages = new Map(d.packages.map((m) => [m.root, m]));
      if (packages.size !== d.packages.length) return unsure('Package roots are ambiguous.');
      const missing = new Set<string>();
      for (const use of d.imports) {
        const owner = packages.get(use.owner);
        if (!owner || use.scope === 'unresolved')
          return unsure('An import or its consumer could not be resolved.');
        if (
          !owner.runtime.includes(use.name) &&
          !(use.scope === 'development' && owner.development.includes(use.name))
        )
          missing.add(`${use.owner} needs ${use.name}`);
      }
      return decide(
        missing.size > 0,
        missing.size
          ? `${missing.size} undeclared. ${[...missing].sort().slice(0, 4).join(', ')}.`
          : 'All supplied imports have matching declarations.',
      );
    },
  }),
  defineObservation({
    id: 'NGL-O011',
    edition,
    title: 'Required optional package variant is missing or incompatible',
    fix: 'Regenerate the lockfile in a clean install and verify the required OS, CPU and ABI in the target environment.',
    limit:
      'Checks explicit npm v3 targets only. Local lookup covers unambiguous Rollup variants. Not an installation test.',
    policy: z.strictObject(platform),
    data: z.strictObject({
      format: z.enum(['npm-v3', 'other']),
      optional: listOf(packageName),
      entries: z.array(z.strictObject(platform)).max(256),
    }),
    local: ({ model }, p) => {
      const lock = model.primaryLockfile?.result;
      const v = lock?.variants?.get(p.pkg);
      if (
        model.lockfiles.length !== 1 ||
        lock?.graph.status !== 'pass' ||
        lock.graph.format !== 'npm-lockfile-v3' ||
        !v?.declared ||
        v.declared !== p.version ||
        v.ambiguous
      )
        return;
      return {
        format: 'npm-v3',
        optional: [p.pkg],
        entries: v.version ? [{ pkg: p.pkg, version: v.version, os: v.os, cpu: v.cpu, libc: v.libc }] : [],
      };
    },
    test: (p, d) => {
      if (d.format !== 'npm-v3' || !d.optional.includes(p.pkg))
        return unsure('The requested variant or lock format is not established.');
      const matches = d.entries.filter((e) => e.pkg === p.pkg);
      if (matches.length > 1) return unsure('More than one candidate slot. Identify the consumer first.');
      const v = matches[0];
      const required = `${p.pkg}@${p.version} (${p.os}/${p.cpu}/${p.libc})`;
      return decide(
        !v || v.version !== p.version || v.os !== p.os || v.cpu !== p.cpu || v.libc !== p.libc,
        `Required ${required}. Found ${v ? `${v.version} (${v.os}/${v.cpu}/${v.libc})` : 'no matching slot'}.`,
      );
    },
  }),
  defineObservation({
    id: 'NGL-O012',
    revision: '2',
    edition,
    title: 'Updater scope or dependency lookup conflicts with its manifest',
    fix: 'Check the effective manifest, workspace root and updater output in the same execution.',
    limit: 'The selected scope is an input. Agreement alone does not establish migration success.',
    policy: z.strictObject({
      owner: logicalPath,
      dependency: packageName,
      scope: z.enum(['local', 'shared']),
      requireLookup: z.boolean(),
      effectiveRoot: logicalPath.optional(),
    }),
    data: z.strictObject({
      effectiveRoot: logicalPath,
      lookup,
      resolution: z
        .strictObject({
          owner: logicalPath,
          dependency: packageName,
          manifestSha256: z.string().regex(/^[a-f0-9]{64}$/),
          graphExit: z.number().int().nonnegative(),
          installed: exactVersion.nullable(),
          cli: exactVersion,
        })
        .optional(),
      manifests: z
        .array(
          z.strictObject({
            root: logicalPath,
            packages: listOf(packageName),
            sha256: z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .optional(),
          }),
        )
        .min(1)
        .max(256),
    }),
    local: ({ model }, p) => ({
      lookup: 'unobserved',
      effectiveRoot: p.effectiveRoot,
      manifests: model.manifests.map((m) => ({
        root: rootOf(m.path),
        packages: Object.keys({
          ...m.dependencies,
          ...m.devDependencies,
          ...m.optionalDependencies,
          ...m.peerDependencies,
        }),
      })),
    }),
    test: (p, d) => {
      const owner = d.manifests.filter((m) => m.root === p.owner),
        active = d.manifests.filter((m) => m.root === d.effectiveRoot);
      if (
        p.scope !== 'local' ||
        owner.length !== 1 ||
        (p.effectiveRoot !== undefined && d.effectiveRoot !== p.effectiveRoot) ||
        active.length !== 1 ||
        !owner[0]!.packages.includes(p.dependency)
      )
        return unsure('Expected owner or dependency scope could not be confirmed.');
      if (!p.requireLookup && (d.resolution || d.lookup !== 'unobserved'))
        return unsure('Enable requireLookup to evaluate an updater result separately from a declaration.');
      if (p.requireLookup) {
        const r = d.resolution;
        if (
          !r ||
          d.lookup === 'unobserved' ||
          d.effectiveRoot !== p.owner ||
          r.owner !== p.owner ||
          r.manifestSha256 !== owner[0]!.sha256 ||
          r.dependency !== p.dependency ||
          r.graphExit !== 0 ||
          !r.installed ||
          new Set(d.manifests.map((m) => m.root)).size !== d.manifests.length
        )
          return unsure(
            'Supply the owner, manifest digest, successful dependency tree, installed version and updater response for the same package.',
          );
        const recognized = d.lookup === 'present';
        return decide(
          !recognized,
          `CLI ${r.cli} ${recognized ? 'recognized' : 'did not recognize'} ${p.dependency}@${r.installed} installed for ${p.owner}. This checks recognition only.`,
        );
      }
      const present = active[0]!.packages.includes(p.dependency);
      if (d.effectiveRoot !== p.owner && present) return unsure('Several roots may provide the dependency.');
      if (!present) return decide(true, `${d.effectiveRoot} lacks ${p.dependency}, declared by ${p.owner}.`);
      return decide(
        false,
        `Declaration only: ${p.dependency} is declared by ${p.owner}. Updater recognition was not tested.`,
      );
    },
  }),
  defineObservation({
    id: 'NGL-O013',
    edition,
    title: 'The same project name resolves to multiple active roots',
    fix: 'Compare the named roots with Nx discovery. Exclude generated outputs or disambiguate the names, then rebuild the graph.',
    limit:
      'Repeated declarations at one root are valid. Only a confirmed discovery inventory establishes which roots are active.',
    policy: z.strictObject({ name: token, activeRoots: listOf(logicalPath, 1).optional() }),
    data: z.strictObject({ source: z.enum(['resolved', 'candidates']), entries: roots }),
    local: ({ model }, p) => {
      if (!p.activeRoots) return;
      const candidates = model.projectJsons.map((doc) => ({
        root: doc.path === 'project.json' ? 'root' : doc.path.slice(0, -'/project.json'.length),
        name: doc.data.name,
      }));
      const projects = model.angularJson?.data.projects;
      if (isRecord(projects))
        for (const [name, project] of Object.entries(projects))
          if (isRecord(project))
            candidates.push({
              name,
              root: typeof project.root === 'string' && project.root ? project.root : 'root',
            });
      const entries = candidates
        .filter((c) => c.name === p.name && p.activeRoots?.includes(c.root))
        .map((c) => ({ ...c, included: true }));
      if (p.activeRoots.some((r) => !entries.some((e) => e.root === r))) return;
      return { source: 'resolved', entries };
    },
    test: (p, d) => {
      if (d.source !== 'resolved') return unsure('Supply active roots after applying discovery exclusions.');
      const roots = [
        ...new Set(d.entries.filter((e) => e.name === p.name && e.included).map((e) => e.root)),
      ].sort();
      if (!roots.length) return unsure('No active project root confirmed.');
      return decide(
        roots.length > 1,
        `${p.name} has ${roots.length} active root(s). ${roots.slice(0, 5).join(', ')}`,
      );
    },
  }),
  defineObservation({
    id: 'NGL-O014',
    edition,
    title: 'Plugin secondary entry is not exported or its target is missing',
    fix: 'Expose the exact subpath or point the plugin at a supported entry. Verify it from the consumer.',
    limit: 'Only plain subpath exports are supported. A missing target may need a library build.',
    policy: z.strictObject({ pkg: packageName, subpath: logicalPath }),
    data: z.strictObject({
      pkg: packageName,
      mode: z.enum(['exact', 'wildcard', 'conditional', 'custom']),
      exports: listOf(logicalPath),
      files: listOf(logicalPath),
    }),
    local: async ({ model }, p) => {
      const owners = model.manifests.filter((m) => m.name === p.pkg);
      if (owners.length !== 1) return;
      const m = owners[0]!,
        exp = m.exports;
      if (!isRecord(exp) || Object.keys(exp).some((k) => k.includes('*') || !k.startsWith('.'))) return;
      const sub = './' + p.subpath,
        target = exp[sub];
      if (target === undefined) return { pkg: p.pkg, mode: 'exact', exports: [], files: [] };
      if (
        typeof target !== 'string' ||
        !target.startsWith('./') ||
        !logicalPath.safeParse(target.slice(2)).success
      )
        return;
      const file = m.path.slice(0, -'package.json'.length) + target.slice(2);
      const parts = file.split('/');
      const leaf = parts.pop();
      const exists =
        (await model.source.exists(file)) &&
        (await model.source.list(parts.join('/'))).some((e) => e.name === leaf && e.type === 'file');
      return { pkg: p.pkg, mode: 'exact', exports: [p.subpath], files: exists ? [p.subpath] : [] };
    },
    test: (p, d) => {
      if (d.pkg !== p.pkg || d.mode !== 'exact')
        return unsure('Use the effective resolver for non-literal exports.');
      const entry = `${p.pkg}/${p.subpath}`;
      if (!d.exports.includes(p.subpath)) return decide(true, `${entry} is not exported.`);
      const present = d.files.includes(p.subpath);
      return decide(!present, `${entry} is exported. Target ${present ? 'present' : 'missing'}.`);
    },
  }),
  defineObservation({
    id: 'NGL-O023',
    edition,
    title: 'Unsupported Jest coverage argument reached the runner',
    fix: 'Check the executor-to-Jest mapping and send --coverage to this Jest CLI.',
    limit: 'Only final argument names for Jest 29.7.0. An Nx configuration key alone is insufficient.',
    policy: z.strictObject({ tool: z.literal('jest'), major: z.literal(29) }),
    data: z.strictObject({
      layer: z.enum(['final-argv', 'nx-config']),
      version: exactVersion,
      flags: listOf(token, 1),
    }),
    test: (_, d) => {
      if (
        d.layer !== 'final-argv' ||
        d.version !== '29.7.0' ||
        !d.flags.some((f) => ['coverage', 'codeCoverage'].includes(f))
      )
        return unsure('Confirm the supported runner version and final coverage arguments.');
      const invalid = d.flags.includes('codeCoverage');
      return decide(
        invalid,
        invalid ? 'Jest 29.7.0 received --codeCoverage.' : 'Jest 29.7.0 received --coverage.',
      );
    },
  }),
  defineObservation({
    id: 'NGL-O025',
    revision: '2',
    edition,
    title: 'A package manager, lookup or installation phase conflicts with the requirement',
    fix: 'Check the effective manager and the failed phase. Inspect accepted options before changing a declaration.',
    limit: 'An inferred manager or lockfile alone cannot identify what the updater read.',
    policy: z.strictObject({
      declared: manager,
      version: exactVersion,
      root: logicalPath,
      requireLookup: z.boolean(),
      install: z.strictObject({ target: packageName, version: exactVersion }).optional(),
    }),
    data: z.strictObject({
      manager,
      version: exactVersion,
      root: logicalPath,
      origin: z.enum(['reported', 'inferred']),
      lookup,
      installation: z
        .strictObject({
          role: z.enum(['application', 'temporary']),
          root: logicalPath,
          target: packageName,
          version: exactVersion,
          manager,
          managerVersion: exactVersion,
          declaration: lookup,
          options: listOf(z.enum(['modules-folder', 'no-lockfile'])),
          status: z.enum(['ok', 'error', 'cancelled', 'skipped']),
          exit: z.number().int().nonnegative(),
          diagnostic: z.enum(['none', 'syntax', 'network', 'other', 'unknown']),
        })
        .optional(),
    }),
    test: (p, d) => {
      if (d.root !== p.root || d.origin !== 'reported')
        return unsure('Confirm the tool used in this manifest directory.');
      const i = d.installation;
      if (p.install || i) {
        if (
          !p.install ||
          !i ||
          i.target !== p.install.target ||
          i.version !== p.install.version ||
          (i.role === 'application') !== (i.root === p.root) ||
          (i.role === 'application' &&
            (i.manager !== d.manager ||
              i.managerVersion !== d.version ||
              (i.declaration !== 'unobserved' && d.lookup !== 'unobserved' && i.declaration !== d.lookup)))
        )
          return unsure(
            'Match the expected installation target, manager and manifest role to their own directory.',
          );
        const phase = `${i.role} installation of ${i.target}@${i.version} with ${i.manager}@${i.managerVersion}`;
        const temporary =
          i.role === 'temporary' && i.declaration === 'absent'
            ? ' The temporary manifest lacks packageManager. This says nothing about the application manifest.'
            : '';
        if (i.status === 'error' && i.exit > 0 && i.diagnostic !== 'none') {
          const flags =
            i.diagnostic === 'syntax' && i.options.length
              ? ` Check option compatibility: ${i.options.map((o) => '--' + o).join(', ')}.`
              : '';
          return decide(
            true,
            `Failed ${phase} (exit ${i.exit}, diagnostic ${i.diagnostic}).${flags}${temporary}${d.lookup === 'unobserved' ? ' Application lookup unobserved.' : ''}`,
          );
        }
        if (i.status !== 'ok' || i.exit !== 0 || i.diagnostic !== 'none')
          return unsure('The installation was skipped, cancelled or reported inconsistent results.');
      }
      if (p.requireLookup && d.lookup === 'unobserved')
        return unsure('Supply the application lookup result separately from the temporary installation.');
      if (p.requireLookup && d.lookup === 'absent')
        return decide(true, 'Updater reports no packageManager despite a declaration at this root.');
      return decide(
        p.declared !== d.manager || p.version !== d.version,
        `Application expected ${p.declared}@${p.version}, observed ${d.manager}@${d.version}.${p.requireLookup ? '' : ' Application lookup not evaluated.'}${i ? ` The ${i.role} installation succeeded.${i.role === 'temporary' && i.declaration === 'absent' ? ' The temporary manifest lacks packageManager.' : ''}` : ' Installation not evaluated.'}`,
      );
    },
  }),
];

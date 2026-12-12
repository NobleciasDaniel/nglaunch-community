import {
  type Advisory,
  asString,
  isRecord,
  minVersion,
  NgLaunchError,
  parseJsonSafe,
  type Severity,
} from '@nglaunch/core';

export type AuditFormat = 'npm-v2' | 'npm-v1' | 'pnpm' | 'yarn-classic' | 'yarn-berry';

export interface ParsedAudit {
  format: AuditFormat;
  /** Advisories before lockfile correlation (directDependents/instances may be partial). */
  advisories: Advisory[];
  limitations: string[];
  status: 'pass' | 'partial';
}

/** Tool versions whose output was captured as fixtures (fixtures/integration/audit-*). */
export const SUPPORTED_AUDIT_FORMATS: Record<AuditFormat, string> = {
  'npm-v2': 'npm audit --json, auditReportVersion 2 (npm 7+; fixture: npm 10.9)',
  'npm-v1': 'npm audit --json legacy report with "advisories" (npm 6)',
  pnpm: 'pnpm audit --json (fixture: pnpm 10.28)',
  'yarn-classic': 'yarn audit --json NDJSON (fixture: yarn 1.22)',
  'yarn-berry': 'yarn npm audit --json --all --recursive NDJSON (fixture: yarn 4.19)',
};

export function normalizeSeverity(s: unknown): Severity {
  switch (String(s).toLowerCase()) {
    case 'critical':
      return 'critical';
    case 'high':
      return 'high';
    case 'moderate':
    case 'medium':
      return 'medium';
    case 'low':
      return 'low';
    default:
      return 'info';
  }
}

function ghsaFrom(url: string | undefined, explicit?: string): string | undefined {
  if (explicit && /^GHSA-[\w-]+$/.test(explicit)) return explicit;
  const m = url ? /GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i.exec(url) : null;
  return m ? m[0] : undefined;
}

function safeUrl(u: unknown): string | undefined {
  const s = asString(u);
  return s && /^https:\/\/[\w.-]+\//.test(s) && s.length < 500 ? s : undefined;
}

class AdvisoryMap {
  private readonly map = new Map<string, Advisory>();
  add(a: Advisory): void {
    const key = `${a.id}|${a.package}`;
    const prev = this.map.get(key);
    if (!prev) {
      this.map.set(key, a);
      return;
    }
    for (const field of ['aliases', 'paths', 'instances', 'directDependents'] as const) {
      prev[field] = [...new Set([...prev[field], ...a[field]])].sort();
    }
    if (prev.scope !== a.scope) prev.scope = prev.scope === 'prod' || a.scope === 'prod' ? 'prod' : 'unknown';
    if (!prev.fix && a.fix) prev.fix = a.fix;
  }
  values(): Advisory[] {
    return [...this.map.values()]
      .map((a) => ({ ...a, aliases: [...new Set(a.aliases)].sort(), paths: [...new Set(a.paths)].sort() }))
      .sort((x, y) => x.package.localeCompare(y.package) || x.id.localeCompare(y.id));
  }
}

function legacyAdvisory(
  adv: Record<string, unknown>,
  dev: boolean | undefined,
  pathSep = '>',
): Advisory | undefined {
  const pkg = asString(adv.module_name);
  if (!pkg) return undefined;
  const url = safeUrl(adv.url);
  const numeric = adv.id !== undefined ? String(adv.id) : undefined;
  const ghsa = ghsaFrom(url, asString(adv.github_advisory_id));
  const id = ghsa ?? (numeric ? `npm:${numeric}` : `unknown:${pkg}`);
  const findings = Array.isArray(adv.findings) ? adv.findings.filter(isRecord) : [];
  const paths = findings.flatMap((f) =>
    Array.isArray(f.paths) ? f.paths.filter((p): p is string => typeof p === 'string') : [],
  );
  const instances = findings
    .map((f) => asString(f.version))
    .filter((v): v is string => !!v)
    .map((v) => `${pkg}@${v}`);
  const cves = Array.isArray(adv.cves) ? adv.cves.filter((c): c is string => typeof c === 'string') : [];
  const a: Advisory = {
    id,
    aliases: [...(numeric ? [`npm:${numeric}`] : []), ...cves].filter((x) => x !== id),
    package: pkg,
    severity: normalizeSeverity(adv.severity),
    title: (asString(adv.title) ?? 'Untitled advisory').slice(0, 300),
    paths: paths.map((p) =>
      p
        .split(pathSep)
        .filter((s) => s !== '.')
        .join(' > '),
    ),
    instances,
    directDependents: [
      ...new Set(
        paths.map((p) => p.split(pathSep).filter((s) => s !== '.')[0]).filter((x): x is string => !!x),
      ),
    ],
    scope: dev === undefined ? 'unknown' : dev ? 'dev' : 'prod',
  };
  if (url) a.url = url;
  const vr = asString(adv.vulnerable_versions);
  if (vr) a.vulnerableRange = vr;
  const patched = asString(adv.patched_versions);
  if (patched !== undefined) {
    const available = patched !== '<0.0.0' && patched !== '';
    const min = available ? minVersion(patched) : undefined;
    a.fix = { available, package: pkg, ...(min ? { version: min } : {}) };
  }
  return a;
}

/**
 * Parses a user-supplied audit report. Never runs an audit, never contacts a registry.
 * Unknown shapes raise E_UNSUPPORTED; malformed JSON raises E_PARSE.
 */
export function parseAuditReport(text: string, label: string): ParsedAudit {
  const trimmed = text.trim();
  if (!trimmed) throw new NgLaunchError('E_PARSE', `Audit input ${label} is empty`);
  const limitations: string[] = [
    'An imported audit reflects the advisory database at the time it was produced; it is not live vulnerability assurance.',
  ];
  const out = new AdvisoryMap();

  // NDJSON (yarn)
  if (trimmed.startsWith('{') && trimmed.includes('\n') && !/^\{\s*$/m.test(trimmed.split('\n')[0]!)) {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
    let parsedAll: unknown[] | undefined;
    try {
      parsedAll = lines.map((l, i) => parseJsonSafe(l, 32, `${label}:${i + 1}`));
    } catch {
      parsedAll = undefined;
    }
    if (parsedAll?.every(isRecord)) {
      const recs = parsedAll as Record<string, unknown>[];
      if (recs.some((r) => r.type === 'auditAdvisory' || r.type === 'auditSummary')) {
        for (const r of recs) {
          if (r.type !== 'auditAdvisory' || !isRecord(r.data)) continue;
          const res = isRecord(r.data.resolution) ? r.data.resolution : {};
          const adv = isRecord(r.data.advisory) ? r.data.advisory : undefined;
          if (!adv) continue;
          const a = legacyAdvisory(adv, typeof res.dev === 'boolean' ? res.dev : undefined);
          if (a) {
            const p = asString(res.path);
            if (p) {
              a.paths = [p.split('>').join(' > ')];
              a.directDependents = [p.split('>')[0]!];
            }
            out.add(a);
          }
        }
        return { format: 'yarn-classic', advisories: out.values(), limitations, status: 'pass' };
      }
      if (recs.every((r) => typeof r.value === 'string' && isRecord(r.children))) {
        limitations.push(
          'Yarn Berry audit output has no dependency paths or fix metadata; paths come from lockfile correlation only.',
        );
        for (const r of recs) {
          const c = r.children as Record<string, unknown>;
          const pkg = r.value as string;
          const url = safeUrl(c.URL);
          const numeric = c.ID !== undefined ? String(c.ID) : undefined;
          const ghsa = ghsaFrom(url);
          const tree = Array.isArray(c['Tree Versions'])
            ? c['Tree Versions'].filter((v): v is string => typeof v === 'string')
            : [];
          const dependents = Array.isArray(c.Dependents)
            ? c.Dependents.filter((v): v is string => typeof v === 'string')
            : [];
          const a: Advisory = {
            id: ghsa ?? (numeric ? `npm:${numeric}` : `unknown:${pkg}`),
            aliases: numeric && ghsa ? [`npm:${numeric}`] : [],
            package: pkg,
            severity: normalizeSeverity(c.Severity),
            title: (asString(c.Issue) ?? 'Untitled advisory').slice(0, 300),
            paths: [],
            instances: tree.map((v) => `${pkg}@${v}`),
            directDependents: dependents
              .map((d) => d.replace(/@(workspace|npm):.*$/, ''))
              .filter((d) => d !== pkg),
            scope: 'unknown',
          };
          if (url) a.url = url;
          const vr = asString(c['Vulnerable Versions']);
          if (vr) a.vulnerableRange = vr;
          out.add(a);
        }
        return { format: 'yarn-berry', advisories: out.values(), limitations, status: 'partial' };
      }
    }
  }

  const raw = parseJsonSafe(trimmed, 64, label);
  if (!isRecord(raw)) throw new NgLaunchError('E_UNSUPPORTED', `Unrecognized audit format in ${label}`);

  if (raw.auditReportVersion === 2 && isRecord(raw.vulnerabilities)) {
    for (const [name, v] of Object.entries(raw.vulnerabilities)) {
      if (!isRecord(v)) continue;
      const nodes = Array.isArray(v.nodes) ? v.nodes.filter((n): n is string => typeof n === 'string') : [];
      const fa = v.fixAvailable;
      const fix: Advisory['fix'] =
        fa === true
          ? { available: true }
          : fa === false
            ? { available: false }
            : isRecord(fa)
              ? {
                  available: true,
                  ...(asString(fa.name) ? { package: asString(fa.name)! } : {}),
                  ...(asString(fa.version) ? { version: asString(fa.version)! } : {}),
                  ...(typeof fa.isSemVerMajor === 'boolean' ? { semverMajor: fa.isSemVerMajor } : {}),
                }
              : { available: false };
      for (const via of Array.isArray(v.via) ? v.via : []) {
        if (!isRecord(via)) continue; // string "via" entries are transitive effects, covered by the source package
        const pkg = asString(via.name) ?? name;
        if (pkg !== name) continue;
        const url = safeUrl(via.url);
        const numeric = via.source !== undefined ? String(via.source) : undefined;
        const ghsa = ghsaFrom(url);
        const a: Advisory = {
          id: ghsa ?? (numeric ? `npm:${numeric}` : `unknown:${pkg}`),
          aliases: numeric && ghsa ? [`npm:${numeric}`] : [],
          package: pkg,
          severity: normalizeSeverity(via.severity),
          title: (asString(via.title) ?? 'Untitled advisory').slice(0, 300),
          paths: nodes,
          instances: [],
          directDependents: v.isDirect === true ? [pkg] : [],
          scope: 'unknown',
          fix,
        };
        if (url) a.url = url;
        const range = asString(via.range);
        if (range) a.vulnerableRange = range;
        out.add(a);
      }
    }
    limitations.push(
      'npm audit v2 reports lockfile locations, not dependency chains; chains come from lockfile correlation.',
    );
    return { format: 'npm-v2', advisories: out.values(), limitations, status: 'pass' };
  }

  if (isRecord(raw.advisories)) {
    const format: AuditFormat =
      'muted' in raw || (isRecord(raw.metadata) && 'dependencies' in raw.metadata && !('runId' in raw))
        ? 'pnpm'
        : 'npm-v1';
    const devById = new Map<string, boolean>();
    for (const act of Array.isArray(raw.actions) ? raw.actions : []) {
      if (!isRecord(act) || !Array.isArray(act.resolves)) continue;
      for (const r of act.resolves)
        if (isRecord(r) && r.id !== undefined && typeof r.dev === 'boolean') {
          const k = String(r.id);
          devById.set(k, (devById.get(k) ?? true) && r.dev);
        }
    }
    for (const adv of Object.values(raw.advisories)) {
      if (!isRecord(adv)) continue;
      const a = legacyAdvisory(adv, devById.get(String(adv.id)));
      if (a) out.add(a);
    }
    return { format, advisories: out.values(), limitations, status: 'pass' };
  }

  if (isRecord(raw.error)) {
    throw new NgLaunchError(
      'E_UNSUPPORTED',
      `Audit report ${label} contains an error object instead of results (audit did not complete)`,
    );
  }
  throw new NgLaunchError('E_UNSUPPORTED', `Unrecognized audit format in ${label}`, {
    hint: `Supported: ${Object.values(SUPPORTED_AUDIT_FORMATS).join('; ')}`,
  });
}

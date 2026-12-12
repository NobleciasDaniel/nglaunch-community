import data from '../data/rule-data.json' with { type: 'json' };

export interface AngularVersionRow {
  angular: string;
  node: string;
  typescript: string;
  rxjs: string;
  status: 'active' | 'lts' | 'unsupported';
}

export interface AngularReleaseRow {
  major: number;
  status: 'active' | 'lts';
  released: string;
  activeEnds: string;
  ltsEnds: string;
}

export interface NxMatrixRow {
  angular: string;
  nx: string;
  recommended: string;
}

export interface LegacyBuilderRow {
  builder: string;
  kind: string;
  since: number;
  replacement: string;
  severity: 'low' | 'medium' | 'high';
  note?: string;
}

export interface RegistryMinorRow {
  minor: string;
  version: string;
  node: string | null;
  rxjs: string | null;
  zoneJs: string | null;
  typescript: string | null;
}

export interface SourceBlock {
  source: string;
  retrieved: string;
  reviewNote?: string;
  note?: string;
}

export interface RuleData {
  revision: string;
  oldestSourceRetrieved: string;
  newestSourceRetrieved: string;
  schemaVersion: string;
  license: string;
  angularVersions: SourceBlock & { rows: AngularVersionRow[] };
  angularReleases: SourceBlock & { majors: AngularReleaseRow[]; unsupportedBelowMajor: number };
  nxMatrix: SourceBlock & { rows: NxMatrixRow[] };
  legacyBuilders: SourceBlock & { builders: LegacyBuilderRow[] };
  registry: SourceBlock & { latestAngular: string | null; minors: RegistryMinorRow[] };
}

export const ruleData: RuleData = Object.freeze(data as RuleData);

export function ruleDataSources(): { name: string; url: string; retrieved: string }[] {
  return [
    {
      name: 'angular-versions',
      url: ruleData.angularVersions.source,
      retrieved: ruleData.angularVersions.retrieved,
    },
    {
      name: 'angular-releases',
      url: ruleData.angularReleases.source,
      retrieved: ruleData.angularReleases.retrieved,
    },
    { name: 'nx-angular-matrix', url: ruleData.nxMatrix.source, retrieved: ruleData.nxMatrix.retrieved },
    {
      name: 'legacy-builders',
      url: ruleData.legacyBuilders.source,
      retrieved: ruleData.legacyBuilders.retrieved,
    },
    { name: 'npm-registry', url: ruleData.registry.source, retrieved: ruleData.registry.retrieved },
  ];
}

/** Age of the oldest bundled source in whole days relative to `now`. */
export function ruleDataAgeDays(now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(ruleData.oldestSourceRetrieved)) / 86_400_000));
}

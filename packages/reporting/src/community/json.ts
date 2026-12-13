import { reportJson } from '@nglaunch/core';
/** Deterministic JSON: stable key order as constructed, 2-space indent, trailing newline, no banners. */
export function renderJson(report: unknown): string {
  return `${reportJson(report, 2)}\n`;
}

/** Removes declared volatile fields (timestamps, durations) for golden comparisons. */
export function stripVolatile<T>(report: T): T {
  return JSON.parse(
    JSON.stringify(report, (k, v) =>
      ['generatedAt', 'durationMs', 'importedAt', 'createdAt'].includes(k) ? '<volatile>' : v,
    ),
  ) as T;
}

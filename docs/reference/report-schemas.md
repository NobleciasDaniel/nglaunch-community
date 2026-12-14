# Report schemas

Every JSON report carries `schemaVersion` (currently `1.0.0`) and `reportType`. JSON Schemas
(draft 2020-12) are generated from the code into [`schemas/v1`](../../schemas/v1/) and shipped in
both packages under `schemas/`. CI fails if they drift (`npm run schemas:check`), and tests validate
real CLI output against them.

| reportType                | Produced by                                                           | Schema                              |
| ------------------------- | --------------------------------------------------------------------- | ----------------------------------- |
| `scan`                    | `doctor`, `compatibility`, `dependencies`, `config` (`--format json`) | `scan-result.schema.json`           |
| `audit`                   | `audit --format json`                                                 | `audit-report.schema.json`          |
| `migration-plan`          | `migrate --format json` (Pro)                                         | `migration-plan.schema.json`        |
| `comparison`              | `compare --format json` (Pro)                                         | `comparison-report.schema.json`     |
| `impact`                  | `impact --format json` (Pro)                                          | `impact-report.schema.json`         |
| `baseline`                | `baseline create` (Pro)                                               | `baseline.schema.json`              |
| `validation`              | `validate --format json` (Pro)                                        | `validation-result.schema.json`     |
| test expectations (input) | required suites and shards                                            | `evidence-expectations.schema.json` |
| CI provenance (input)     | artifact indexes and run context                                      | `evidence-provenance.schema.json`   |
| policy (input)            | `--policy` files                                                      | `policy.schema.json`                |

Building blocks: `finding.schema.json`, `evidence.schema.json`, `workspace-snapshot.schema.json`,
`dependency-graph.schema.json`.

## Compatibility promise

- Within `1.x`, fields are only added. Consumers must ignore unknown fields.
- Removing or changing the meaning of a field bumps the schema major (`2.0.0`) and the schema directory (`schemas/v2`).
- Baselines with a different schema major are rejected with exit 2 and a clear message.
- `fingerprint` (16 hex chars) is stable across runs for the same rule, identity and workspace-relative location; it does not depend on timestamps, absolute paths or ordering.

Version 1.1.0 adds optional `evidenceAssessment` to validation, `budgetChanges`, `rootChanges` and `requestedBaseOid` to comparison, and `graphCoverage` and `removedDependencies` to impact. An absent optional field does not prove a check passed. Aggregate counts do not include item detail. Compare both coverage values before interpreting a resolved finding.

## Other formats

- **SARIF 2.1.0** (Pro): validated against the OASIS schema in tests. URIs are relative to `%SRCROOT%`; `partialFingerprints` carry the NgLaunch fingerprint.
- **HTML** (Pro): one self-contained file, strict Content-Security-Policy, no scripts, no external resources; all repository strings are escaped.
- **Agent context** (Pro): compact JSON for AI agents with an untrusted-content notice and a cursor bound to the scan fingerprint.
- **Markdown**: for PR comments and CI job summaries.

# Optional observation checks

Use `doctor` when a question needs both a requirement and a fact.
Eight checks are available in Community. No check in this family runs by default.

1. Keep the expected project, policy, run ID and source revision in a trusted requirements file. Obtain these independently of the task output.
2. Use your own build or test process to emit a small, separate fact report. Never include source code, paths to a home directory, raw logs, arguments with values, credentials, environment values or personal identifiers. Supply final observations for the specified scope only.
3. Run the command from the workspace. Both JSON paths resolve from the current directory. MCP uses workspace-relative paths in `workspace_health` and `configuration_health`. Review the result before sharing it.

```sh
nglaunch doctor --requirements checks.json --observations facts.json --format json --fail-on low --require-complete
```

Example `checks.json` for a Jest 29.7.0 coverage task with an illustrative revision.

```json
{
  "schemaVersion": "1.0.0",
  "revision": "1111111111111111111111111111111111111111",
  "executionId": "tests-17",
  "checks": [
    {
      "ruleId": "NGL-O023",
      "project": "workspace",
      "source": "report",
      "policy": { "tool": "jest", "major": 29 }
    }
  ]
}
```

Corresponding `facts.json`

```json
{
  "schemaVersion": "1.0.0",
  "revision": "1111111111111111111111111111111111111111",
  "executionId": "tests-17",
  "observations": [
    {
      "ruleId": "NGL-O023",
      "project": "workspace",
      "complete": true,
      "data": { "layer": "final-argv", "version": "29.7.0", "flags": ["ci", "codeCoverage"] }
    }
  ]
}
```

A matching `risk` produces a finding. Send `coverage` to Jest, rerun the task and collect fresh facts. Update both context fields for the new execution. `pass` covers only that particular check. Supplying the Nx option name without knowing the final arguments yields `unknown`. This is an input comparison. NgLaunch never authenticates the producer, verifies that a checkout matches an asserted revision, runs the task or approves a deployment.

## Scope and safety

Use a full nonzero 40- or 64-digit hexadecimal revision and a distinct execution ID of up to 120 letters, digits, dots, underscores, hyphens or colons starting with a letter or digit. Use `workspace` for global scope, otherwise use a discovered project name. Give each project/rule pair one requirement and at most one fact. Use `complete: true` only after collecting the full scope. Each document must be a regular UTF-8 JSON file of at most 1 MiB with at most 16 nesting levels. Limit each execution to 64 checks. Use plain relative logical paths with forward slashes. Use `root` to denote the top-level manifest. Logical evidence names `<requirements>` and `<observations>` refer to the two input documents. JSON pointers locate the relevant rows.

Missing report or row, duplicate results, conflicting context, disabled check, incomplete producer, ambiguous scope or unsupported data yield `unknown`. Invalid requirements, unreadable paths, unknown rules, duplicate object keys, unsupported editions and unrequested rows are input errors. Keep requirements under review separately from the input producer. Use `--require-complete` to return 3 on incomplete coverage, `--fail-on low` for exit 1 on actionable findings. The usual precedence and all other checks still apply. The default command is informational.

## Supported inputs

The companion [sample data](../../packages/engine/test/observation-samples.json) has complete `policy`, failing `before` and passing `after` objects. Insert one of the latter objects under `data`. Each supplied inventory is bounded to 256 items.

| Rule     | What to supply                                                                                                                                                             | Workspace option                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| NGL-O004 | Literal reserved URL prefixes and effective media path with leading and trailing slashes. Rewrites require the resolved route.                                             | Use the actual project name. Requires explicit build output media. Optional `base` and `configuration`.            |
| NGL-O010 | Per-package runtime or development imports and declarations. Exclude local aliases, built-ins and type-only imports. Unresolved usage or shared ownership is inconclusive. | Supply `policy.imports` from an independent import inventory.                                                      |
| NGL-O011 | An exact optional npm v3 slot including version, OS, CPU and ABI.                                                                                                          | One npm v3 lockfile, top-level Rollup and an unambiguous target. Verify startup separately on the target platform. |
| NGL-O012 | Owner, selected root, dependency, manifest declarations and optional lookup outcome.                                                                                       | For declaration checks set `effectiveRoot` and `requireLookup: false`. Actual recognition requires a report.       |
| NGL-O013 | Named roots after discovery and exclusions. Candidate paths alone are inconclusive.                                                                                        | Supply `policy.activeRoots` for the named project. All must match readable declarations.                           |
| NGL-O014 | Exact export name without `./`, exported subpaths and subpaths with existing files.                                                                                        | One matching manifest with literal relative export targets. Check resolution with the real consumer separately.    |
| NGL-O023 | Jest 29.7.0 final argument names without dashes or values.                                                                                                                 | Report only.                                                                                                       |
| NGL-O025 | Declared and effective manager, exact versions, same manifest root, observed lookup.                                                                                       | Report only. Set `requireLookup` to demand the updater's actual lookup.                                            |

To use a workspace option set `source` to `workspace` and omit its report row. Omit the entire report when every row is local. Local checks use metadata and the explicit policy inputs only. Keep measured inputs in a separate report when comparing runs, since changing any policy field changes the check identity.

## Updater recognition and package installations

For NGL-O012, use `requireLookup: false` and `lookup: "unobserved"` for a declaration check only. For recognition, set `source: "report"` and `requireLookup: true`. Select the exact owner, including when dependencies are hoisted. Capture the dependency version in the owner's part of a successful package tree, even when nested. A missing version or a failed tree command is inconclusive. Hash the exact owner manifest bytes at inspection and at lookup. Use lowercase SHA-256. Set `lookup` to `absent` only for an explicit denial by the updater, `present` for positive recognition and `unobserved` otherwise.

Illustrative recognition objects for the policy and report data follow. Replace the digest and versions with independently measured values.

```json
{
  "policy": { "owner": "apps/catalog", "dependency": "rxjs", "scope": "local", "requireLookup": true },
  "data": {
    "manifests": [
      {
        "root": "apps/catalog",
        "packages": ["rxjs"],
        "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      }
    ],
    "effectiveRoot": "apps/catalog",
    "lookup": "present",
    "resolution": {
      "owner": "apps/catalog",
      "dependency": "rxjs",
      "manifestSha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "graphExit": 0,
      "installed": "7.8.2",
      "cli": "21.2.2"
    }
  }
}
```

NGL-O025 checks the application's reported manager and exact version. Set `requireLookup` to request an independent check of the application declaration. When evaluating an installation add `install` to the policy and `installation` to data. Use an opaque relative identifier for the temporary directory. Never send real temporary paths or full command arguments.

```json
{
  "policy": {
    "declared": "yarn",
    "version": "4.2.2",
    "root": "root",
    "requireLookup": true,
    "install": { "target": "@angular/cli", "version": "18.2.14" }
  },
  "data": {
    "manager": "yarn",
    "version": "4.2.2",
    "root": "root",
    "origin": "reported",
    "lookup": "present",
    "installation": {
      "role": "temporary",
      "root": "temp-1",
      "target": "@angular/cli",
      "version": "18.2.14",
      "manager": "yarn",
      "managerVersion": "4.2.2",
      "declaration": "absent",
      "options": [],
      "status": "ok",
      "exit": 0,
      "diagnostic": "none"
    }
  }
}
```

Use `application` for a same-root install or `temporary` for a different root. The child declaration uses the same three lookup values. Only `modules-folder` and `no-lockfile` option names are recorded. Report `ok`, `error`, `cancelled` or `skipped` with a final exit code. Classify the diagnostic as `none`, `syntax`, `network`, `other` or `unknown`. A temporary warning by itself establishes neither application lookup failure nor installation failure. A confirmed failed phase is actionable even when the application lookup is unobserved. A successful installation cannot substitute for a required application lookup.

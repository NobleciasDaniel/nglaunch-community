# Exit codes

| Code | Meaning                      | Typical cause                                                                                                                                                                              |
| ---- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | OK                           | Analysis finished; no threshold or policy was violated. Findings may still exist.                                                                                                          |
| 1    | Policy violation             | `--fail-on`, `compare --fail-on-new`, or a policy file (`ci`, `validate --policy`) matched findings.                                                                                       |
| 2    | Usage or configuration error | Unknown option, invalid value, missing workspace, invalid policy/config/baseline, path outside the workspace, unsupported request (`--online`), invalid Git ref, Pro command in Community. |
| 3    | Required evidence incomplete | `--require-complete` (or policy `failOn.partialCoverage/unknown/staleBaseline: "fail"`) and coverage was partial or findings had unknown status.                                           |
| 4    | Internal error               | Unexpected failure, Git failure, timeout or cancellation. Please report it (see SECURITY.md for security issues).                                                                          |

**Precedence** when several apply: 2 > 4 > 1 > 3 > 0. Usage and internal errors stop the run
before evaluation; a policy violation wins over incomplete evidence.

Without `--fail-on` or a policy, scans exit 0 even when they report findings, so that local use
never fails a shell pipeline unexpectedly.

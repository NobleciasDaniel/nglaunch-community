# Security policy

[Report a vulnerability privately on GitHub](https://github.com/NobleciasDaniel/nglaunch-community/security/advisories/new). Use the same private channel for Pro. Keep details out of public issues and payment messages. Include affected version, OS, Node version, symptoms, impact and a synthetic reproduction. Omit secrets, customer files and the commercial archive.

## Support and response

The current 1.x line is the maintenance focus. Verify patches on the latest release. No later major line or contractual end date has been announced. Assess incoming reports immediately for active exploitation, serious incidents and personal data impact. Prioritize exposure of sensitive data, unauthorized execution or writes and shipping integrity. Triage remaining defects by impact and likelihood. Preserve evidence privately, contain exposure, prepare a minimal regression test, verify corrected artifacts, coordinate disclosure and communicate affected versions and mitigations. Urgent legal clocks take priority. The published 1.0.0 targets remain acknowledgment within three business days and fixes for confirmed high-severity issues within 14 days. These targets do not delay urgent response.

## Boundaries

Read the [threat model](docs/security/threat-model.md). The local analyzer treats repository data as untrusted. A stable filesystem, trusted runtime and Git installation, private report storage and careful MCP client configuration remain essential. Do not depend on redaction as a guarantee.

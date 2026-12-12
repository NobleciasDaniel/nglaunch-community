# Security policy

## Reporting a vulnerability

[Report a vulnerability privately on GitHub](https://github.com/NobleciasDaniel/nglaunch-community/security/advisories/new).
Keep details out of public issues and Ko-fi messages.

Include the NgLaunch version (`nglaunch --version`), OS, Node version, a minimal reproduction
(synthetic files only, never real secrets) and the impact you observed. We aim to acknowledge within
3 business days and to ship fixes for confirmed high-severity issues within 14 days.

## Supported versions

| Version | Supported |
| ------- | --------- |
| 1.x     | yes       |

## Security model

NgLaunch analyzes untrusted repositories. Its guarantees and their tests are described in
[docs/security/threat-model.md](docs/security/threat-model.md). In short: no code execution, no
network, read-only, deny-listed credential files, path containment with realpath checks,
hardened Git invocation, bounded parsing and response sizes, and redaction of secrets.

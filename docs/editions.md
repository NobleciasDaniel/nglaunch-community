# Editions

The public repository builds Community. Pro is distributed separately.

| Aspect                       | Community                                                               | Pro                                                                                              |
| ---------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Binary                       | `nglaunch`                                                              | `nglaunch-pro`                                                                                   |
| Package                      | [`@nglaunch/cli`](https://www.npmjs.com/package/@nglaunch/cli)          | `@nglaunch/pro` (private tarball, never on a public registry)                                    |
| License                      | MIT                                                                     | Commercial (honor system, no keys, no DRM, no telemetry)                                         |
| Commands                     | doctor, compatibility, dependencies, config, audit, explain, rules, mcp | all Community commands + migrate, compare, impact, baseline create, validate, ci, report, studio |
| Rules                        | 41                                                                      | 59 (adds G010, G011, M001–M006, A003 and nine observation rules)                                 |
| Dependency path explanations | 1 path per package instance                                             | up to 10 paths                                                                                   |
| Audit                        | import and correlate with lockfile                                      | + root causes and remediation candidates checked against your framework (A003)                   |
| Formats                      | terminal, Markdown, JSON                                                | + HTML, SARIF 2.1.0, agent context                                                               |
| MCP tools                    | 5                                                                       | 12                                                                                               |
| Support                      | public bug reports without guaranteed replies                           | self-service, no personalized technical assistance                                               |

Pro 1.1.0 adds local review of five report types, optional CI evidence expectations, declared budget changes, commit pins and historical dependency links to Pro. The separate static HTML remains readable without a Studio installation.

Both Pro licenses are one-time purchases with all released 1.x updates while licensed. Pro Individual covers one named developer. Team covers up to ten in one organization. Neither includes personalized technical help. Earlier orders retain their accepted terms. See [pricing and conditions](https://nglaunch.dev/pricing.html).

## Isolation guarantees

- Community code never imports Pro code. `npm run isolation` checks the Community bundle's input
  graph and output for Pro sources and identifiers on every verify run.
- The Community tarball contains only its bundle, schemas, README, MIT license and third-party notices.
- Pro is a strict superset: every Community command, rule and MCP tool behaves identically in Pro.

## Why this split

Community covers what every Angular developer needs to understand a broken workspace today.
Pro covers recurring team workflows for Angular and Nx: planning multi-major
upgrades, reviewing branches, gating CI with baselines and policies, and feeding agents.

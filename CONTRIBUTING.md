# Contributing to NgLaunch Community

Thanks for helping! Contributions to the Community edition (MIT) are welcome.

## Setup

```sh
npm ci --ignore-scripts  # Node >= 22.12
npm run verify    # must pass before a pull request
```

## Ground rules

- Follow the [threat model](docs/security/threat-model.md). Never execute workspace code, contact the network from the analyzer, or read credentials.
- New rules need: a stable ID, rationale, fix, false-positive notes, sources, a synthetic fixture under `fixtures/synthetic/<name>` with `expected.json` (`mustInclude`/`mustExclude`), and a matching [rule catalog](docs/reference/rules.md) entry.
- Fixtures must be synthetic. Never commit real customer data, secrets or private source.
- Compatibility data changes go through `packages/rule-data/curated/*.json` with a source URL and retrieval date, then `npm run rule-data:update`.
- Keep output deterministic (no timestamps or absolute paths in reports).
- Code style is enforced by Biome (`npm run lint`, `npm run format`).

## Pull requests

Describe the problem, the evidence, and how you tested it. Use synthetic examples. This repository accepts contributions to Community only.

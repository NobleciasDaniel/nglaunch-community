# Benchmarks

## Performance (`npm run bench`)

`bench/perf.mjs` generates a deterministic synthetic workspace (seed 42) and runs the built bundles
in fresh processes, reporting median/p95 wall time and peak RSS. Targets from the spec: < 10 s and
< 512 MiB for 50 projects / 1,000 dependencies.

New measurements are saved by timestamp in `tmp/bench/`. The archived reference run (2026-12-11, Linux x64 container, Node 22.23.5, 10 runs each,
[`results/perf-2026-12-11.json`](results/perf-2026-12-11.json)):

| Scenario                          | Median | p95    | Peak RSS | Target |
| --------------------------------- | ------ | ------ | -------- | ------ |
| Community `doctor`                | 239 ms | 257 ms | 93 MiB   | pass   |
| Pro `doctor`                      | 260 ms | 290 ms | 96 MiB   | pass   |
| Pro `migrate --target-angular 21` | 224 ms | 241 ms | 93 MiB   | pass   |

Graceful degradation check, 300 projects / 20,000 packages, 3 runs
([`results/perf-2026-12-11-large.json`](results/perf-2026-12-11-large.json)): Community `doctor`
median 1.1 s, peak 218 MiB; Pro `doctor` 1.4 s, 229 MiB.

These are measurements on one machine; run `npm run bench` on yours. Each NgLaunch run makes zero
network calls by construction (no networking code paths).

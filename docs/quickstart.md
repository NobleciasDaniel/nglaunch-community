# Quickstart (five minutes)

## 1. Install

Install [Community from npm](https://www.npmjs.com/package/@nglaunch/cli) with Node.js 22.12 or later.

```sh
npm install --global @nglaunch/cli
nglaunch --version
```

If you use 1.0.0, keep the [supplemental Yarn notice](../NOTICE-1.0.0.md) with your copy.

### Optional offline installation from source

To create a portable package, clone the [Community repository](https://github.com/NobleciasDaniel/nglaunch-community) and run these commands in the checkout with npm 10.

```sh
npm ci --ignore-scripts
npm run build
npm run smoke
npm install --global --offline --ignore-scripts ./release/nglaunch-cli-1.0.2.tgz
nglaunch --version
```

Installing build dependencies normally needs a network connection. The installed analyzer runs offline.

## 2. Scan a workspace

```sh
cd path/to/angular-or-nx-workspace
nglaunch doctor
```

`doctor` runs every check. Narrower commands: `compatibility`, `dependencies`, `config`.
Each finding shows severity, rule id, the evidence (file and JSON pointer or lockfile entry),
a fix, a confidence level and a stable fingerprint. Add `-v` for all evidence and limitations.

## 3. Understand a finding

```sh
nglaunch explain --rule NGL-D001          # rationale, fix, false positives, sources
nglaunch dependencies --package rxjs      # why is rxjs installed, which versions, who requires them
```

## 4. Gate CI

```sh
nglaunch doctor --fail-on high            # exit 1 if any high/critical finding (medium+ confidence)
nglaunch doctor --format json -o nglaunch.json
```

Exit codes: 0 ok, 1 policy violation, 2 usage/config error, 3 required evidence incomplete
(`--require-complete`), 4 internal error. See [reference/exit-codes.md](reference/exit-codes.md).

## 5. Give your AI agent the same view

```sh
claude mcp add --transport stdio nglaunch -- nglaunch mcp --workspace "$PWD"
```

Other clients: [guides/mcp.md](guides/mcp.md).

## Try it on the demo fixture

From a source checkout:

```sh
node dist/community/bin/nglaunch.mjs doctor -w fixtures/synthetic/nx-monorepo
```

Expected outputs are committed in [examples/output](../examples/output/).

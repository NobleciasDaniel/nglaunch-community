# CLI reference

## nglaunch (Community)

```text
Usage: nglaunch [options] [command]

NgLaunch Community — local-first, evidence-driven diagnostics for Angular and Nx workspaces.
Read-only and offline by default.

Options:
  -V, --version            print the version
  -h, --help               show help

Commands:
  doctor [options]         run all workspace, compatibility, dependency and configuration checks
  compatibility [options]  check Angular/Node/TypeScript/RxJS/Nx compatibility
  config [options]         check tsconfig, angular.json/project.json, Nx plugins, Node and CI
                           declarations
  dependencies [options]   dependency and peer conflicts; with --package, explain why a package is
                           installed
  audit [options]          import an npm/pnpm/Yarn audit JSON report and correlate it with the
                           lockfile (never runs an audit)
  explain [options]        explain a rule: rationale, fix, false-positive controls and sources
  rules [options]          list all rules available in this edition
  mcp [options]            start the MCP server over stdio for a single workspace root (read-only,
                           offline)
  help [command]           display help for command

Exit codes: 0 ok · 1 policy violated · 2 usage/config error · 3 required evidence incomplete · 4 internal error

Examples:
  $ nglaunch doctor --workspace .
  $ nglaunch compatibility --format json
  $ nglaunch dependencies --package @angular/core
  $ nglaunch audit --input ./audit.json
  $ nglaunch explain --rule NGL-C002
  $ nglaunch doctor --fail-on high --format markdown --output report.md
```

### nglaunch doctor

```text
Usage: nglaunch doctor [options]

run all workspace, compatibility, dependency and configuration checks

Options:
  -w, --workspace <dir>     workspace root to analyze (read-only) (default: ".")
  -f, --format <format>     output format (choices: "terminal", "json", "markdown", default:
                            "terminal")
  -o, --output <file>       write the result to this file (atomic) instead of stdout
  -q, --quiet               print only findings and the summary line
  --no-color                disable ANSI colors (NO_COLOR is also honored)
  -v, --verbose             show all evidence, limitations and fingerprints
  --max-findings <n>        maximum findings shown in terminal/markdown output (default: "50")
  -p, --project <names...>  limit project-scoped rules to these projects
  --installed               also read installed package manifests under node_modules for key
                            packages
  --offline                 offline mode (default; NgLaunch v1.0 never uses the network)
  --online                  request network access (not available in v1.0)
  --no-config               ignore nglaunch.config.json
  --max-file-mb <n>         raise the per-file size limit for trusted inputs
  --max-graph-nodes <n>     raise the dependency graph node limit
  --fail-on <severity>      exit 1 when a finding at or above this severity exists (choices:
                            "critical", "high", "medium", "low", "info")
  --min-confidence <level>  ignore findings below this confidence for --fail-on (choices: "high",
                            "medium", "low", default: "medium")
  --require-complete        exit 3 when analysis coverage is incomplete
  --requirements <file>     required observation checks, project and expected execution context
                            (JSON)
  --observations <file>     explicit fact report for the required checks (JSON, never executed)
  -h, --help                show help
```

### nglaunch compatibility

```text
Usage: nglaunch compatibility [options]

check Angular/Node/TypeScript/RxJS/Nx compatibility

Options:
  -w, --workspace <dir>     workspace root to analyze (read-only) (default: ".")
  -f, --format <format>     output format (choices: "terminal", "json", "markdown", default:
                            "terminal")
  -o, --output <file>       write the result to this file (atomic) instead of stdout
  -q, --quiet               print only findings and the summary line
  --no-color                disable ANSI colors (NO_COLOR is also honored)
  -v, --verbose             show all evidence, limitations and fingerprints
  --max-findings <n>        maximum findings shown in terminal/markdown output (default: "50")
  -p, --project <names...>  limit project-scoped rules to these projects
  --installed               also read installed package manifests under node_modules for key
                            packages
  --offline                 offline mode (default; NgLaunch v1.0 never uses the network)
  --online                  request network access (not available in v1.0)
  --no-config               ignore nglaunch.config.json
  --max-file-mb <n>         raise the per-file size limit for trusted inputs
  --max-graph-nodes <n>     raise the dependency graph node limit
  --fail-on <severity>      exit 1 when a finding at or above this severity exists (choices:
                            "critical", "high", "medium", "low", "info")
  --min-confidence <level>  ignore findings below this confidence for --fail-on (choices: "high",
                            "medium", "low", default: "medium")
  --require-complete        exit 3 when analysis coverage is incomplete
  -h, --help                show help
```

### nglaunch dependencies

```text
Usage: nglaunch dependencies [options]

dependency and peer conflicts; with --package, explain why a package is installed

Options:
  -w, --workspace <dir>     workspace root to analyze (read-only) (default: ".")
  -f, --format <format>     output format (choices: "terminal", "json", "markdown", default:
                            "terminal")
  -o, --output <file>       write the result to this file (atomic) instead of stdout
  -q, --quiet               print only findings and the summary line
  --no-color                disable ANSI colors (NO_COLOR is also honored)
  -v, --verbose             show all evidence, limitations and fingerprints
  --max-findings <n>        maximum findings shown in terminal/markdown output (default: "50")
  -p, --project <names...>  limit project-scoped rules to these projects
  --installed               also read installed package manifests under node_modules for key
                            packages
  --offline                 offline mode (default; NgLaunch v1.0 never uses the network)
  --online                  request network access (not available in v1.0)
  --no-config               ignore nglaunch.config.json
  --max-file-mb <n>         raise the per-file size limit for trusted inputs
  --max-graph-nodes <n>     raise the dependency graph node limit
  --fail-on <severity>      exit 1 when a finding at or above this severity exists (choices:
                            "critical", "high", "medium", "low", "info")
  --min-confidence <level>  ignore findings below this confidence for --fail-on (choices: "high",
                            "medium", "low", default: "medium")
  --require-complete        exit 3 when analysis coverage is incomplete
  --package <name>          explain the dependency paths of one package
  -h, --help                show help
```

### nglaunch config

```text
Usage: nglaunch config [options]

check tsconfig, angular.json/project.json, Nx plugins, Node and CI declarations

Options:
  -w, --workspace <dir>     workspace root to analyze (read-only) (default: ".")
  -f, --format <format>     output format (choices: "terminal", "json", "markdown", default:
                            "terminal")
  -o, --output <file>       write the result to this file (atomic) instead of stdout
  -q, --quiet               print only findings and the summary line
  --no-color                disable ANSI colors (NO_COLOR is also honored)
  -v, --verbose             show all evidence, limitations and fingerprints
  --max-findings <n>        maximum findings shown in terminal/markdown output (default: "50")
  -p, --project <names...>  limit project-scoped rules to these projects
  --installed               also read installed package manifests under node_modules for key
                            packages
  --offline                 offline mode (default; NgLaunch v1.0 never uses the network)
  --online                  request network access (not available in v1.0)
  --no-config               ignore nglaunch.config.json
  --max-file-mb <n>         raise the per-file size limit for trusted inputs
  --max-graph-nodes <n>     raise the dependency graph node limit
  --fail-on <severity>      exit 1 when a finding at or above this severity exists (choices:
                            "critical", "high", "medium", "low", "info")
  --min-confidence <level>  ignore findings below this confidence for --fail-on (choices: "high",
                            "medium", "low", default: "medium")
  --require-complete        exit 3 when analysis coverage is incomplete
  -h, --help                show help
```

### nglaunch audit

```text
Usage: nglaunch audit [options]

import an npm/pnpm/Yarn audit JSON report and correlate it with the lockfile (never runs an audit)

Options:
  -w, --workspace <dir>      workspace root to analyze (read-only) (default: ".")
  -f, --format <format>      output format (choices: "terminal", "json", default: "terminal")
  -o, --output <file>        write the result to this file (atomic) instead of stdout
  -q, --quiet                print only findings and the summary line
  --no-color                 disable ANSI colors (NO_COLOR is also honored)
  -v, --verbose              show all evidence, limitations and fingerprints
  --max-findings <n>         maximum findings shown in terminal/markdown output (default: "50")
  -p, --project <names...>   limit project-scoped rules to these projects
  --installed                also read installed package manifests under node_modules for key
                             packages
  --offline                  offline mode (default; NgLaunch v1.0 never uses the network)
  --online                   request network access (not available in v1.0)
  --no-config                ignore nglaunch.config.json
  --max-file-mb <n>          raise the per-file size limit for trusted inputs
  --max-graph-nodes <n>      raise the dependency graph node limit
  --fail-on <severity>       exit 1 when a finding at or above this severity exists (choices:
                             "critical", "high", "medium", "low", "info")
  --min-confidence <level>   ignore findings below this confidence for --fail-on (choices: "high",
                             "medium", "low", default: "medium")
  --require-complete         exit 3 when analysis coverage is incomplete
  -i, --input <file>         audit JSON produced by npm/pnpm/yarn audit --json
  --audit-date <YYYY-MM-DD>  date the audit was produced (default: file modification time)
  -h, --help                 show help
```

### nglaunch explain

```text
Usage: nglaunch explain [options]

explain a rule: rationale, fix, false-positive controls and sources

Options:
  -r, --rule <id>        rule id, e.g. NGL-C002
  -f, --format <format>  output format (choices: "terminal", "json", default: "terminal")
  -h, --help             show help
```

### nglaunch rules

```text
Usage: nglaunch rules [options]

list all rules available in this edition

Options:
  -f, --format <format>  output format (choices: "terminal", "json", default: "terminal")
  -h, --help             show help
```

### nglaunch mcp

```text
Usage: nglaunch mcp [options]

start the MCP server over stdio for a single workspace root (read-only, offline)

Options:
  -w, --workspace <dir>  workspace root the server may read (required; never inferred from the
                         client)
  --max-response-kb <n>  maximum tool response size in KiB (default: "256")
  --tool-timeout-ms <n>  per-tool timeout in milliseconds (default: "60000")
  -h, --help             show help
```

## Exit codes

See [exit-codes.md](exit-codes.md).

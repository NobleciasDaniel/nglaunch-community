# CI integration

NgLaunch needs no network, no secrets and no `npm install` of your project. It only reads files in
the checkout.

## GitHub Actions (Community)

Pin the CLI version in CI for repeatable checks. If you use 1.0.0, keep the [supplemental notice](../../NOTICE-1.0.0.md) with it. For environments without registry access,
build Community using the [quickstart](../quickstart.md) and install the verified tarball with `--offline --ignore-scripts`.

```yaml
name: nglaunch
on: [pull_request]
permissions:
  contents: read
jobs:
  nglaunch:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7 # pin to a commit SHA in your repository
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: npm install --global --ignore-scripts @nglaunch/cli@1.2.0
      - run: nglaunch doctor --format markdown >> "$GITHUB_STEP_SUMMARY"
      - run: nglaunch doctor --fail-on high
```

See [exit codes](../reference/exit-codes.md) for the failure thresholds.

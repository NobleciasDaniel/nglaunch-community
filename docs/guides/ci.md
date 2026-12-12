# CI integration

NgLaunch needs no network, no secrets and no `npm install` of your project. It only reads files in
the checkout.

## GitHub Actions (Community)

Build the Community tarball using the [quickstart](../quickstart.md) and make it available
to CI at `vendor/nglaunch-cli-1.0.0.tgz`. Verify its checksum before installing.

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
      - run: npm install --global --offline --ignore-scripts ./vendor/nglaunch-cli-1.0.0.tgz
      - run: nglaunch doctor --format markdown >> "$GITHUB_STEP_SUMMARY"
      - run: nglaunch doctor --fail-on high
```

See [exit codes](../reference/exit-codes.md) for the failure thresholds.

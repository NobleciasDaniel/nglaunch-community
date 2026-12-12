# Install, upgrade, uninstall

## Requirements

- Node.js >= 22.12 (LTS). Windows, macOS and Linux.
- Nothing else. The packages bundle all their dependencies and install with zero transitive dependencies.

## Install

Follow the [source quickstart](../quickstart.md) while npm publication is pending.

## Upgrade

Install the new tarball (or version) over the old one. Reports keep `schemaVersion` `1.x` within
v1; baselines created by any 1.x version remain valid.

## Uninstall

```sh
npm uninstall --global @nglaunch/cli
```

NgLaunch keeps no cache, configuration or state outside your explicit `--output` files.

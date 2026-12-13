# subquo

subquo shows how much quota remains on the AI coding accounts you name on this machine.
It saves one local snapshot so you can check the last report without contacting a provider.
Each limit has its own percentage and reset time.
You decide which account to use.

## Before you begin

- Install Node.js with npm on macOS with Apple silicon or on Linux x64 with glibc.
- Sign in with the vendor tool for each account you want to measure.

## Install

1. Run `npm install -g @avi2dg/subquo`.
1. Run `subquo --help` to see the commands.

npm installs the binary for your platform.
You do not need to install Bun.

## Check your quota

1. [Set up an account](docs/accounts.md) for each login you want to measure.
1. Run `subquo refresh` to request usage and save the snapshot.
1. Run `subquo read` to see which measurements are current.
1. Compare the first report with the vendor tool before relying on it.

Use `subquo read --json` to get the report as published.
A saved `fresh` status describes the time of publication.
Check that `observedAt <= now < validUntil` before using a measurement.

## Where things are

| Path | What it holds |
| --- | --- |
| `~/.config/subquo/accounts.toml` | Your private account list |
| `~/.local/state/subquo/snapshot.json` | The last complete snapshot |
| `$XDG_STATE_HOME/subquo/snapshot.json` | The snapshot location when `XDG_STATE_HOME` is an absolute path |
| [tests/](tests/) | Tests for CI to run with `bun run test` |

## Related topics

- [Build from source or restore the installed command](docs/switch.md)
- [Renew an expired login](docs/accounts.md#renew-an-expired-login)
- [Provider quota examples](docs/provider-examples.md)
- [Troubleshooting](docs/accounts.md#troubleshooting)
- [The subquo target architecture](docs/architecture.md)

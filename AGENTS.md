# Project agent memory

Start with [README.md](README.md) for the commands and file locations.

## Before editing

- Check [VISION.md](VISION.md) before changing scope.
- Read [the snapshot contract](docs/architecture.md#the-snapshot-contract) before changing a reader or writer.
- Check [account identity and renewal](docs/architecture.md#account-identity-and-renewal) before changing login selection.
- Follow [provider data and privacy](docs/architecture.md#provider-data-and-privacy) for fixtures, diagnostics and requests.

## Verification

- Use [the acceptance examples](docs/architecture.md#acceptance-examples) to choose independent test oracles.
- Run `bun run lint` and `bun run typecheck` before a pull request.
- Leave `bun run test` to CI.

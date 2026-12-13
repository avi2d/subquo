---
kind: how-to
---
# Switch to a local build

Try a build against your existing account list without replacing the snapshot your readers use.
Keep the installed command available until you have checked the new report.

## Before you begin

- Install the Bun version in [.bun-version](../.bun-version).
- Use a full Git checkout so the build can read the release history.
- Record the command and environment your scheduler and readers use.
- Check your [account list](accounts.md) for unknown fields, duplicate labels and paths with relative components.
- Wait for any login renewal to finish.

## Build from source

1. From the repository root, run `bun install --frozen-lockfile`.
1. Run `bun run build`.
1. Run `dist/subquo --help` to check the binary.

## Compare the reports

1. From the build directory, run `dist/subquo read` to check the existing snapshot.
1. Pause scheduled collection to avoid sending two sets of requests.
1. Run this block to request usage once and save the report in a temporary directory.

   ```sh
   (
     set -eu
     preview=$(mktemp -d)
     case "$preview" in /*) ;; *) exit 1 ;; esac
     trap 'rm -rf "$preview"' EXIT
     export XDG_STATE_HOME="$preview"
     dist/subquo refresh
     dist/subquo read
     dist/subquo read --json
   )
   ```

1. Compare each account, limit and reset time with the vendor report.
1. If a limit is missing or differs, resume the installed collector and investigate before switching.

The temporary directory isolates the snapshot and the writer lock.
Do not start a renewal during the comparison.
The shell removes the temporary report when the block finishes.

Compare the [previous output](images/cli-before.png) with the [local build output](images/cli-after.png) for the same stale measurement.
The `Observed at` line shows when the collector measured the quota, not when it saved the snapshot.

## Switch the commands

1. Point the scheduler and readers at the absolute path to the new `dist/subquo`.
1. Keep the existing home and state directories for both commands.
1. Run `dist/subquo refresh` without the temporary directory.
1. Run `dist/subquo read` and check the publication time and account statuses.
1. Check that each reader accepts the new report before resuming the schedule.

## Restore the installed command

1. Pause collection and wait for any active writer to finish.
1. Restore the saved commands and environment for the collector and readers.
1. Run the restored collector once.
1. Check the publication time and the account list with the restored reader.
1. Resume scheduled collection.

## Related topics

- [Troubleshooting](accounts.md#troubleshooting)
- [The snapshot contract](architecture.md#the-snapshot-contract)

---
kind: explanation
---
# The quota snapshot design

subquo splits collecting quota from reading it, so a tool that picks an account reads one local file and never waits on a vendor.
The commands read without another quota reader, so the staged switch can retire those readers later.
The time limits below are targets, not measurements on a live provider.

## Commands

`subquo refresh` reads every account the account list names and writes a new snapshot.
A scheduler the machine already has runs it, every 60 seconds to start.
It reads accounts side by side under a concurrency cap.
Each account has a 5 second limit, and the whole refresh has a 10 second limit, so one slow vendor times out alone.
It replaces the snapshot file whole, so a killed refresh never leaves half a file.
When another refresh holds the lock, it skips its turn instead of queueing.
A collector that meets a rate limit gives that account the safe code without a retry in the same pass.
Each collector sends the account's own saved login only to that vendor's usage address and forgets it after the read.

`subquo read --json` prints the last complete snapshot.
It never contacts the network, waits on a lock or triggers a refresh.
Its deadline is one second, with 200 milliseconds as the normal target.
`subquo read` shows the same snapshot as text and checks quota freshness again when it prints.

## The account list

Each machine keeps a private account list that names every paid account, its provider and where its saved login lives.
It holds places, never secrets, and it never leaves the machine.
A named account whose login is missing shows as login needed, and subquo never reads another account's login in its place.
Two logins of one subscription count once only when the vendor's identity proves it, never from an email, a label or a matching token.

## The snapshot

The JSON snapshot holds a `version` of `subquo.v1`, a `writtenAt` time, and an array of `accounts`.
Each account has a unique `id`, a `provider`, and an `observation`.
An enrolled account that cannot be read stays in the snapshot with its reason.

| Observation `status` | What it holds | What a reader may do with it |
| --- | --- | --- |
| `fresh` | `observedAt`, `validUntil`, `source`, and at least one window | treat a current reading with known values as evidence for a pick, not as permission |
| `stale` | `observedAt`, `source`, the last observed windows, and a safe `code` or `null` | show it with `observedAt`, never pick from it |
| `unavailable` | a safe `code`: `timeout`, `rate_limited`, `auth_required`, or `auth_unverified` | claim no capacity |

The two auth codes mean login needed and login unchecked, respectively.
A stale reading without a failed refresh has a `null` code.
A window holds `id`, `scope`, `percentLeft`, and `resetsAt`.
A measured percent is a finite number from 0 to 100.
An unknown percent or reset is `null`.
When Claude or Codex returns quota without an account-wide five-hour window, subquo marks that window with `status: "not_returned"`.
Both values are `null` because the reply does not say whether the limit applies.
Such a window is a disclosed unknown, so it does not block a pick.
Older snapshots can omit the window entirely, which also leaves its quota unknown.
A window with a malformed absolute reset keeps its measured percent and reads its reset as `null`.
A malformed reset is a value of the wrong type or a string that is not a date.
A valid absolute reset wins, and a valid relative reset from the same window is next.
A missing or `null` reset also reads as `null`.
A reset time is never filled in from a login's expiry or a plan's name.
Times are UTC strings with millisecond precision, such as `2030-01-01T00:00:00.000Z`.

A Claude account with a known sign-in expiry within the next seven days has a `loginEndsInDays` field.
It counts days from `writtenAt`, rounded up.
A sign-in that ended at or before `writtenAt` has `loginEndsInDays` of `0`, and its quota observation stays as read.
The collector uses the saved refresh-token expiry, not the shorter access-token expiry.
A usable expiry is a whole number of epoch milliseconds from 2020-01-01 UTC to the last date JavaScript can hold.
A value in seconds is never read as a 1970 date.
If subquo parses the saved login but its refresh-token expiry is missing or unusable, `loginEndsInDays` is `null`.
If the login is missing or cannot be parsed, or the vendor answers that it needs a new sign-in, the account has no `loginEndsInDays` field.
Its observation already shows that state.
A countdown is not proof that the sign-in still works.

The deadline is the earlier of 120 seconds after `observedAt` and the first known window reset.
At the deadline, the reading becomes stale.
Recheck the reading's age at the time of use, even if the file marks it `fresh`.
The pick helper rejects unknown percentages and resets in the windows the vendor returned.
It also rejects a reading whose only window is marked `not_returned`.
After a reset, subquo waits for a new reading rather than assuming the window is full again.

The account ID comes from the private account list.
Window IDs and scopes are labels the reader assigns, not text taken from vendor replies.
These labels use 1 to 64 lowercase letters, digits, hyphens, or underscores and start with a letter or digit.
The snapshot codec drops fields not in the schema and returns `InvalidSnapshot` without the input if validation fails.
See the [fresh sample](../tests/fixtures/snapshots/fresh.json) and the [sample with missing readings](../tests/fixtures/snapshots/incomplete.json).

## Headroom is the smallest limit

An account's usable headroom is the smallest of the limits that apply to a job, never their sum.
With 40% left in a five-hour window and 12% left in a weekly window, the headroom is 12%.
A window that covers only one kind of work, such as code review, does not limit other jobs.
A limit with an unknown value leaves the headroom unknown.
A five-hour window marked `not_returned` is not a limit the vendor reported, so the headroom comes from the windows the reply did return.
A Claude model limit whose model subquo cannot name makes the account read as login unchecked, so the limit is never dropped.

## Logins

Each vendor's own tool signs in, saves the login and renews it.
A collector reads only the login named for that account or the usage entry matched to it.
subquo never writes a login, because two programs rewriting one login at once can sign out a running worker.
The separate renewal command asks the vendor to renew an expired login only when you confirm that the account is idle.
An idle account whose short pass expired reads as login unchecked, which is not proof of a sign-out.
An account whose renewal fails reads as login needed, and only its owner signing in again clears it.

## Secrets

Output holds only listed fields and safe error codes, never a vendor's response body.
No token reaches standard output, standard error, the snapshot, diagnostics, process arguments or test files.
No login path, account name or machine name goes into a file, a fixture or a log.
The checks kit's [private pack](https://github.com/avi2d/checks/blob/main/docs/gates/checks-secrets.md#the-private-pack) lists the account names and machine names.
Its secrets gate fails a commit that adds one of them, also inside a login path.
Tests plant fake tokens and check that no success or failure path prints them.

## Reused code

Other MIT-licensed quota readers already parse these vendors' responses.
ccstatusline selects a named Claude login and parses its usage replies.
opencode-quota holds small OpenCode Go and Codex parsing functions.
CodexBar serves as a cross-check of response shapes and account boundaries.
subquo copies only small parts, keeps their licence notices and names the source in the commit.

## Open questions

The design sources leave these open:

- How long an ordinary Claude sign-in lives, since Anthropic does not publish the length.
- Whether the replies to a long-lived Claude token carry usage, which would let subquo read without the ordinary sign-in.
- Whether macOS asks for permission the first time subquo reads a login from the Keychain.
- Whether OpenCode Go still issues a pasted key, and which login store an owner's Go account uses.
- How long the Claude, ChatGPT and OpenCode usage addresses keep their response shapes, since none of them is a published contract.
- Which refresh interval the vendors' rate limits allow, after measuring them.
- Whether the repository stays named subquo, since the design reports call the tool subscription-quota.

## Related topics

- [Vision](../VISION.md)
- [Run subquo beside your quota tools](shadow-run.md)

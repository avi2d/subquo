---
kind: explanation
---
# The subquo target architecture

How can a reader trust a quota report when providers are slow, logins change and some limits are unknown?
A collector publishes one complete local snapshot.
A reader checks each measurement against the clock without contacting the collector or the provider.
The snapshot records evidence, not a decision to run a job.

## The boundary between collection and reading

A single TypeScript CLI runs on Bun.
Each invocation does one job and exits.
The machine's scheduler owns the refresh interval.
The only network requests the collector makes are usage requests to the enrolled providers.
It never connects to another machine to collect, distribute or merge snapshots.
An account ID is unique within one local list, not across machines.
An external reader must track the origin of each snapshot separately.
The snapshot contains no machine name, global account key or job recommendation.

| Command | Inputs | Observable result |
| --- | --- | --- |
| `subquo refresh` | Private account list and named logins | Publishes one snapshot or leaves the last complete file intact |
| `subquo read --json` | Snapshot only | Prints the validated snapshot as written, including its original timestamps |
| `subquo read` | Snapshot and current time | Shows each account's current status, measurements and reasons for missing data |
| `subquo refresh --renew-idle <id>` | One explicitly named idle account | Asks the vendor tool to renew an expired login without collecting quota |

A refresh exits successfully after publishing, even if some accounts have no measurement.
A refresh that finds the writer lock held also exits successfully, without starting work.
Consumers check measurement timestamps rather than inferring freshness from the exit code.
An invalid account list or a failed publication returns a nonzero exit code.
A missing, invalid or unsupported snapshot makes either read fail without printing partial data or starting a refresh.
Diagnostics go to standard error and contain only safe messages.

## Responsibilities and dependencies

The domain defines the meaning of measurements independently of their source.
Application operations call the domain and request only the external capabilities they need.
The CLI supplies the concrete implementations and translates results into output and exit codes.

| Owner | Responsibility | Must not depend on |
| --- | --- | --- |
| Domain | Window identity, validity, freshness and the versioned snapshot schema | Provider formats, files, network or process state |
| Account resolver | Validate enrollment and select one login source for both collection and renewal | Default login discovery |
| Provider adapter | Decode a login and usage reply into measurements or a typed failure | Snapshot storage, CLI output or other providers |
| Application | Coordinate reads, collection, deadlines, publication and explicit renewal | Vendor response fields or concrete system calls |
| System adapters | Supply the clock, private storage, locks, HTTP, Keychain and child processes | Account selection and quota policy |
| CLI | Parse commands, supply dependencies and render safe results | Credential contents and raw responses |

Effect supplies scoped resources, cancellation, typed failures and a controllable clock.
External data enters through a runtime schema that also defines its TypeScript type.
The domain takes time as an input rather than reading the system clock.
The read operation needs only snapshot access and a clock.
It has no capability to load a login, open a network connection or acquire the writer lock.

## Account identity and renewal

The private TOML list at `~/.config/subquo/accounts.toml` has file mode `0600`.
An absolute `XDG_STATE_HOME` places the snapshot at `$XDG_STATE_HOME/subquo/snapshot.json`.
Otherwise the snapshot lives at `~/.local/state/subquo/snapshot.json`.
Each entry names a unique local `id`, a `provider` and an explicit `login` locator.
The locator identifies a file or a specific Keychain item, never a secret.
Reject duplicate IDs, unknown configuration fields and ambiguous locators before contacting any provider.
A missing login affects only its named account.

The resolver returns one typed selection that binds the account, login format, source and supported operations.
Collection and renewal use the same selection rule.

| Source | Measurement | Explicit renewal |
| --- | --- | --- |
| Claude Code file on Linux or a named Keychain item on macOS | Claude usage API | Claude Code with the selected configuration |
| Native Codex file | Codex usage API with the selected account | Codex with the selected account directory |
| Pi Codex entry | Codex usage API with the Pi account | Unsupported |
| OpenCode Go key | OpenCode Go usage API | Unsupported |

A malformed entry cannot trigger a fallback to another login.
A file containing both Pi and native Codex entries has no unambiguous selection.
Return `auth_unverified` for that account without starting a request or vendor process.
Never infer a shared subscription from matching labels, emails or credentials.

The owner confirms that the selected account is idle by explicitly invoking the renewal command for its ID.
Only an expired, renewable login permits a vendor process to start.
An unsupported source cannot delegate renewal to a different tool.
Collection and renewal share one nonblocking writer lock.
A competing renewal reports that the writer is busy and exits unsuccessfully.
This can skip a collection cycle for unrelated accounts, but two aliases cannot bypass the lock.
Never interrupt a vendor credential write to satisfy a collection deadline.
Report `renewed` only after the tool confirms success and a second read of the same source confirms a current login.
A successful process exit alone proves nothing about renewal.
A current login returns `not_needed` and an unsupported source returns `not_supported` without starting a process.
Both are successful no-ops.
A rejected or unverifiable renewal returns `auth_required` or `auth_unverified` and exits unsuccessfully.

## Provider data and privacy

Claude, Codex and OpenCode Go each own a mapping from recognized provider fields to internal limits.
The mapping distinguishes account-wide limits from model and code review limits.
An adapter assigns window IDs and scopes from known meanings, never by sanitizing vendor text.
A provider name cannot become the reserved account-wide scope `all`.
A limit with an unknown scope or a duplicate identity invalidates the account reading rather than disappearing from it.
An unrelated metadata field does not invalidate a measurement.

Send a credential only to the selected provider's approved usage address and reject redirects.
Do not retry a rate-limited account during the same refresh.
Keep credentials and raw bodies inside the adapter for the duration of the request.
Never put them in process arguments, logs, diagnostics, test fixtures or the snapshot.
Login locations and vendor account identifiers stay private.
Tests use synthetic inputs and check both permitted fields and unexpected fields for disclosure.

Internal failures distinguish login, transport and decoding errors without carrying raw input.
The public observation codes are `timeout`, `rate_limited`, `auth_required` and `auth_unverified`.
A missing login or confirmed sign-out requires sign-in.
An expired access token alone does not prove sign-out.
An ambiguous or unrecognized reply cannot establish capacity.

## The snapshot contract

The local JSON document has `version`, `writtenAt` and `accounts`.
The compatibility target is `subquo.v1`.
Validate existing version-one examples and reader behavior before claiming compatibility.
An incompatible change requires a distinct version rather than a silent reinterpretation.
Each enrolled account appears once with its local `id`, `provider` and one `observation`.
Only Claude can have the optional `loginEndsInDays` notice.
A known refresh-token expiry within seven days gives the days remaining at publication, rounded up and bounded below by zero.
An unreadable expiry on a parsed login gives `null`.
Omit the notice for a missing or rejected login or a later expiry.
The notice never establishes quota or authorizes renewal.

| Status | Required evidence | Meaning |
| --- | --- | --- |
| `fresh` | `observedAt`, `validUntil`, `source` and nonempty `windows` | Current at publication, not necessarily complete or current at use |
| `stale` | Original `observedAt`, `source`, `windows` and a safe `code` or `null` | Display with the observation time, never use as capacity |
| `unavailable` | Safe `code` only | No measurement to display |

A window has a unique `id` within its account, a `scope`, `percentLeft` and `resetsAt`.
Account IDs, window IDs and scopes contain 1 to 64 lowercase letters, digits, hyphens or underscores and start with a letter or digit.
The measurement source is `provider`.
A measured percentage is finite and between 0 and 100 inclusive.
Unknown values are `null`, never zero or 100 by default.
An absent shared five-hour limit in a successful Claude or Codex reply has `status: "not_returned"` and two null values.
This marker is not a measured limit and supplies no evidence on its own.
It does not invalidate a measured weekly window or prove that a five-hour limit does not apply.
A returned limit with an unknown percentage or reset cannot establish usable quota.

Timestamps use UTC with millisecond precision.
Reject impossible calendar dates before normalization.
Prefer a valid absolute reset, then a valid relative delay from the same window and measurement time.
If neither provides a reset, keep the measured percentage and report an unknown reset.

The deadline is the earlier of the first known reset and 120 seconds after observation.
A measurement is current only when `observedAt <= now < validUntil`.
Reject observations later than `writtenAt`, inconsistent deadlines and duplicate IDs.
If the local clock falls behind `observedAt`, treat the measurement as stale without changing the saved snapshot.
The JSON reader preserves the publication status, so consumers must check time again before use.
The text reader performs that check itself.
Neither reader infers a full window from a reset.

## Publication and failure isolation

One writer holds a nonblocking local lock across collection and publication.
At most eight accounts run concurrently.
Each account gets at most five seconds within a ten-second refresh budget.
The budget includes list loading and publication, so collection must leave time for the final write.
Accounts that cannot start within the collection budget receive `timeout`.
A provider failure cannot cancel another account's measurement.

A failed account measurement produces `unavailable` for that account.
The public snapshot contains no vendor identity that could prove continuity after a login change.
Copying a measurement by local ID alone could attribute quota to a different subscription.
Readers still accept a stale measurement with a failure code from a compatible snapshot.
Never carry a removed account into the next snapshot.

Validate the complete snapshot before publishing it.
Write a temporary file with mode `0600` in a private directory on the same filesystem and atomically replace the destination.
A reader sees the old document or the new one, never a partial write.
The read budget is one second from invocation through output, with 200 milliseconds as the normal target.
Measure command budgets through the executable, not just the provider calls.

## Acceptance examples

The examples below define expected outcomes independently of the implementation.
Each test names the incorrect behavior it rejects.
The commit message names the independent source of the expected result.

| Input or event | Required observation |
| --- | --- |
| 40% left in five hours and 12% left for the week | Two separate windows, never a sum or an account recommendation |
| Measurement at 12:00 UTC with a reset at 12:01 UTC | Current just before 12:01 and stale exactly at 12:01 |
| 25% used with a reset on February 31 and no fallback | 75% left, unknown reset and no evidence of usable quota |
| 75% shared quota and an exhausted limit with no identifiable scope | No apparently complete reading containing only the 75% |
| A model label containing a synthetic marker or the word `all` | No marker in any output and no invented shared limit |
| Pi and native Codex logins in one file | Both operations return `auth_unverified` without a network request or vendor process |
| A vendor tool exits successfully without changing the expired login | Renewal does not report success |
| A renewal holds the writer lock | Refresh skips collection and a reader still sees the complete snapshot |
| Two isolated installations use the same local account ID | Each reads only its own snapshot and neither publishes a machine identifier |
| A provider returns HTTP 429 while another succeeds | One request to the limited provider and a measurement for the other account |
| A measurement succeeds and the next request times out | The next publication reports `unavailable` with `timeout` and no old windows |
| A local ID is reassigned before a failed collection | No measurement from the old subscription appears under the new one |
| Invalid configuration after successful publication | No provider request and no change to the saved file |
| A writer stops during publication | A separate reader obtains a whole validated snapshot |
| The account list disappears after a successful refresh | Both read commands still work without contacting a provider |

Use deterministic clocks for boundary cases and isolated processes for file, lock, timeout and vendor-tool behavior.
Run the same input through collection, the saved file and both read commands.
Check the file independently of the production decoder so matching writer and reader mistakes cannot hide each other.
Use direct TypeScript checks and Bun tests for domain rules, provider contracts and end-to-end behavior.
No shared checks package or mutation runner is required.
Keep live provider access out of automated tests.
Before claiming support for a provider, compare the adapter's interpretation with a vendor tool or documented example.
Record field meanings and synthetic worked examples, never private responses.
Treat undocumented response formats, Keychain permissions and sustainable refresh rates as unverified until measured.

## Related topics

- [Vision](../VISION.md)

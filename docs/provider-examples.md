---
kind: reference
---
# Provider quota examples

These public examples show how subquo translates usage fields into quota windows.

## Codex

The [Codex client example](https://github.com/openai/codex/blob/405de5bd73a459e005c330a20a3fee576d0ad1bc/codex-rs/backend-client/src/client.rs#L979-L1010) gives each window its own duration, usage and reset.
The [client conversion](https://github.com/openai/codex/blob/405de5bd73a459e005c330a20a3fee576d0ad1bc/codex-rs/backend-client/src/client.rs#L833-L845) reads `limit_window_seconds` as seconds and `reset_at` as a Unix timestamp.

| Input | Result for the shared windows alone |
| --- | --- |
| 42% used over 300 seconds, reset at 123 | `window-300s`, 58% left, reset at `1970-01-01T00:02:03.000Z` |
| 84% used over 3,600 seconds, reset at 456 | `window-3600s`, 16% left, reset at `1970-01-01T00:07:36.000Z` |

The full example includes a third limit with the identifier `codex_other`.
subquo cannot identify that scope, so it reports `auth_unverified` instead of publishing just the two shared windows.

## OpenCode Go

The [OpenCode example](https://github.com/anomalyco/opencode/blob/e63e5a4b3f7fc50141c86d60fd38583e6d7026c5/packages/core/test/usage-limits.test.ts#L52-L56) gives rolling, weekly and monthly usage of 42%, 18% and 100%.
The [usage meter](https://github.com/anomalyco/opencode/blob/e63e5a4b3f7fc50141c86d60fd38583e6d7026c5/packages/app/src/usage/go-meter.tsx#L65-L71) displays `percent` as the amount used.
That leaves 58%, 82% and 0% respectively.
The rolling window has no duration in this reply, so its ID is `rolling`, not `five-hour`.

[OpenCode blocks requests while any window is limited](https://github.com/anomalyco/opencode/blob/e63e5a4b3f7fc50141c86d60fd38583e6d7026c5/packages/app/src/usage/limits.ts#L139-L148).
A window with `status: "rate-limited"` and 42% used gives conflicting evidence.
subquo reports `auth_unverified` rather than 58% left.

## Limits of the comparison

These examples establish field meanings, not live access.
The [OpenCode client](https://github.com/anomalyco/opencode/blob/e63e5a4b3f7fc50141c86d60fd38583e6d7026c5/packages/core/src/usage-limits.ts#L170-L190) sends a workspace header alongside the bearer token.
subquo sends only the enrolled Go key for authentication.
Whether a given subscription accepts that request needs a live comparison.
Claude usage fields, Keychain access and vendor renewal also need independent checks on the target installation.

## Related topics

- [Set up an account](accounts.md)
- [The snapshot contract](architecture.md#the-snapshot-contract)

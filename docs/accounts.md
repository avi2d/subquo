---
kind: how-to
---
# Set up an account

Use a private account list to choose which logins subquo can read on this machine.

## Add a login

1. Run `mkdir -p ~/.config/subquo` to create the directory if needed.
1. Run `touch ~/.config/subquo/accounts.toml` to create the list without replacing existing entries.
1. Run `chmod 600 ~/.config/subquo/accounts.toml` to restrict access to your user.
1. Add one entry per account using the example below.
1. Replace `<absolute-directory>` with the full directory path, starting with `/`.
1. Choose the provider and login fields for your vendor tool.

```toml
[[accounts]]
id = "example"
provider = "codex"
login = { store = "file", path = "<absolute-directory>/auth.json" }
```

Choose a unique local label for each `id`.
Use 1 to 64 lowercase letters, digits, hyphens or underscores, starting with a letter or digit.
Keep tokens out of the list.
The snapshot includes the label, so avoid personal details.

| Provider | What to put in `login` |
| --- | --- |
| `codex` | Name the native Codex `auth.json` or the Pi `auth.json` with an `openai-codex` entry. A file with both formats gives `auth_unverified`. |
| `claude` on Linux | Name the Claude Code file ending in `.credentials.json`. |
| `claude` on macOS | Set `store` to `macos-keychain`. Supply the absolute `config_dir` and the matching Keychain `service` instead of `path`. |
| `opencode-go` | Name the file ending in `opencode/auth.json` that contains the Go key. |

## Renew an expired login

1. Confirm that the account is idle.
1. Run `dist/subquo refresh --renew-idle <id>` with its local label.
1. Run a separate refresh to measure quota afterward.

Claude Code and native Codex handle renewal.
Pi Codex and OpenCode Go return `not_supported`.
If the vendor tool is still running, let it finish before retrying.

## Troubleshooting

### No readable subquo snapshot

Run `dist/subquo refresh` and check for errors.
If another writer holds the lock, refresh exits successfully without replacing the snapshot.
Check `writtenAt` to see when subquo saved it.

### subquo reports `auth_unverified` for a Pi login

Pi stores its direct ChatGPT login under `openai`, separately from `openai-codex`.
If the file contains only the direct login, subquo sends no request.
[OpenAI does not support reading remaining quota with this login](https://github.com/openai/sign-in-with-chatgpt-devkit/issues/3#issuecomment-5936080960).
Check [Usage in ChatGPT settings](https://chatgpt.com/settings/usage) for the limit that applies to Pi.

### An account shows unavailable

| Code | What to check |
| --- | --- |
| `auth_required` | Check the login location and sign in with the vendor tool if necessary. |
| `auth_unverified` | Check the selected login and compare the limits with the vendor tool. |
| `rate_limited` | Wait before requesting usage again. |
| `timeout` | Check connectivity and try another refresh. |

## Related topics

- [Check your quota](../README.md#check-your-quota)
- [Account identity and renewal](architecture.md#account-identity-and-renewal)

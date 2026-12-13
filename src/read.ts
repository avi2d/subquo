import { at, decodeSnapshot, type Account } from "./domain"

function notice(days: Account["loginEndsInDays"]) {
  if (days === undefined) return ""
  if (days === null) return ", login end unknown"
  if (days === 0) return ", login has ended"
  return days === 1 ? ", login ends in 1 day" : `, login ends in ${days} days`
}

function lines(account: Account, now: number) {
  const obs = at(account.observation, now)
  const code = obs.status === "fresh" || !obs.code ? "" : ` (${obs.code})`
  const result = [`${account.id}: ${obs.status}${code}${notice(account.loginEndsInDays)}`]
  if (obs.status === "unavailable") return result
  if (obs.status === "stale") result.push(`  Observed at ${obs.observedAt}`)
  for (const w of obs.windows) {
    const left = w.percentLeft === null ? "unknown" : `${w.percentLeft}% left`
    const detail = w.status === "not_returned" ? "not returned" : `${left}, resets at ${w.resetsAt ?? "an unknown time"}`
    result.push(`  ${w.id}: ${detail}`)
  }
  return result
}

export function read(input: string, json: boolean, clock: () => number) {
  const snapshot = decodeSnapshot(input)
  if (!snapshot) return
  if (json) return JSON.stringify(snapshot)
  const now = clock()
  return [`Snapshot written at ${snapshot.writtenAt}`, ...snapshot.accounts.flatMap(a => lines(a, now))].join("\n")
}

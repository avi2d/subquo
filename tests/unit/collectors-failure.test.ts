import { expect, test } from "bun:test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import type { FetchImpl } from "../../src/collectors";
import { requestClaudeReading, requestCodexReading, requestOpenCodeReading } from "../../src/collectors";
import { jsonResponse, namedError, now, reset, statusResponse } from "../lib/collector-helpers";

const abortCases = [["AbortError", "timeout"], ["TimeoutError", "timeout"], ["Failure", "auth_unverified"]] as const;

function freshCodexPayload(): unknown {
  return { rate_limit: { primary_window: { used_percent: 60, reset_at: reset } } };
}

test("a Claude pass expiring exactly now reads as unchecked without touching the network", async () => {
  const fetchImpl: FetchImpl = () => {
    throw new Error("network used");
  };
  const reading = await Effect.runPromise(
    requestClaudeReading({ accessToken: "live-token", expiresAt: now }, fetchImpl, now),
  );
  expect(reading).toEqual({ code: "auth_unverified" });
});

test("a Claude rejection arriving exactly at expiry reads as unchecked, not login needed", async () => {
  const fetchImpl: FetchImpl = () => Promise.resolve(statusResponse(401));
  const program = Effect.gen(function*() {
    yield* TestClock.setTime(now + 1000);
    return yield* requestClaudeReading({ accessToken: "live-token", expiresAt: now + 1000 }, fetchImpl, now);
  }).pipe(Effect.provide(TestClock.layer()));
  expect(await Effect.runPromise(program)).toEqual({ code: "auth_unverified" });
});

test("a Claude or OpenCode fetch failure reads as timeout for an abort and unchecked otherwise", async () => {
  const runs = [
    (fetchImpl: FetchImpl) => requestClaudeReading({ accessToken: "live-token" }, fetchImpl, now),
    (fetchImpl: FetchImpl) => requestOpenCodeReading("go-key", fetchImpl, now),
  ];
  for (const run of runs) {
    for (const [name, code] of abortCases) {
      expect(await Effect.runPromise(run(() => Promise.reject(namedError(name))))).toEqual({ code });
    }
  }
});

test("a Claude read sends its own pass with the vendor headers", async () => {
  let seenUrl = "";
  let seenHeaders: Record<string, string> = {};
  let seenRedirect: string | undefined;
  let seenSignal = false;
  const fetchImpl: FetchImpl = (url, init) => {
    seenUrl = url;
    seenHeaders = init.headers;
    seenRedirect = init.redirect;
    seenSignal = init.signal instanceof AbortSignal;
    return Promise.resolve(jsonResponse({ seven_day: { utilization: 88, resets_at: reset } }));
  };
  const reading = await Effect.runPromise(requestClaudeReading({ accessToken: "live-token" }, fetchImpl, now));
  expect(seenUrl).toBe("https://api.anthropic.com/api/oauth/usage");
  expect(seenHeaders["authorization"]).toBe("Bearer live-token");
  expect(seenHeaders["anthropic-beta"]).toBe("oauth-2025-04-20");
  expect(seenHeaders["User-Agent"]).toBe("claude-code/2.1.202");
  expect(seenHeaders["accept"]).toBe("application/json");
  expect(seenRedirect).toBe("error");
  expect(seenSignal).toBe(true);
  expect(reading).toEqual({
    observedAt: "2030-01-01T00:00:00.000Z",
    windows: [{ id: "weekly", scope: "all", percentLeft: 12, resetsAt: reset }],
  });
});

test("an OpenCode 401 or 403 reads as login needed, not unchecked", async () => {
  for (const status of [401, 403]) {
    const fetchImpl: FetchImpl = () => Promise.resolve(statusResponse(status));
    expect(await Effect.runPromise(requestOpenCodeReading("go-key", fetchImpl, now))).toEqual({ code: "auth_required" });
  }
});

test("an OpenCode rate limit reads as limited, not unchecked", async () => {
  const fetchImpl: FetchImpl = () => Promise.resolve(statusResponse(429));
  expect(await Effect.runPromise(requestOpenCodeReading("go-key", fetchImpl, now))).toEqual({ code: "rate_limited" });
});

test("an OpenCode read sends its own key with the vendor headers", async () => {
  const seen: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetchImpl: FetchImpl = (url, init) => {
    seen.push({ url, headers: init.headers });
    return Promise.resolve(jsonResponse({ rollingUsage: { percentRemaining: 40, resetsAt: reset, windowSeconds: 18000 } }));
  };
  const reading = await Effect.runPromise(requestOpenCodeReading("go-key", fetchImpl, now));
  expect(seen[0]?.url).toBe("https://opencode.ai/zen/go/v1/usage");
  expect(seen[0]?.headers["authorization"]).toBe("Bearer go-key");
  expect(seen[0]?.headers["accept"]).toBe("application/json");
  expect(reading).toEqual({
    observedAt: "2030-01-01T00:00:00.000Z",
    windows: [{ id: "five-hour", scope: "all", percentLeft: 40, resetsAt: reset }],
  });
});

test("a Codex 403 on every usage address reads as login needed, not unchecked", async () => {
  const seen: string[] = [];
  const fetchImpl: FetchImpl = async (url) => {
    seen.push(url);
    return statusResponse(403);
  };
  const reading = await Effect.runPromise(requestCodexReading({ accessToken: "dead-token" }, fetchImpl, now));
  expect(seen.length).toBe(2);
  expect(reading).toEqual({ code: "auth_required" });
});

test("a Codex read without an account sends no account header", async () => {
  const seen: Record<string, string>[] = [];
  const fetchImpl: FetchImpl = (_url, init) => {
    seen.push(init.headers);
    return Promise.resolve(jsonResponse(freshCodexPayload()));
  };
  const reading = await Effect.runPromise(requestCodexReading({ accessToken: "live-token" }, fetchImpl, now));
  expect(seen[0]?.["authorization"]).toBe("Bearer live-token");
  expect(seen[0]?.["accept"]).toBe("application/json");
  expect("ChatGPT-Account-Id" in (seen[0] ?? {})).toBe(false);
  expect(JSON.stringify(reading)).not.toContain("live-token");
});

test("a Codex fetch failure stops as timeout for an abort and reads as unchecked otherwise", async () => {
  const cases: Array<[Error, "timeout" | "auth_unverified", number]> = [[namedError("AbortError"), "timeout", 1], [new Error("refused"), "auth_unverified", 2]];
  for (const [failure, code, expectedCalls] of cases) {
    const calls: string[] = [];
    const fetchImpl: FetchImpl = (url) => {
      calls.push(url);
      return Promise.reject(failure);
    };
    expect(await Effect.runPromise(requestCodexReading({ accessToken: "live-token" }, fetchImpl, now))).toEqual({ code });
    expect(calls.length).toBe(expectedCalls);
  }
});

test("a Codex rejection followed by a fresh reply reads as fresh, not login needed", async () => {
  const calls: string[] = [];
  const fetchImpl: FetchImpl = (url) => {
    calls.push(url);
    if (url.endsWith("/wham/usage")) return Promise.resolve(statusResponse(401));
    return Promise.resolve(jsonResponse(freshCodexPayload()));
  };
  const reading = await Effect.runPromise(requestCodexReading({ accessToken: "live-token" }, fetchImpl, now));
  expect(reading).toEqual({
    observedAt: "2030-01-01T00:00:00.000Z",
    windows: [{ id: "five-hour", scope: "all", percentLeft: 40, resetsAt: reset }],
  });
  expect(calls.length).toBe(2);
});

test("a Codex miss followed by a rejection reads as login needed, not unchecked", async () => {
  const fetched: string[] = [];
  const fetchImpl: FetchImpl = (url) => {
    fetched.push(url);
    return Promise.resolve(statusResponse(url.endsWith("/wham/usage") ? 404 : 403));
  };
  const reading = await Effect.runPromise(requestCodexReading({ accessToken: "live-token" }, fetchImpl, now));
  expect(reading).toEqual({ code: "auth_required" });
  expect(fetched.length).toBe(2);
});

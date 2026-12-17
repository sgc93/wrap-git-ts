import assert from "node:assert/strict";
import { test } from "node:test";
import type { WrapGitError } from "../src/error.ts";
import { createTransport } from "../src/transport.ts";
import { fakeFetch } from "./helpers.ts";

const ok = { body: { data: { rateLimit: { cost: 1, remaining: 4999, resetAt: "2026-01-01T00:00:00Z" }, n: 1 } } };
const code = (expected: string) => (error: unknown) => (error as WrapGitError).code === expected;

test("refuses to run without a token and sends nothing", async () => {
  const { fetch, calls } = fakeFetch(() => ok);
  await assert.rejects(createTransport({ fetch }).query("{ n }"), code("UNAUTHORIZED"));
  assert.equal(calls.length, 0);
});

test("maps each failure to its own code", async () => {
  const cases: [Parameters<typeof fakeFetch>[0], string][] = [
    [() => ({ status: 401, body: { message: "Bad credentials" } }), "UNAUTHORIZED"],
    [() => ({ status: 403, body: { message: "Resource not accessible" } }), "FORBIDDEN"],
    [() => ({ status: 403, headers: { "retry-after": "60" }, body: {} }), "RATE_LIMIT_EXCEEDED"],
    [() => ({ status: 500, body: {} }), "GITHUB_API_ERROR"],
    [() => new TypeError("fetch failed"), "NETWORK_ERROR"],
    [() => ({ body: { errors: [{ type: "NOT_FOUND", message: "no user" }] } }), "NOT_FOUND"],
    [() => ({ body: { errors: [{ message: "Resource limits for this query exceeded." }] } }), "QUERY_TOO_LARGE"],
    [() => ({ body: undefined }), "QUERY_TOO_LARGE"]
  ];
  for (const [reply, expected] of cases) {
    const { fetch } = fakeFetch(reply);
    await assert.rejects(createTransport({ token: "t", fetch, retries: 0 }).query("{ n }"), code(expected));
  }
});

test("retries transient failures only", async () => {
  const flaky = fakeFetch((_, i) => (i === 0 ? { status: 502, body: {} } : ok));
  const transport = createTransport({ token: "t", fetch: flaky.fetch });
  await transport.query("{ n }");
  assert.equal(transport.usage.retries, 1);

  const denied = fakeFetch(() => ({ status: 401, body: {} }));
  await assert.rejects(createTransport({ token: "t", fetch: denied.fetch }).query("{ n }"));
  assert.equal(denied.calls.length, 1);
});

test("does not sit out a long rate limit", async () => {
  const { fetch, calls } = fakeFetch(() => ({ status: 429, headers: { "retry-after": "900" }, body: {} }));
  await assert.rejects(
    createTransport({ token: "t", fetch }).query("{ n }"),
    (error: WrapGitError) => error.code === "RATE_LIMIT_EXCEEDED" && error.retryAfter === 900
  );
  assert.equal(calls.length, 1);
});

test("reports a timeout as a timeout", async () => {
  const fetch = ((_: unknown, init: RequestInit) =>
    new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof globalThis.fetch;
  const keepAlive = setTimeout(() => {}, 1000);
  await assert.rejects(createTransport({ token: "t", fetch, timeout: 20, retries: 0 }).query("{ n }"), code("TIMEOUT"));
  clearTimeout(keepAlive);
});

test("shares identical requests and caches the answer", async () => {
  const { fetch, calls } = fakeFetch(() => ok);
  const transport = createTransport({ token: "t", fetch });
  await Promise.all([transport.query("{ n }"), transport.query("{  n  }")]);
  await transport.query("{ n }");
  assert.equal(calls.length, 1);
  assert.equal(transport.usage.cacheHits, 1);
  assert.equal(transport.usage.cost, 1);
  assert.equal(transport.usage.remaining, 4999);
});

test("does not cache a failure", async () => {
  const { fetch } = fakeFetch((_, i) => (i === 0 ? { status: 401, body: {} } : ok));
  const transport = createTransport({ token: "t", fetch });
  await assert.rejects(transport.query("{ n }"));
  await transport.query("{ n }");
});

test("never runs more requests at once than allowed", async () => {
  let running = 0;
  let peak = 0;
  const fetch = (async () => {
    peak = Math.max(peak, ++running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    return new Response(JSON.stringify(ok.body));
  }) as unknown as typeof globalThis.fetch;
  const transport = createTransport({ token: "t", fetch, concurrency: 3 });
  await Promise.all(Array.from({ length: 10 }, (_, i) => transport.query(`{ n${i} }`)));
  assert.equal(peak, 3);
});

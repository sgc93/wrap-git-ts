import assert from "node:assert/strict";
import { test } from "node:test";
import { createWrapGit } from "../src/client.ts";
import type { WrapGitError } from "../src/error.ts";
import { createPublicWrapGit } from "../src/public/client.ts";
import { createTransport } from "../src/transport.ts";
import { fakeFetch } from "./helpers.ts";

const aborted = (error: WrapGitError) => error.code === "ABORTED";
const soon = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

/** A `fetch` that answers only when told to, and obeys its signal. */
const heldFetch = () => {
  const open: { query: string; signal: AbortSignal; answer: () => void }[] = [];
  const fetch = ((_: unknown, init: RequestInit) =>
    new Promise((resolve, reject) => {
      const signal = init.signal!;
      signal.addEventListener("abort", () => reject(signal.reason));
      const query = init.body ? (JSON.parse(init.body as string) as { query: string }).query : "";
      open.push({ query, signal, answer: () => resolve(new Response(JSON.stringify({ data: { n: 1 } }))) });
    })) as typeof globalThis.fetch;
  return { fetch, open };
};

test("a cancelled call ends at once and stops its request", async () => {
  const { fetch, open } = heldFetch();
  const controller = new AbortController();
  const call = createTransport({ token: "t", fetch }).query("{ n }", {}, { signal: controller.signal });
  await soon();
  controller.abort(new Error("left the page"));
  await assert.rejects(call, (error: WrapGitError) => aborted(error) && (error.cause as Error).message === "left the page");
  assert.equal(open[0]!.signal.aborted, true);
});

test("a call cancelled before it starts sends nothing", async () => {
  const { fetch, calls } = fakeFetch(() => ({ body: { data: { n: 1 } } }));
  await assert.rejects(createTransport({ token: "t", fetch }).query("{ n }", {}, { signal: AbortSignal.abort() }), aborted);
  await soon();
  assert.equal(calls.length, 0);
});

test("cancelling one of two callers leaves the other its answer", async () => {
  const { fetch, open } = heldFetch();
  const controller = new AbortController();
  const transport = createTransport({ token: "t", fetch });
  const leaves = transport.query("{ n }", {}, { signal: controller.signal });
  const stays = transport.query<{ n: number }>("{ n }");
  await soon();
  controller.abort();
  await assert.rejects(leaves, aborted);
  assert.equal(open[0]!.signal.aborted, false);
  open[0]!.answer();
  assert.equal((await stays).n, 1);
  assert.equal(open.length, 1);
});

test("a new call after a cancelled one starts its own request", async () => {
  const { fetch, open } = heldFetch();
  const controller = new AbortController();
  const transport = createTransport({ token: "t", fetch });
  const first = transport.query("{ n }", {}, { signal: controller.signal });
  await soon();
  controller.abort();
  const second = transport.query("{ n }");
  await assert.rejects(first, aborted);
  await soon();
  open[1]!.answer();
  await second;
});

test("a call cancelled in the queue never runs, and gives its turn away", async () => {
  const { fetch, open } = heldFetch();
  const controller = new AbortController();
  const transport = createTransport({ token: "t", fetch, concurrency: 1 });
  const first = transport.query("{ a }");
  const second = transport.query("{ b }", {}, { signal: controller.signal });
  const third = transport.query("{ c }");
  await soon();
  controller.abort();
  await assert.rejects(second, aborted);
  open[0]!.answer();
  await first;
  await soon();
  open[1]!.answer();
  await third;
  assert.deepEqual(open.map((o) => o.query), ["{ a }", "{ c }"]);
});

test("cancelling ends the wait before a retry", async () => {
  const { fetch, calls } = fakeFetch(() => ({ status: 429, headers: { "retry-after": "9" }, body: {} }));
  const controller = new AbortController();
  const call = createTransport({ token: "t", fetch }).query("{ n }", {}, { signal: controller.signal });
  await soon(20);
  const start = Date.now();
  controller.abort();
  await assert.rejects(call, aborted);
  assert.ok(Date.now() - start < 1000);
  await soon();
  assert.equal(calls.length, 1);
});

test("every method takes a signal", async () => {
  const { fetch, calls } = fakeFetch(() => new Error("no request expected"));
  const signal = AbortSignal.abort();
  const git = createWrapGit({ token: "t", fetch });
  const open = createPublicWrapGit({ fetch, quiet: true });
  const all = [
    ...[git, open].flatMap((g) => [
      g.profile("a", { signal }),
      g.year("a", 2024, { signal }),
      g.timeline("a", { signal }),
      g.totals("a", [2024], { signal }),
      g.totals(["a", "b"], [2024], { signal }),
      g.recap("a", 2024, { signal }),
      g.lifetime("a", { signal }),
      g.repositories("a", { signal })
    ]),
    git.pinned("a", { signal }),
    git.viewer({ signal })
  ];
  for (const each of await Promise.allSettled(all)) assert.equal(each.status === "rejected" && (each.reason as WrapGitError).code, "ABORTED");
  assert.equal(calls.length, 0);
});

test("a request waiting to retry lets others run", async () => {
  const order: string[] = [];
  const { fetch } = fakeFetch(({ query }) => {
    order.push(query);
    return order.length === 1 ? { status: 502, body: {} } : { body: { data: { n: 1 } } };
  });
  const transport = createTransport({ token: "t", fetch, concurrency: 1 });
  await Promise.all([transport.query("{ a }"), transport.query("{ b }")]);
  assert.deepEqual(order, ["{ a }", "{ b }", "{ a }"]);
});

test("a short rate limit holds back every request until it ends", async () => {
  const times: number[] = [];
  const { fetch } = fakeFetch((_, i) => {
    times.push(Date.now());
    return i === 0 ? { status: 429, headers: { "retry-after": "1" }, body: {} } : { body: { data: { n: 1 } } };
  });
  const transport = createTransport({ token: "t", fetch, concurrency: 1 });
  await Promise.all(["a", "b", "c"].map((name) => transport.query(`{ ${name} }`)));
  assert.equal(times.length, 4);
  assert.ok(times[1]! - times[0]! >= 990, `waited ${times[1]! - times[0]!} ms`);
});

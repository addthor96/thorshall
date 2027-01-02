"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { run } = require("../netlify/lib/hunt-twitch-cleanup");
const auth = require("../netlify/lib/hunt-twitch-auth");
const origin = "https://thorshall.gg";
const production = { deploy: { context: "production", published: true }, site: { url: origin } };
const now = Date.parse("2026-12-22T04:17:00Z"), cutoff = now - 86400000;
const key = (type, index) => type + "-" + index.toString(16).padStart(64, "0");
const pending = (expiresAt = cutoff - 1) => ({
  schema: 1, origin, returnPath: "/bonus-hunt", consumed: false, createdAt: expiresAt - auth.STATE_MS, expiresAt
});
const session = (expiresAt = cutoff - 1) => ({
  schema: 1, origin, clientId: "example", createdAt: expiresAt - auth.SESSION_MS, expiresAt,
  checkedAt: expiresAt - 60000, tokenExpiresAt: now + 90000, user: { id: "123", login: "tester", displayName: "Tester" },
  token: { iv: "a".repeat(16), tag: "b".repeat(22), data: "abcd" }
});

function fixture() {
  const records = new Map(), lists = [], reads = [], deleted = [];
  let rev = 0;
  const store = {
    async *list({ prefix, paginate }) {
      assert.equal(paginate, true);
      lists.push(prefix);
      const items = [...records].filter(([k]) => k.startsWith(prefix)).map(([key, e]) => ({ key, etag: e.etag }));
      for (let i = 0; i < items.length; i += 4) yield { blobs: items.slice(i, i + 4) };
    },
    setJSON(k, value) {
      const etag = '"v' + ++rev + '"';
      records.set(k, { data: structuredClone(value), etag });
      return { modified: true, etag };
    },
    getWithMetadata(k, options) {
      assert.equal(options.consistency, "strong");
      reads.push(k);
      const entry = records.get(k);
      if (!entry) return null;
      if (options.type === "json") return structuredClone(entry);
      assert.equal(options.type, "text");
      return { ...entry, data: JSON.stringify(entry.data) };
    },
    delete(k) { deleted.push(k); records.delete(k); }
  };
  const connect = options => {
    assert.deepEqual(options, { name: "thorshall-hunt-twitch-v1", consistency: "strong" });
    return store;
  };
  return { store, connect, records, lists, reads, deleted };
}

test("scheduled cleanup never opens storage outside the published production site", async t => {
  const job = await import("../netlify/functions/hunt-twitch-cleanup.mjs");
  assert.equal(job.config.schedule, "17 4 * * *");
  const connect = t.mock.fn();
  for (const context of [undefined, {}, { deploy: production.deploy },
    { ...production, site: { url: origin + ".other.example" } },
    { ...production, deploy: { context: "deploy-preview", published: true } },
    { ...production, deploy: { context: "production", published: false } },
    { ...production, deploy: { context: "production", published: "true" } }]) {
    assert.deepEqual(await run(context, connect), { skipped: true });
  }
  assert.equal(connect.mock.calls.length, 0);
});

test("the actual Twitch writer's stale login and session expire while its throttle survives", async () => {
  const f = fixture();
  const env = { TWITCH_CLIENT_ID: "fixture", TWITCH_CLIENT_SECRET: "local-test", STATS_SESSION_SECRET: "x".repeat(32) };
  const handler = auth.createHandler({
    env, connectStore: () => f.store, now: () => new Date(cutoff - auth.SESSION_MS - 1),
    fetcher: async url => {
      if (url.endsWith("/token")) return Response.json({ access_token: "fixture" });
      if (url.endsWith("/validate")) return Response.json({ client_id: "fixture", user_id: "123", login: "tester", expires_in: 172800 });
      if (url.endsWith("/users")) return Response.json({ data: [{ id: "123", login: "tester", display_name: "Tester" }] });
      throw Error("Unexpected request");
    }
  });
  const event = { httpMethod: "GET", rawUrl: origin + auth.ENDPOINT, queryStringParameters: { action: "login" } };
  const start = await handler(event);
  const state = new URL(start.headers.Location).searchParams.get("state");
  const response = await handler({ ...event, headers: { cookie: start.cookies[0].split(";")[0] },
    queryStringParameters: { action: "callback", state, code: "fixture" } });
  assert.match(response.headers.Location, /twitch=connected/);
  await handler(event);
  const keys = [...f.records.keys()];
  assert.deepEqual(keys.map(k => k.split("-")[0]).sort(), ["pending", "rate", "session"]);
  f.deleted.length = 0;
  assert.deepEqual(await run(production, f.connect, () => now), { checked: 2, removed: 2, incomplete: false });
  assert.deepEqual([...f.records.keys()], keys.filter(k => k.startsWith("rate-")));
});

test("both paginated scans use a strict 24-hour cutoff and skip unfamiliar records", async () => {
  const f = fixture();
  const keep = (type, values) => values.forEach((value, i) => f.store.setJSON(key(type, i), value));
  keep("pending", [pending(cutoff), pending(cutoff + 1), pending(now + 1000), { ...pending(), consumed: "false" },
    { ...pending(), schema: 2 }, { ...pending(), origin: "https://preview.invalid" }, { ...pending(), password: "unrelated" },
    { ...pending(), returnPath: "/admin" }, { ...pending(), createdAt: cutoff - auth.STATE_MS - 2 }, { ...pending(), expiresAt: "1" },
    { ...pending(), expiresAt: 11, createdAt: 1 }, { ...pending(), createdAt: cutoff - 1 }, null, session()]);
  keep("session", [session(cutoff), session(now + 1000), session(now - 1000), { ...session(), token: {} },
    { ...session(), checkedAt: cutoff }, { ...session(), tokenExpiresAt: cutoff - 2 }, { ...session(), user: null },
    { ...session(), createdAt: cutoff - auth.SESSION_MS - 2 }, { ...session(), user: { ...session().user, notes: "unrelated" } }, pending()]);
  for (const k of [key("rate", 0), key("partner", 1), key("profile", 2), key("payment", 3), key("prediction", 4),
    "pending-short", "pending-" + "A".repeat(64), key("session", 1) + "/data"]) f.store.setJSON(k, pending());
  const keepRecords = structuredClone(f.records);
  f.store.setJSON(key("pending", 100), pending());
  f.store.setJSON(key("pending", 101), { ...pending(), consumed: true });
  f.store.setJSON(key("session", 100), session());
  const result = await run(production, f.connect, () => now);
  assert.equal(result.removed, 3);
  assert.deepEqual(f.lists.sort(), ["pending-", "session-"]);
  assert.ok(f.reads.every(k => /^(pending|session)-[0-9a-f]{64}$/.test(k)));
  assert.deepEqual(f.records, keepRecords);
  assert.equal((await run(production, f.connect, () => now)).removed, 0);
});

test("rolling owner sessions expire by inactivity, not by short-lived Twitch token expiry", async () => {
  const f = fixture();
  const owner = expiresAt => ({ ...session(expiresAt), schema: 2, leaseUntil: 0,
    createdAt: expiresAt - 2 * auth.OWNER_IDLE_MS, checkedAt: expiresAt - auth.OWNER_IDLE_MS,
    tokenExpiresAt: expiresAt - auth.OWNER_IDLE_MS + 3600000, refresh: session().token });
  const old = owner(cutoff - 1);
  const keep = [owner(now + 86400000), owner(cutoff), { ...old, extra: "unknown" }, { ...old, refresh: {} },
    { ...old, leaseUntil: now + 1 }, { ...old, checkedAt: old.checkedAt - 1 }];
  keep.forEach((value, i) => f.store.setJSON(key("session", i), value));
  f.store.setJSON(key("session", 100), old);
  assert.equal((await run(production, f.connect, () => now)).removed, 1);
  assert.deepEqual(f.deleted, [key("session", 100)]);
});

test("missing, malformed or changed entries and reads finishing outside the budget are left alone", async () => {
  const f = fixture();
  f.store.setJSON(key("pending", 1), pending());
  for (const value of [null, { data: "{", etag: '"v1"' }, { data: JSON.stringify(pending()), etag: '"v2"' }]) {
    f.store.getWithMetadata = () => value;
    assert.equal((await run(production, f.connect, () => now)).removed, 0);
  }
  let clock = now;
  f.store.getWithMetadata = () => { clock += 23000; return { data: JSON.stringify(pending()), etag: '"v1"' }; };
  assert.deepEqual(await run(production, f.connect, () => clock), { checked: 1, removed: 0, incomplete: true });
  assert.deepEqual(f.deleted, []);
});

test("SDK failures are sanitized and reported without logging identifiers", async () => {
  for (const method of ["list", "getWithMetadata", "delete"]) {
    const f = fixture();
    f.store.setJSON(key("session", 1), session());
    f.store[method] = () => { throw Error("private SDK diagnostic"); };
    await assert.rejects(run(production, f.connect, () => now), /^Error: Twitch expiry cleanup could not finish\.$/);
  }
});

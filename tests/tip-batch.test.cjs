"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { createHandler, MAX_BODY_BYTES } = require("../netlify/lib/giveaway-handler");
const { LEDGER_KEY, MAX_ENTRIES, validateLedger } = require("../netlify/lib/giveaway-store");

const origin = "https://preview.example";
const tip = (id, amount = "0.01") => ({ id: createHash("sha256").update("synthetic-" + id).digest("hex"), amount });
const payload = reply => JSON.parse(reply.body);
function request(body, method = "POST") {
  return { httpMethod: method, body: JSON.stringify(body), rawUrl: origin + "/.netlify/functions/giveaways",
    headers: { origin, "sec-fetch-site": "same-origin", "content-type": "application/json", "x-thorshall-request": "giveaways" } };
}
function setup() {
  let current = null, writes = 0, reads = 0;
  const diagnostics = [];
  const store = {
    async getWithMetadata(key, options) {
      assert.equal(key, LEDGER_KEY);
      assert.equal(options.consistency, "strong");
      reads++;
      return structuredClone(current);
    },
    async setJSON(key, data, options) {
      assert.equal(key, LEDGER_KEY);
      assert.ok(options.onlyIfNew || options.onlyIfMatch);
      if (options.onlyIfNew ? current : options.onlyIfMatch !== current?.etag) return { modified: false };
      const etag = "rev-" + ++writes;
      current = { data: structuredClone(data), etag };
      return { modified: true, etag };
    }
  };
  const handler = (access = "admin") => createHandler({ accessFor: () => access, connectStore: () => store, logDiagnostic: item => diagnostics.push(item) });
  const handle = handler();
  return { store, handler, handle, diagnostics, submit: tips => handle(request({ tips })),
    get ledger() { return current?.data; }, get writes() { return writes; }, get reads() { return reads; } };
}

test("tip imports save exact cents once and never return or store supplied fingerprints", async () => {
  const app = setup(), a = tip("A", "0.10"), b = tip("a", "0.20");
  const first = await app.submit([a, b, a]);
  assert.equal(first.statusCode, 201);
  assert.equal(payload(first).duplicate, false);
  assert.equal(payload(first).totalMinor, 30);
  assert.equal(app.writes, 1);
  assert.equal(validateLedger(app.ledger).count, 2);
  for (const row of [a, b]) {
    assert.ok(!first.body.includes(row.id));
    assert.ok(!JSON.stringify(app.ledger).includes(row.id));
  }
  const replay = await app.handler()(request({ tips: [b, { ...a, amount: "0.1" }] }));
  assert.equal(replay.statusCode, 200);
  assert.equal(payload(replay).duplicate, true);
  assert.equal(app.writes, 1);
  const mixed = await app.submit([b, tip("C", "2.50")]);
  assert.equal(payload(mixed).totalMinor, 280);
  assert.equal(payload(mixed).duplicate, false);
  assert.equal(app.writes, 2);
  const { createHallTotal } = await import("../netlify/lib/hall-total.mjs");
  const result = await createHallTotal(() => app.store)(new Request(origin + "/.netlify/functions/hall-total"), {});
  assert.deepEqual(await result.json(), { available: true, currency: "USD", totalMinor: 280 });
});

test("mixed manual and pasted totals respect undo even on a full replay", async () => {
  const app = setup(), a = tip("A", "5.00");
  await app.handle(request({ requestId: randomUUID(), amount: "5" }));
  const data = payload(await app.submit([a]));
  assert.equal(data.totalMinor, 1000);
  const undo = await app.handle(request({ requestId: randomUUID(), entryId: data.entries[0].id, expectedRevision: data.revision }, "PATCH"));
  assert.equal(payload(undo).totalMinor, 500);
  assert.equal(payload(await app.submit([a])).duplicate, true);
  assert.equal(app.ledger.totalMinor, 500);
  assert.equal(app.writes, 3);
});

test("conflicting amounts in a list or against earlier imports abort the whole batch", async () => {
  const app = setup(), a = tip("A"), changed = tip("A", "2.25");
  assert.equal((await app.submit([a, changed])).statusCode, 409);
  assert.equal(app.reads, 0);
  await app.submit([a]);
  assert.equal((await app.submit([tip("B"), changed])).statusCode, 409);
  assert.equal(app.writes, 1);
  assert.equal(app.ledger.totalMinor, 1);
});

test("simultaneous overlapping batches share a single entry per tip", async () => {
  const app = setup(), a = tip("A"), b = tip("B"), c = tip("C");
  const replies = await Promise.all([app.submit([a, b]), app.submit([b, c]), app.submit([b, a])]);
  assert.deepEqual(replies.map(reply => reply.statusCode).sort(), [200, 201, 201]);
  assert.equal(app.writes, 2);
  assert.equal(validateLedger(app.ledger).totalMinor, 3);
});

test("a lost confirmation can be retried without duplicate credit or leaked reference", async () => {
  const app = setup(), tips = [tip("A"), tip("B")], original = app.store.setJSON;
  app.store.setJSON = async (...args) => { await original(...args); throw new Error(tips[0].id); };
  const failed = await app.submit(tips);
  assert.equal(failed.statusCode, 503);
  assert.ok(!failed.body.includes(tips[0].id));
  assert.ok(!JSON.stringify(app.diagnostics).includes(tips[0].id));
  assert.equal(payload(await app.submit(tips)).duplicate, true);
  assert.equal(app.writes, 1);
});

test("auth, origin, schema and size checks run before batch storage", async () => {
  const app = setup(), a = tip("A"), valid = request({ tips: [a] });
  assert.equal((await app.handler("")(valid)).statusCode, 401);
  assert.equal((await app.handler("partner")(valid)).statusCode, 403);
  assert.equal((await app.handle({ ...valid, headers: { ...valid.headers, origin: "https://other.example" } })).statusCode, 403);
  const invalid = [null, [], [null], Array(1001).fill(a), [{ ...a, name: "private" }], [{ ...a, id: "raw-id" }], [{ ...a, id: a.id.toUpperCase() }],
    [{ ...a, id: Array(64).fill("0") }], [a, tip("x", "0.001")], [tip("x", 10)], [tip("x", "-1")], [tip("x", "100000000.01")]];
  for (const tips of invalid) assert.equal((await app.submit(tips)).statusCode, 400);
  assert.equal((await app.handle(request({ tips: [a], requestId: randomUUID(), amount: "1" }))).statusCode, 400);
  assert.equal((await app.handle(request({ tips: [a] }, "PATCH"))).statusCode, 400);
  const manual = request({ requestId: randomUUID(), amount: "1" });
  manual.body += " ".repeat(32 * 1024);
  assert.equal((await app.handle(manual)).statusCode, 413);
  assert.equal((await app.handle({ ...valid, body: valid.body + " ".repeat(MAX_BODY_BYTES) })).statusCode, 413);
  assert.equal(app.reads, 0);
});

test("large imports and capacity checks preserve all-or-nothing writes", async () => {
  const app = setup();
  const rows = Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => tip(i, "100000000.00"));
  for (let i = 0; i < MAX_ENTRIES - 1; i += 1000) {
    const batch = rows.slice(i, Math.min(i + 1000, MAX_ENTRIES - 1));
    assert.equal((await app.submit(batch)).statusCode, 201);
  }
  const before = app.writes;
  assert.equal((await app.submit(rows.slice(-2))).statusCode, 409);
  assert.equal(app.writes, before);
  assert.equal(app.ledger.count, MAX_ENTRIES - 1);
  assert.equal((await app.submit([rows.at(-2)])).statusCode, 201);
  assert.equal(payload(await app.submit(rows.slice(0, 1000))).duplicate, true);
  assert.equal(validateLedger(app.ledger).count, MAX_ENTRIES);
});

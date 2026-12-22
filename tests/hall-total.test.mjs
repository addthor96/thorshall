import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createHallTotal } from "../netlify/lib/hall-total.mjs";
import giveaway from "../netlify/lib/giveaway-store.js";

const url = "https://thorshall.gg/.netlify/functions/hall-total";
const production = { deploy: { context: "production", published: true } };

function mockLedger() {
  let record = null;
  const store = {
    async getWithMetadata(key, opts) {
      assert.equal(key, giveaway.LEDGER_KEY);
      assert.deepEqual(opts, { type: "json", consistency: "strong" });
      return structuredClone(record);
    },
    async setJSON(key, data) {
      record = { data: structuredClone(data), etag: randomUUID() };
      return { modified: true, etag: record.etag };
    }
  };
  return {
    endpoint: createHallTotal(() => ({ getWithMetadata: store.getWithMetadata })),
    get ledger() { return record?.data; },
    async add(amount) {
      const requestId = randomUUID();
      await giveaway.writeEntry(store, giveaway.validateInput({ requestId, amount }, "POST"), new Date());
      return requestId;
    },
    async undo(entryId) {
      const requestId = randomUUID(), expectedRevision = record.data.revision;
      const op = giveaway.validateInput({ requestId, entryId, expectedRevision }, "PATCH");
      await giveaway.writeEntry(store, op, new Date());
    }
  };
}

async function unavailable(response) {
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { available: false });
}

test("returns only integer cents and currency from the entire ledger, including after undo", async () => {
  const source = mockLedger();
  const first = await source.add("17.29");
  for (let i = 0; i < 22; i++) await source.add("0.01");
  const actual = await source.endpoint(new Request(url), production);
  assert.equal(actual.status, 200);
  assert.deepEqual(await actual.json(), { available: true, currency: "USD", totalMinor: 1751 });
  await source.undo(first);
  const after = await source.endpoint(new Request(url), production);
  assert.deepEqual(await after.json(), { available: true, currency: "USD", totalMinor: 22 });
  const head = await source.endpoint(new Request(url, { method: "HEAD" }), production);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("a missing ledger is unavailable, a verified all-void ledger is zero", async () => {
  const source = mockLedger();
  await unavailable(await source.endpoint(new Request(url), production));
  await source.undo(await source.add("3.20"));
  const actual = await source.endpoint(new Request(url), production);
  assert.deepEqual(await actual.json(), { available: true, currency: "USD", totalMinor: 0 });
});

test("inconsistent totals, invalid history and storage errors never leak details", async () => {
  const source = mockLedger();
  await source.add("3.20");
  source.ledger.totalMinor = 319;
  await unavailable(await source.endpoint(new Request(url), production));
  source.ledger.totalMinor = 320;
  source.ledger.operations.length = 0;
  await unavailable(await source.endpoint(new Request(url), production));
  const fail = createHallTotal(() => { throw new Error("private diagnostic"); });
  await unavailable(await fail(new Request(url), production));
});

test("production store requires verified deployment and host; previews are isolated", async () => {
  const stores = [];
  const endpoint = createHallTotal(opts => {
    stores.push(opts);
    return { getWithMetadata: async () => null };
  });
  await endpoint(new Request(url), production);
  await endpoint(new Request(url), { deploy: { context: "deploy-preview", published: true } });
  await endpoint(new Request(url), { deploy: { context: "production", published: false } });
  await endpoint(new Request(url.replace("thorshall.gg", "review.example")), production);
  await endpoint(new Request(url));
  await unavailable(await endpoint(new Request(url, { headers: { host: "other.example" } }), production));
  assert.equal(stores.length, 5);
  assert.deepEqual(stores[0], { name: giveaway.STORE_NAME, consistency: "strong" });
  for (const { name } of stores.slice(1)) assert.ok(name.startsWith(giveaway.STORE_NAME + "-preview-"));
});

test("cannot mutate, select private records or request another store", async () => {
  let calls = 0;
  const endpoint = createHallTotal(() => { calls++; });
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const denied = await endpoint(new Request(url, { method }), production);
    assert.equal(denied.status, 405);
    assert.equal(denied.headers.get("Allow"), "GET, HEAD");
  }
  assert.equal((await endpoint(new Request(url + "?store=other"), production)).status, 400);
  assert.equal(calls, 0);
});

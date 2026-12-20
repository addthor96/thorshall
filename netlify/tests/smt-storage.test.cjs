'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openStore, memoryStore } = require('../lib/smt/storage.cjs');

const key = 'smt-reports/fixture/2026-12-20';
const increment = n => (n ?? 0) + 1;

test('local storage isolates runs, inputs, returns and cancelled updates', async () => {
  const storage = memoryStore();
  assert.equal(await storage.get(key), null);
  assert.equal(await storage.update(key, () => undefined), null);
  const input = { clicks: [1] };
  const returned = await storage.update(key, () => input);
  input.clicks.push(2);
  returned.clicks.push(3);
  (await storage.get(key)).clicks.push(4);
  const cancelled = await storage.update(key, previous => { previous.clicks.push(5); });
  assert.deepEqual(cancelled, { clicks: [1] });
  cancelled.clicks.push(6);
  assert.deepEqual(await storage.get(key), { clicks: [1] });
  assert.equal(await memoryStore().get(key), null);
  await Promise.all(Array.from({ length: 100 }, () => storage.update('counter', increment)));
  assert.equal(await storage.get('counter'), 100);
});

test('never commits an invalid value or an asynchronous update', async () => {
  const storage = memoryStore();
  for (const invalid of ['../other', '/other', 'a/b?c', '', 'a/%2e%2e/x']) {
    await assert.rejects(storage.update(invalid, increment), /Invalid storage key/);
  }
  await assert.rejects(storage.update(key, () => ({ amount: NaN })), /Invalid storage data/);
  await assert.rejects(storage.update(key, async () => 1), /synchronous/);
  await assert.rejects(storage.update(key, () => { throw new Error('wrong month'); }), /wrong month/);
  assert.equal(await storage.get(key), null);
});

test('competing creation and replacement reapply the function to the latest JSON', async () => {
  let record = null;
  const writes = [];
  const storage = openStore(options => {
    assert.deepEqual(options, { name: 'thorshall-smt-v1', consistency: 'strong' });
    return {
      getWithMetadata(k, opts) {
        assert.equal(k, key);
        assert.deepEqual(opts, { consistency: 'strong', type: 'json' });
        return record;
      },
      setJSON(k, data, condition) {
        writes.push([k, condition]);
        if (writes.length < 3) {
          record = { etag: 'v' + writes.length, data: { clicks: writes.length } };
          return { modified: false };
        }
        record = { etag: 'v3', data };
        return { modified: true, etag: 'v3' };
      }
    };
  });
  const updated = await storage.update(key, prev => ({ clicks: increment(prev?.clicks) }));
  assert.deepEqual(updated, { clicks: 3 });
  updated.clicks++;
  assert.deepEqual(await storage.update(key, prev => { prev.clicks++; }), { clicks: 3 });
  assert.equal((await storage.get(key)).clicks, 3);
  assert.deepEqual(writes, [
    [key, { onlyIfNew: true }], [key, { onlyIfMatch: 'v1' }], [key, { onlyIfMatch: 'v2' }]
  ]);
});

test('bounded retries, no blind writes, sanitized SDK errors', async () => {
  const failure = () => { throw new Error('private SDK response'); };
  assert.throws(() => openStore(failure), /^Error: Dashboard storage is unavailable\.$/);
  let attempts = 0;
  const backend = {
    getWithMetadata: () => null,
    setJSON: () => { attempts++; return { modified: false }; }
  };
  const storage = openStore(() => backend);
  await assert.rejects(storage.update(key, increment), /busy/);
  assert.equal(attempts, 8);
  attempts = 0;
  for (const read of [failure, () => undefined, () => ({ data: 1 }), () => ({ data: 1, etag: '*' })]) {
    backend.getWithMetadata = read;
    await assert.rejects(storage.update(key, increment), /^Error: Dashboard storage is unavailable\.$/);
  }
  assert.equal(attempts, 0);
  backend.getWithMetadata = () => null;
  backend.setJSON = () => { attempts++; failure(); };
  await assert.rejects(storage.update(key, increment), /^Error: Dashboard storage is unavailable\.$/);
  assert.equal(attempts, 1);
  backend.setJSON = () => ({});
  await assert.rejects(storage.update(key, increment), /unavailable/);
});

// Run when the host project's Netlify dependency is installed. No live site,
// credentials or network access are used by this integration test.
let sdkPath;
try { sdkPath = require.resolve('@netlify/blobs'); } catch { /* standalone local test */ }
test('Netlify SDK sends strong reads and conditional writes through a mock transport', {
  skip: !sdkPath && 'Install the host project dependencies to include the SDK test'
}, async t => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Network disabled'); });
  const { getStore } = require(sdkPath);
  const calls = [];
  let count = null;
  let conflicts = 0;
  async function transport(url, { method, headers, body }) {
    calls.push({ url, method, headers });
    const etag = '"' + count + '"';
    if (method === 'get') {
      if (count === null) return new Response(null, { status: 404 });
      return Response.json(count, { headers: { etag } });
    }
    if (count === null ? headers['if-none-match'] !== '*' : headers['if-match'] !== etag) {
      conflicts++;
      return new Response(null, { status: 412 });
    }
    count = JSON.parse(body);
    return new Response(null, { headers: { etag: '"' + count + '"' } });
  }
  const storage = openStore(options => getStore({
    ...options, siteID: 'fixture', token: 'test-only',
    edgeURL: 'https://cached.invalid', uncachedEdgeURL: 'https://strong.invalid', fetch: transport
  }));
  await Promise.all([storage.update(key, increment), storage.update(key, increment)]);
  assert.equal(await storage.get(key), 2);
  assert.equal(conflicts, 1);
  assert.ok(calls.every(c => c.url === 'https://strong.invalid/fixture/site:thorshall-smt-v1/' + key));
  assert.equal(globalThis.fetch.mock.calls.length, 0);
});

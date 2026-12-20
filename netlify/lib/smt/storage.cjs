'use strict';

const { setTimeout: wait } = require('node:timers/promises');
const MAX_ATTEMPTS = 8;
const unavailable = () => new Error('Dashboard storage is unavailable.');

function validateKey(key) {
  // Blob keys are part of a URL path. Never allow a scope or a query to
  // escape into another record or store, even in the local adapter.
  if (typeof key !== 'string' || !key || key.length > 600 ||
      key.split('/').some(part => !/^[a-zA-Z0-9_.:-]+$/.test(part) || part === '.' || part === '..')) {
    throw new Error('Invalid storage key.');
  }
}

function copy(value) {
  try {
    return JSON.parse(JSON.stringify(value, (_, item) => {
      if (typeof item === 'number' && !Number.isFinite(item)) throw new TypeError();
      return item;
    }));
  } catch {
    throw new Error('Invalid storage data.');
  }
}

// Updaters may run again after contention. They must be synchronous and
// side-effect free. Returning undefined explicitly cancels any mutations.
function apply(fn, previous) {
  const value = fn(copy(previous));
  if (value === undefined) return undefined;
  if (typeof value?.then === 'function') {
    Promise.resolve(value).catch(() => {});
    throw new TypeError('Storage updates must be synchronous.');
  }
  return copy(value);
}

function openStore(getStore) {
  let blobs;
  try {
    blobs = getStore({ name: 'thorshall-smt-v1', consistency: 'strong' });
    if (!blobs?.getWithMetadata || !blobs?.setJSON) throw unavailable();
  } catch {
    throw unavailable();
  }

  async function read(key) {
    validateKey(key);
    try {
      const row = await blobs.getWithMetadata(key, { type: 'json', consistency: 'strong' });
      if (row === null) return { data: null, etag: null };
      if (row.data === undefined || typeof row.etag !== 'string' ||
          !row.etag.trim() || row.etag.trim() === '*') throw unavailable();
      return { data: copy(row.data), etag: row.etag };
    } catch {
      throw unavailable();
    }
  }

  return Object.freeze({
    async get(key) {
      return (await read(key)).data;
    },
    async update(key, fn) {
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        const { data, etag } = await read(key);
        const next = apply(fn, data);
        if (next === undefined) return data;
        const condition = etag === null ? { onlyIfNew: true } : { onlyIfMatch: etag };
        let result;
        try {
          result = await blobs.setJSON(key, next, condition);
        } catch {
          // A lost response may represent a successful write. Never replay
          // an increment unless we know the conditional write was rejected.
          throw unavailable();
        }
        if (result?.modified === true) return copy(next);
        if (result?.modified !== false) throw unavailable();
        if (i + 1 < MAX_ATTEMPTS) await wait(1 + Math.floor(Math.random() * 2 ** i));
      }
      throw new Error('Dashboard storage is busy. Please retry.');
    }
  });
}

// Explicit local/test use only. Never substitute this for a failed Blobs call.
function memoryStore() {
  const rows = new Map();
  return Object.freeze({
    async get(key) {
      validateKey(key);
      return copy(rows.get(key) ?? null);
    },
    async update(key, fn) {
      validateKey(key);
      const previous = rows.get(key) ?? null;
      const next = apply(fn, previous);
      if (next === undefined) return copy(previous);
      rows.set(key, next);
      return copy(next);
    }
  });
}

module.exports = { openStore, memoryStore };

"use strict";

// The money ledger is still the sole source of truth. Keep optional display
// fields in a separate private object so old releases can read and append to
// the same ledger without a data migration. Never store the sender or paste.
const { GiveawayError, validateInput, MAX_ENTRIES } = require("./giveaway-store");
const DETAILS_KEY = "owner-giveaway-details-v1";
const MAX_BYTES = 4 * 1024 * 1024;
const own = (o, k) => Object.hasOwn(o, k);
const object = o => o && typeof o === "object" && !Array.isArray(o);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function fields(input) {
  const result = {};
  if (own(input, "recipient")) {
    const name = input.recipient;
    if (typeof name !== "string" || name.length > 100 || !name.trim() ||
        !/^[ @\p{L}\p{N}\p{M}_.*…'’•-]+$/u.test(name)) {
      throw new GiveawayError(400, "Check the recipient name.");
    }
    result.recipient = name.trim();
  }
  if (own(input, "tipDate")) {
    const date = input.tipDate;
    if (typeof date !== "string" || date.length > 64 || !/^[A-Za-z0-9 ,./:+-]+$/.test(date) ||
        !/\d|\b(?:today|yesterday)\b/i.test(date) || date.includes("://")) {
      throw new GiveawayError(400, "Check the tip date and time.");
    }
    // No timezone or year is inferred when the clipboard omits it.
    result.tipDate = date.trim();
  }
  return result;
}

function splitInput(body, method) {
  const details = new Map();
  const plain = value => {
    if (!object(value)) return value;
    const { recipient, tipDate, ...data } = value;
    return data;
  };
  // Route the original amount, ID, undo and digest validation through the
  // existing code, without ever changing what contributes to an identity.
  if (method !== "POST" || !object(body)) return { operation: validateInput(body, method), details };
  if (!Array.isArray(body.tips)) {
    const operation = validateInput(plain(body), method);
    const metadata = fields(body);
    if (Object.keys(metadata).length) details.set(operation.requestId, { source: "manual", ...metadata });
    return { operation, details };
  }
  const { detailsOnly = false, ...input } = body;
  if (typeof detailsOnly !== "boolean") throw new GiveawayError(400, "Invalid history mode.");
  const operation = validateInput({ ...input, tips: body.tips.map(plain) }, method);
  const byTip = new Map();
  for (const tip of body.tips) {
    const candidate = fields(tip);
    const existing = byTip.get(tip.id);
    byTip.set(tip.id, { ...candidate, ...existing });
  }
  // validateInput de-duplicates in first-seen order. Fail closed on a
  // mismatch, rather than attaching a name to the wrong payment.
  if (byTip.size !== operation.length) throw new GiveawayError(409, "Check repeated tip references.");
  const metadata = [...byTip.values()];
  operation.forEach(({ requestId }, index) => {
    if (Object.keys(metadata[index]).length) details.set(requestId, { source: "tip", ...metadata[index] });
  });
  return { operation, details, detailsOnly };
}

async function readDetails(store) {
  const item = await store.getWithMetadata(DETAILS_KEY, { type: "json", consistency: "strong" });
  const records = new Map();
  if (item === null) return { records, etag: null };
  const data = item?.data;
  if (!item?.etag || typeof item.etag !== "string" || !object(data) || data.schema !== 1 ||
      !Array.isArray(data.entries) || data.entries.length > MAX_ENTRIES ||
      Object.keys(data).some(k => !["schema", "entries"].includes(k)) ||
      Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) throw new Error("Invalid history data");
  for (const row of data.entries) {
    if (!object(row) || typeof row.id !== "string" || !uuid.test(row.id) || records.has(row.id) ||
        !["manual", "tip"].includes(row.source) ||
        Object.keys(row).some(k => !["id", "source", "recipient", "tipDate"].includes(k))) {
      throw new Error("Invalid history record");
    }
    try { records.set(row.id, { source: row.source, ...fields(row) }); }
    catch { throw new Error("Invalid stored history fields"); }
  }
  return { records, etag: item.etag };
}

async function ownerHistory(store, ledger) {
  const { records } = await readDetails(store);
  // Entries in one paste share an import timestamp. Reverse only the batches,
  // preserving the recipient order inside each original paste.
  const entries = [];
  for (let end = ledger.entries.length; end > 0;) {
    let start = end - 1;
    while (start > 0 && ledger.entries[start - 1].createdAt === ledger.entries[start].createdAt) start--;
    for (let i = start; i < end; i++) {
      const row = ledger.entries[i];
      entries.push({ ...row, ...records.get(row.id) });
    }
    end = start;
  }
  return entries;
}

async function addMissing(store, additions) {
  if (!additions.length) return 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    const { records, etag } = await readDetails(store);
    const changed = [];
    for (const [id, info] of additions) {
      const old = records.get(id);
      const row = { ...info, ...old }; // Old non-empty fields always win.
      if (old && old.recipient === row.recipient && old.tipDate === row.tipDate) continue;
      records.set(id, row);
      changed.push([id, row]);
    }
    if (!changed.length) return 0;
    const data = { schema: 1, entries: Array.from(records, ([id, row]) => ({ id, ...row })) };
    if (data.entries.length > MAX_ENTRIES || Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) {
      throw new Error("History capacity reached");
    }
    const result = await store.setJSON(DETAILS_KEY, data, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    if (result?.modified === false) continue;
    if (result?.modified !== true || !result.etag) throw new Error("History not confirmed");
    const confirmed = await readDetails(store);
    for (const [id, row] of changed) {
      const stored = confirmed.records.get(id);
      if (!stored || stored.recipient !== row.recipient || stored.tipDate !== row.tipDate ||
          stored.source !== row.source) throw new Error("History not confirmed");
    }
    return changed.length;
  }
  throw new Error("History was modified concurrently");
}

async function saveDetails(store, ledger, input) {
  if (!input.details.size && !input.detailsOnly) return {};
  const originals = new Map(ledger.operations.filter(op => op.method === "POST").map(op => [op.requestId, op.digest]));
  const actions = Array.isArray(input.operation) ? input.operation : [input.operation];
  const matches = actions.filter(op => originals.get(op.requestId) === op.digest);
  const additions = matches.filter(op => input.details.has(op.requestId)).map(op => [op.requestId, input.details.get(op.requestId)]);
  const updated = await addMissing(store, additions);
  return { matched: matches.length, updated, skipped: actions.length - matches.length };
}
module.exports = { DETAILS_KEY, splitInput, ownerHistory, saveDetails };

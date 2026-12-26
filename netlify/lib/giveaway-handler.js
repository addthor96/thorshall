"use strict";

const { sessionAccess } = require("./stats-auth");
const { GiveawayError, readLedger, responseLedger, writeEntry } = require("./giveaway-store");
const { splitInput, ownerHistory, saveDetails } = require("./giveaway-details");
// The streaming adapter uses this outer bound before parsing the envelope.
const MAX_BODY_BYTES = 768 * 1024;
const MAX_SINGLE_BYTES = 32 * 1024;
const HEADERS = {
  "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store", "Netlify-CDN-Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer", Vary: "Cookie"
};
function json(statusCode, payload, extra = {}) { return { statusCode, headers: { ...HEADERS, ...extra }, body: JSON.stringify(payload) }; }
function header(event, name) { return Object.entries(event.headers || {}).find(([key]) => key.toLowerCase() === name)?.[1] || ""; }
function authorize(event, accessFor = sessionAccess) {
  let access = ""; try { access = accessFor(event); } catch { /* Invalid sessions fail closed. */ }
  if (!access) return json(401, { ok: false, error: "Sign in to the admin hub." }, { "WWW-Authenticate": "StatsSession" });
  if (access !== "admin") return json(403, { ok: false, error: "Only the site owner can access giveaway records." });
  return null;
}
function parseBody(event) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(header(event, "content-type"))) throw new GiveawayError(415, "Use JSON for giveaway updates.");
  if (typeof event.body !== "string" || event.body.length > MAX_BODY_BYTES * 2) throw new GiveawayError(413, "Giveaway update is too large.");
  const body = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  const bytes = Buffer.byteLength(body);
  if (bytes > MAX_BODY_BYTES) throw new GiveawayError(413, "Giveaway update is too large.");
  let payload;
  try { payload = JSON.parse(body); }
  catch {
    if (bytes > MAX_SINGLE_BYTES) throw new GiveawayError(413, "Giveaway update is too large.");
    throw new GiveawayError(400, "Invalid giveaway request.");
  }
  if (bytes > MAX_SINGLE_BYTES && !(event.httpMethod === "POST" && Array.isArray(payload?.tips) &&
      Object.keys(payload).every(key => key === "tips" || key === "detailsOnly"))) {
    throw new GiveawayError(413, "Giveaway update is too large.");
  }
  return payload;
}
function requireSameOrigin(event) {
  try {
    const url = new URL(event.rawUrl), origin = header(event, "origin"), host = header(event, "host"), fetchSite = header(event, "sec-fetch-site");
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || origin !== url.origin || (host && host.toLowerCase() !== url.host.toLowerCase())
        || (fetchSite && fetchSite !== "same-origin") || header(event, "x-thorshall-request") !== "giveaways") throw new Error();
  } catch { throw new GiveawayError(403, "Open the admin hub on this site before saving a giveaway."); }
}
function createHandler({ accessFor = sessionAccess, connectStore, now = () => new Date(), logDiagnostic = record => console.error(JSON.stringify(record)) } = {}) {
  return async function handler(event = {}) {
    const denial = authorize(event, accessFor); if (denial) return denial;
    const method = event.httpMethod;
    if (!["GET", "POST", "PATCH"].includes(method)) return json(405, { ok: false, error: "Method not allowed." }, { Allow: "GET, POST, PATCH" });
    const query = event.queryStringParameters || {};
    const history = method === "GET" && query.history === "1" && Object.keys(query).length === 1;
    if (!history && Object.keys(query).length) return json(400, { ok: false, error: "Unsupported giveaway parameter." });
    let stage = "validation";
    try {
      let input;
      if (method !== "GET") { requireSameOrigin(event); input = splitInput(parseBody(event), method); }
      stage = "connect";
      if (typeof connectStore !== "function") throw new Error("Giveaway storage provider unavailable");
      const store = await connectStore(event);
      if (method === "GET") {
        stage = "read";
        const { ledger } = await readLedger(store);
        const data = responseLedger(ledger);
        if (history) data.entries = await ownerHistory(store, ledger);
        return json(200, { ok: true, ...data });
      }
      // History restoration has no path to writeEntry, even for a paste
      // containing previously unseen tips or a manually recorded amount.
      if (input.detailsOnly) {
        stage = "restore";
        const { ledger } = await readLedger(store);
        const stats = await saveDetails(store, ledger, input);
        return json(200, { ok: true, ...responseLedger(ledger), duplicate: true, ...stats });
      }
      stage = "write";
      const result = await writeEntry(store, input.operation, now());
      // If the second write fails, retrying the same request is idempotent:
      // the original ledger keys are independent of the optional details.
      stage = "details";
      const stats = await saveDetails(store, result.ledger, input);
      return json(method === "POST" && !result.duplicate ? 201 : 200, { ok: true, ...responseLedger(result.ledger), duplicate: result.duplicate, ...stats });
    } catch (error) {
      if (error instanceof GiveawayError) return json(error.status, { ok: false, error: error.message });
      try { logDiagnostic({ event: "giveaway_storage_failure", stage }); } catch { /* Logging cannot affect the response. */ }
      if (stage === "details") return json(503, { ok: false, error: "The amount is recorded. Retry the same save to finish the private history." });
      return json(503, { ok: false, error: "Giveaway records are temporarily unavailable. If a save failed, retry the same save before adding another giveaway." });
    }
  };
}
module.exports = { HEADERS, MAX_BODY_BYTES, authorize, createHandler };

"use strict";

const auth = require("./hunt-twitch-auth");
const ORIGIN = "https://thorshall.gg";
const DAY = 24 * 60 * 60 * 1000;
const BUDGET = 22000; // Leave time for in-flight requests before the scheduled function limit.

// Keep unfamiliar shapes, including future schema additions, for manual review.
function fields(value, names) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
}
function expired(prefix, data, cutoff) {
  if (data?.schema !== 1 || data.origin !== ORIGIN) return false;
  const { createdAt, expiresAt } = data;
  if (!Number.isSafeInteger(createdAt) || createdAt < 1e12 || !Number.isSafeInteger(expiresAt)
      || expiresAt <= createdAt || expiresAt >= cutoff) return false;
  const common = ["schema", "origin", "createdAt", "expiresAt"];
  if (prefix === "pending-") {
    return fields(data, [...common, "returnPath", "consumed"]) && typeof data.consumed === "boolean"
      && data.returnPath === auth.safeReturn(data.returnPath) && expiresAt - createdAt <= auth.STATE_MS;
  }
  const { clientId, checkedAt, tokenExpiresAt, user, token } = data;
  return prefix === "session-" && fields(data, [...common, "clientId", "checkedAt", "tokenExpiresAt", "user", "token"])
    && typeof clientId === "string" && /^[A-Za-z0-9]{4,100}$/.test(clientId)
    && expiresAt - createdAt <= auth.SESSION_MS && Number.isSafeInteger(checkedAt) && checkedAt >= createdAt && checkedAt < expiresAt
    && Number.isSafeInteger(tokenExpiresAt) && tokenExpiresAt >= expiresAt
    && fields(user, ["id", "login", "displayName"]) && auth.validUser(user)
    && fields(token, ["iv", "data", "tag"])
    && Object.values(token).every(value => typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value))
    && token.iv.length === 16 && token.tag.length === 22 && token.data.length >= 2 && token.data.length <= 2731;
}

async function run(context, getStore, now = Date.now) {
  const { deploy, site } = context || {};
  if (deploy?.context !== "production" || deploy.published !== true
      || (site?.url !== ORIGIN && site?.url !== ORIGIN + "/")) return { skipped: true };
  const name = auth.storeName({ rawUrl: site.url, deployContext: deploy.context, published: deploy.published });
  if (name !== "thorshall-hunt-twitch-v1") return { skipped: true };
  const start = now(), cutoff = start - DAY;
  if (!Number.isSafeInteger(start)) throw Error("Invalid cleanup time.");
  const result = { checked: 0, removed: 0, incomplete: false };
  const outOfTime = () => {
    if (now() - start >= BUDGET) result.incomplete = true;
    return result.incomplete;
  };
  try {
    const store = await getStore({ name, consistency: "strong" });
    async function inspect(prefix, item) {
      const { key, etag } = item || {};
      if (typeof key !== "string" || !key.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(key.slice(prefix.length))
          || typeof etag !== "string" || !etag || outOfTime()) return;
      const entry = await store.getWithMetadata(key, { type: "text", consistency: "strong" });
      result.checked++;
      if (!entry || entry.etag !== etag || typeof entry.data !== "string" || entry.data.length > 16384) return;
      let data;
      try { data = JSON.parse(entry.data); } catch { return; }
      // Blobs deletes by key. Auth uses fresh random keys, never reuses them,
      // and can only shorten a session. Expired records cannot be renewed.
      if (!expired(prefix, data, cutoff) || outOfTime()) return;
      await store.delete(key);
      result.removed++;
    }
    async function scan(prefix) {
      for await (const { blobs } of store.list({ prefix, paginate: true })) {
        if (!Array.isArray(blobs)) throw Error("Invalid listing.");
        for (let i = 0; i < blobs.length; i += 3) {
          if (outOfTime()) return;
          const batch = await Promise.allSettled(blobs.slice(i, i + 3).map(item => inspect(prefix, item)));
          if (batch.some(done => done.status === "rejected")) throw Error("Batch failed.");
        }
        if (outOfTime()) return;
      }
    }
    const scans = await Promise.allSettled([scan("pending-"), scan("session-")]);
    if (scans.some(done => done.status === "rejected")) throw Error("Scan failed.");
    return result;
  } catch {
    // Never put authentication data, keys or raw SDK diagnostics into logs.
    throw Error("Twitch expiry cleanup could not finish.");
  }
}

module.exports = { run };

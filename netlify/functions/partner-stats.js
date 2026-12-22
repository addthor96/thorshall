"use strict";

const { isAuthorized } = require("../lib/stats-auth");
const { getPartner } = require("../lib/partner-campaigns");

const API_URL = "https://portal.rainbetpartners.com/api/customer/v1/partner/report";
const CACHE_TTL_MS = 5 * 60 * 1000;
const COLUMNS = ["wager", "deposits_sum", "visits_count", "registrations_count", "first_deposits_count", "ggr", "ngr", "sb_ngr"];
const FIELD_MAP = {
  wager: "wager", deposits_sum: "deposits", visits_count: "visits",
  registrations_count: "registrations", first_deposits_count: "ftd",
  ggr: "ggr", ngr: "ngr", sb_ngr: "sbNgr"
};
const ALIASES = { ftd_count: "first_deposits_count", casino_ggr: "ggr", casino_ngr: "ngr" };
const CORE = ["wager", "deposits_sum", "visits_count", "registrations_count"];
const RANGES = new Set(["today", "7d", "month", "all"]);
const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Netlify-CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  Vary: "Cookie"
};

function json(statusCode, payload, extra = {}) {
  return { statusCode, headers: { ...HEADERS, ...extra }, body: JSON.stringify(payload) };
}

// UTC calendar ranges: "7d" includes today and the preceding six UTC dates.
// Every range ends now, not at a future midnight or in the browser's timezone.
function rangeDates(key, now = new Date()) {
  if (!RANGES.has(key) || !Number.isFinite(now.getTime())) throw new Error("Invalid report range");
  const from = new Date(now);
  from.setUTCHours(0, 0, 0, 0);
  if (key === "7d") from.setUTCDate(from.getUTCDate() - 6);
  if (key === "month") from.setUTCDate(1);
  if (key === "all") from.setTime(Date.parse("2019-01-01T00:00:00.000Z"));
  return { key, from: from.toISOString(), to: now.toISOString() };
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cleanNumber(value, depth = 0) {
  if (depth > 3) return null;
  if (isObject(value)) {
    if (Object.hasOwn(value, "amount")) return cleanNumber(value.amount, depth + 1);
    if (Object.hasOwn(value, "value")) return cleanNumber(value.value, depth + 1);
    return null;
  }
  if (typeof value !== "number" && typeof value !== "string") return null;
  const normalized = typeof value === "string" ? value.replace(/,/g, "").trim() : value;
  if (normalized === "") return null;
  const result = Number(normalized);
  return Number.isFinite(result) ? result : null;
}

function parseMetricValue(value, depth = 0) {
  if (depth > 3) throw new Error("Invalid report metric");
  // An explicit null means unavailable. Missing or nonnumeric values must not
  // be confused with that state, especially when all core totals are valid.
  if (value === null) return null;
  if (isObject(value)) {
    if (Object.hasOwn(value, "amount")) return parseMetricValue(value.amount, depth + 1);
    if (Object.hasOwn(value, "value")) return parseMetricValue(value.value, depth + 1);
  }
  const result = cleanNumber(value);
  if (result === null) throw new Error("Invalid report metric");
  return result;
}

// Both plain objects and inline named cells are used by the reporting API.
// Keep the campaign dimension until the requested row has been selected.
function reportRow(raw, expected) {
  if (isObject(raw)) return raw;
  if (!Array.isArray(raw) || !raw.length) throw new Error("Invalid report row");
  const row = Object.create(null);
  for (const cell of raw) {
    if (!isObject(cell)) throw new Error("Invalid report cell");
    checkScope(cell, expected);
    const keys = ["name", "key", "column"].filter(key => Object.hasOwn(cell, key));
    const key = cell[keys[0]];
    if (keys.length !== 1 || typeof key !== "string" || !key || Object.hasOwn(row, key)
        || Object.hasOwn(cell, "value") === Object.hasOwn(cell, "amount")) throw new Error("Ambiguous report cell");
    row[key] = Object.hasOwn(cell, "value") ? cell.value : cell.amount;
  }
  return row;
}

function metricsOf(row) {
  const metrics = {};
  for (const [key, value] of Object.entries(row)) {
    const name = Object.hasOwn(ALIASES, key) ? ALIASES[key] : key;
    if (!Object.hasOwn(FIELD_MAP, name)) continue;
    const field = FIELD_MAP[name];
    if (Object.hasOwn(metrics, field)) throw new Error("Duplicate report metric");
    metrics[field] = parseMetricValue(value);
  }
  if (!CORE.every(name => metrics[FIELD_MAP[name]] != null)) throw new Error("Incomplete report totals");
  return Object.fromEntries(Object.values(FIELD_MAP).map(key => [key, metrics[key] ?? null]));
}

function campaignOf(row) {
  const fields = ["campaign_id", "campaignId"].filter(key => Object.hasOwn(row, key));
  if (!fields.length) return null;
  const id = row[fields[0]];
  if (fields.length !== 1 || !(typeof id === "string" || Number.isSafeInteger(id)) ||
      !/^[1-9]\d*$/.test(String(id))) throw new Error("Invalid campaign");
  return String(id);
}

function checkScope(row, expected) {
  for (const source of [row, row.meta, row.filters, row.meta?.filters]) {
    if (!isObject(source)) continue;
    const id = campaignOf(source);
    if (hasErrors(source) || (id && id !== expected) ||
        ["account", "all", "all_campaigns"].includes(String(source.scope).toLowerCase())) throw new Error("Report scope mismatch");
    for (const name of ["campaign_ids", "campaign_ids[]", "campaignIds"]) {
      if (!Object.hasOwn(source, name)) continue;
      const ids = source[name];
      if (!Array.isArray(ids) || ids.length !== 1 || campaignOf({ campaign_id: ids[0] }) !== expected) {
        throw new Error("Campaign filter mismatch");
      }
    }
  }
}

function hasErrors(object) {
  if (object.ok === false || object.success === false) return true;
  return [object.error, object.errors].some(value => {
    if (Array.isArray(value)) return value.length > 0;
    if (isObject(value)) return Object.keys(value).length > 0;
    return Boolean(value);
  });
}

function reportEnvelopes(data) {
  if (!isObject(data)) throw new Error("Invalid report response");
  const queue = [data];
  const result = [];
  while (queue.length && result.length < 12) {
    const current = queue.shift();
    if (hasErrors(current)) throw new Error("Report returned an error");
    result.push(current);
    // Only documented report containers; never search arbitrary user rows for
    // a first matching metric and mistake it for the campaign's total.
    for (const key of ["data", "result", "rows"]) {
      if (isObject(current[key])) queue.push(current[key]);
    }
  }
  if (queue.length) throw new Error("Too many report containers");
  return result;
}

function explicitlyEmpty(envelopes) {
  // Contradictory counts, nonempty rows, or malformed totals cannot establish
  // an empty report even if another container happens to contain [].
  for (const envelope of envelopes) {
    for (const rows of [envelope.rows, envelope.rows?.data, envelope.data]) {
      if (Array.isArray(rows) && rows.length > 0) return false;
    }
    for (const field of ["total", "total_count", "count"]) {
      if (Object.hasOwn(envelope, field) && cleanNumber(envelope[field]) !== 0) return false;
    }
    if (isObject(envelope.pagination) && Object.hasOwn(envelope.pagination, "total") && cleanNumber(envelope.pagination.total) !== 0) return false;
    for (const field of ["totals", "summary"]) {
      if (!Object.hasOwn(envelope, field)) continue;
      const value = envelope[field];
      const empty = Array.isArray(value) && value.length === 0;
      const emptyData = isObject(value) && Array.isArray(value.data) && value.data.length === 0;
      if (!empty && !emptyData) return false;
    }
  }
  return envelopes.some(envelope => {
    const rows = Array.isArray(envelope.rows) ? envelope.rows
      : Array.isArray(envelope.rows?.data) ? envelope.rows.data
      : Array.isArray(envelope.data) ? envelope.data : null;
    if (!rows || rows.length !== 0) return false;
    const emptyTotals = Array.isArray(envelope.totals?.data) && envelope.totals.data.length === 0;
    const counts = [envelope.total, envelope.total_count, envelope.count, envelope.pagination?.total];
    const countIsZero = counts.some(value => cleanNumber(value) === 0);
    return emptyTotals || countIsZero;
  });
}

function extractReportMetrics(data, expected) {
  const envelopes = reportEnvelopes(data);
  let totals, groups, namedGroups = false;
  for (const envelope of envelopes) {
    checkScope(envelope, expected);
    for (const page of [envelope, envelope.pagination, envelope.meta?.pagination]) {
      if (!isObject(page)) continue;
      if ((Object.hasOwn(page, "current_page") && Number(page.current_page) !== 1) ||
          (Object.hasOwn(page, "total_pages") && Number(page.total_pages) !== 1 &&
           !(Number(page.total_pages) === 0 && Number(envelope.total_count) === 0))) throw new Error("Partial report");
    }
    for (const candidate of [envelope.totals, envelope.summary]) {
      if (candidate === undefined) continue;
      if (isObject(candidate)) checkScope(candidate, expected);
      let raw = candidate?.data ?? candidate;
      if (Array.isArray(raw) && !raw.length) continue;
      if (totals) throw new Error("Ambiguous totals");
      if (Array.isArray(raw) && raw.length === 1) raw = raw[0];
      const row = reportRow(raw, expected);
      checkScope(row, expected);
      totals = metricsOf(row);
    }
    for (const rows of [envelope.rows, envelope.data, envelope.result]) {
      if (!Array.isArray(rows) || !rows.length) continue;
      if (groups) throw new Error("Ambiguous groups");
      namedGroups = rows.some(Array.isArray);
      if (namedGroups && !rows.every(Array.isArray)) throw new Error("Mixed report formats");
      groups = rows.map(row => reportRow(row, expected));
    }
  }
  if (totals) {
    // Older ungrouped responses contain totals and sometimes one detail row.
    // A grouped response can also contain account-wide grand totals.
    const grouped = envelopes.some(item => [item, item.meta, item.filters, item.meta?.filters]
      .some(source => [source?.group_by, source?.["group_by[]"]].some(value => [value].flat().includes("campaign"))));
    if (grouped && !groups) throw new Error("Missing campaign groups");
    if (!groups) return totals;
    if (groups.length === 1 && !campaignOf(groups[0])) {
      checkScope(groups[0], expected);
      if (grouped) throw new Error("Missing campaign");
      // A single inline row with no grouping is sometimes the aggregate itself.
      if (namedGroups) {
        const metrics = metricsOf(groups[0]);
        if (Object.keys(metrics).some(key => metrics[key] !== totals[key])) throw new Error("Unscoped inline row");
      }
      return totals;
    }
    const ids = groups.map(campaignOf);
    if (ids.includes(null) || new Set(ids).size !== ids.length) throw new Error("Ambiguous campaign rows");
    const selected = groups[ids.indexOf(expected)];
    if (!selected || ["date", "brand_id", "promo_id", "player_id"].some(key => Object.hasOwn(selected, key))) {
      throw new Error("Campaign total missing");
    }
    checkScope(selected, expected);
    const metrics = metricsOf(selected);
    if (groups.length === 1 && Object.keys(metrics).some(key => metrics[key] !== totals[key])) throw new Error("Campaign totals disagree");
    return metrics;
  }
  if (!groups && explicitlyEmpty(envelopes)) {
    return Object.fromEntries(Object.values(FIELD_MAP).map(field => [field, 0]));
  }
  throw new Error("Report totals not found");
}

function authCandidates(token) {
  const cleaned = String(token || "").trim();
  if (!cleaned) return [];
  return /^(Bearer|Token)\s+/i.test(cleaned) ? [cleaned] : [cleaned, `Bearer ${cleaned}`];
}

// These categories are the only details from a failed request allowed in logs.
class ReportFailure extends Error {}

async function fetchPartnerReport(partner, range, token, fetchImpl, wait) {
  const params = new URLSearchParams({
    async: "false", from: range.from, to: range.to,
    exchange_rates_date: "2019-01-01", conversion_currency: "USD"
  });
  COLUMNS.forEach(column => params.append("columns[]", column));
  params.append("campaign_ids[]", partner.campaignId);
  const candidates = authCandidates(token);
  let retriedRateLimit = false;
  for (let index = 0; index < candidates.length; index += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7500);
    try {
      const response = await fetchImpl(`${API_URL}?${params}`, {
        method: "GET", headers: { Accept: "application/json", Authorization: candidates[index] },
        signal: controller.signal
      });
      if (response.status === 429 && !retriedRateLimit) {
        retriedRateLimit = true;
        await wait(1200);
        index -= 1; // Retry the same auth format, at most once per report.
        continue;
      }
      if ([401, 403].includes(response.status)) continue;
      if (response.status === 429) throw new ReportFailure("rate limit");
      if (!response.ok) throw new ReportFailure("upstream error");
      const body = await response.text();
      try {
        return extractReportMetrics(JSON.parse(body), partner.campaignId);
      } catch {
        throw new ReportFailure("invalid report");
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new ReportFailure("authorization");
}

// Dependency injection keeps the access boundary and upstream behavior testable
// without real API credentials or live submissions.
function createHandler({ authorize = isAuthorized, fetchImpl = (...args) => fetch(...args), now = () => new Date(), getToken = () => process.env.RAINBET_STATISTIC_TOKEN, cache = new Map(), wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  return async function handler(event = {}) {
    if (event.httpMethod !== "GET") return json(405, { ok: false, error: "Method not allowed." }, { Allow: "GET" });
    const query = event.queryStringParameters || {};
    if (Object.keys(query).some(key => !["partner", "range"].includes(key))) {
      return json(400, { ok: false, error: "Unsupported report parameter." });
    }
    const partner = getPartner(query.partner);
    if (!partner) return json(404, { ok: false, error: "Partner dashboard not found." });

    // Authorization MUST precede token use, any cached result, and every API call.
    let allowed = false;
    try { allowed = authorize(event, partner.code); } catch { /* malformed session */ }
    if (!allowed) return json(401, { ok: false, error: "Sign in to view this dashboard." }, { "WWW-Authenticate": "StatsSession" });

    const key = String(query.range || "month").toLowerCase();
    if (!RANGES.has(key)) return json(400, { ok: false, error: "Invalid report range." });
    const token = getToken();
    if (!String(token || "").trim()) return json(503, { ok: false, error: "Campaign reporting is not configured yet." });
    const current = now();
    const range = rangeDates(key, current);
    const cacheKey = `${partner.code}:${partner.campaignId}:${key}:${range.from}:${range.to.slice(0, 10)}`;
    const cached = cache.get(cacheKey);
    if (cached && current.getTime() >= cached.time && current.getTime() - cached.time < CACHE_TTL_MS) {
      return json(200, { ...cached.payload, cached: true });
    }

    try {
      const metrics = await fetchPartnerReport(partner, range, token, fetchImpl, wait);
      const payload = {
        ok: true,
        partner: { code: partner.code, name: partner.name, campaignId: partner.campaignId, landingPath: partner.landingPath, campaignUrl: partner.campaignUrl },
        range, metrics, updated: now().toISOString(), cached: false
      };
      // Bound warm-instance memory and discard expired entries. No shared CDN
      // caching is used; the local cache remains behind the same access check.
      for (const [entryKey, entry] of cache) {
        if (current.getTime() - entry.time >= CACHE_TTL_MS) cache.delete(entryKey);
      }
      cache.set(cacheKey, { time: current.getTime(), payload });
      return json(200, payload);
    } catch (error) {
      // Never send upstream bodies, account tokens, or raw exceptions to clients or logs.
      console.warn("Partner report unavailable", error instanceof ReportFailure ? error.message : "request failed");
      return json(502, { ok: false, error: "Campaign statistics are temporarily unavailable. Please try again shortly." });
    }
  };
}

exports.handler = createHandler();
exports.createHandler = createHandler;
exports.rangeDates = rangeDates;
exports.extractReportMetrics = extractReportMetrics;

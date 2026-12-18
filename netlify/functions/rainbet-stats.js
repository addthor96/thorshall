"use strict";

const { fetchReport, jsonResponse } = require("../lib/rainbet-client");

// Public homepage widget. Keep the response independent of any signed-in account.
exports.handler = async function (event = {}) {
  if (event.httpMethod !== "GET") return jsonResponse(405, { ok: false }, { Allow: "GET" });
  const token = process.env.RAINBET_STATISTIC_TOKEN;
  const unavailable = { ok: false, available: false, error: "Statistics temporarily unavailable." };
  if (!token) return jsonResponse(503, unavailable);

  try {
    const report = await fetchReport({ token, totalsOnly: true });
    const metrics = {};
    for (const key of ["wager", "deposits", "visits", "registrations"]) {
      metrics[key] = Number.isFinite(report[key]) ? report[key] : null;
    }
    return jsonResponse(200, {
      ok: true, available: true, ...metrics, updated: new Date().toISOString()
    });
  } catch {
    return jsonResponse(502, unavailable);
  }
};

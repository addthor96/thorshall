"use strict";

const { isAuthorized, unauthorized } = require("./stats-auth");

const headers = Object.freeze({
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Netlify-CDN-Cache-Control": "no-store",
  "Vary": "Cookie",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Content-Type-Options": "nosniff"
});

// The handler owns its scope. Never derive it from the request or a campaign query.
function privateReport(scope, read) {
  return async function handler(event = {}) {
    if (event.httpMethod !== "GET") {
      return { statusCode: 405, headers: { ...headers, Allow: "GET" }, body: "" };
    }
    // Check every request before reading even a warm in-memory report.
    if (!isAuthorized(event, scope)) {
      const denial = unauthorized();
      return { ...denial, headers: { ...denial.headers, ...headers } };
    }
    const result = await read(event);
    return { ...result, headers: { ...result.headers, ...headers } };
  };
}

module.exports = { privateReport };

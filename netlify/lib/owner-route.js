"use strict";
const {createHmac} = require("node:crypto");
// Private bookmark, independent of the authentication checks on every request.
function ownerPath() {
  const key = process.env.STATS_SESSION_SECRET || process.env.DASHBOARD_SESSION_SECRET || "";
  if (key.length < 32) return "/unconfigured"; // No session can be authorized without a signing key.
  return "/r/" + createHmac("sha256",key).update("thorshall:owner-location:v1").digest("hex").slice(0,40);
}
function matchesOwnerPage(event) {
  if (event.rawUrl) {
    try {
      const url = new URL(event.rawUrl);
      return url.origin === "https://thorshall.gg" && url.pathname === ownerPath();
    } catch { return false; }
  }
  return event.path === ownerPath();
}
module.exports = { ownerPath, matchesOwnerPage };

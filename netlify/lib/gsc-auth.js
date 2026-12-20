"use strict";

const crypto = require("node:crypto");
const auth = require("./stats-auth");

function legacySecret() {
  return process.env.DASHBOARD_SESSION_SECRET || process.env.GSC_OAUTH_STATE_SECRET || "";
}

function legacyConfigured() {
  return Boolean(process.env.DASHBOARD_PASSWORD && legacySecret());
}

function configured() {
  return auth.isConfigured("admin") || legacyConfigured();
}

function sign(payload) {
  return crypto.createHmac("sha256", legacySecret()).update(payload).digest("base64url");
}

function loginCookie(password) {
  if (!password) return "";
  if (auth.authenticate(password, "admin") === "admin") return auth.sessionCookie("admin");
  // A distinct Search Console password still grants only Search Console access.
  if (!legacyConfigured() || !auth.safeEqual(password, process.env.DASHBOARD_PASSWORD)) return "";
  const exp = Math.floor(Date.now() / 1000) + auth.SESSION_SECONDS;
  const payload = Buffer.from(JSON.stringify({ exp })).toString("base64url");
  return `${auth.GSC_COOKIE}=${payload}.${sign(payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${auth.SESSION_SECONDS}`;
}

function authorized(event) {
  if (auth.isConfigured("admin") && auth.isAuthorized(event, "admin")) return true;
  if (!legacyConfigured()) return false;
  const token = auth.readCookie(event.headers?.cookie || event.headers?.Cookie, auth.GSC_COOKIE);
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined || !auth.safeEqual(sign(payload), signature)) return false;
  try {
    // Only accept the legacy expiry-only format, even when signing keys coincide.
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Object.keys(data).length === 1 && Number.isSafeInteger(data.exp) &&
      data.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function reportAccess(event) {
  if (authorized(event)) return true;
  const key = process.env.GSC_AI_ACCESS_KEY;
  const supplied = event.queryStringParameters?.key;
  return Boolean(legacyConfigured() && key && supplied && auth.safeEqual(supplied, key));
}

module.exports = { configured, loginCookie, authorized, reportAccess };

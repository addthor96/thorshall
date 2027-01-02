"use strict";

const crypto = require("crypto");
const { partners } = require("./partner-campaigns");

const COOKIE_NAME = "th_stats_session";
const SMT_COOKIE = "__Host-smt_session";
const GSC_COOKIE = "th_gsc_session";
const RESUME_COOKIE = "__Host-th_owner_resume";
const SESSION_SECONDS = 60 * 60 * 8;
const TWITCH_GRANT_SECONDS = 15 * 60;
// Verified Twitch account. Neither a renamed account nor an environment
// override may transfer admin rights to another Twitch ID.
const TWITCH_OWNER_ID = "472349094";
const TWITCH_OWNER_LOGIN = "4ddthor";
const CREATOR_ACCESS = new Set(["manuel", "piyush", "radhika", "arshan", "mithra", "ayush", ...Object.keys(partners)]);
const VALID_ACCESS = new Set(["admin", ...CREATOR_ACCESS]);

function adminPassword() {
  return process.env.STATS_ADMIN_PASSWORD || process.env.STATS_DASHBOARD_PASSWORD || process.env.DASHBOARD_PASSWORD || "";
}

function creatorPassword(creator) {
  const access = String(creator || "").toLowerCase();
  return CREATOR_ACCESS.has(access) ? process.env[`STATS_PASSWORD_${access.toUpperCase()}`] || "" : "";
}

function secret() {
  return process.env.STATS_SESSION_SECRET || process.env.DASHBOARD_SESSION_SECRET || "";
}

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function sign(value) {
  return crypto.createHmac("sha256", secret()).update(value).digest("base64url");
}

function createSession(access = "admin") {
  const normalized = String(access).toLowerCase();
  if (!VALID_ACCESS.has(normalized)) throw new Error("Invalid statistics access scope");
  const payload = Buffer.from(JSON.stringify({
    access: normalized,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS
  })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function sessionCookie(access) {
  return `${COOKIE_NAME}=${encodeURIComponent(createSession(access))}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}`;
}

// A Twitch grant is valid only with the exact browser session used to open
// Admin. Changing the owner, Twitch client or browser session invalidates it.
function twitchOwnerId() {
  return isConfigured("admin") ? TWITCH_OWNER_ID : "";
}

// Only pass the server-verified Twitch profile here. A display name or a
// matching login on its own never determines ownership.
function isTwitchOwner(viewer) {
  const id = twitchOwnerId();
  return Boolean(id && viewer?.id === id && viewer.login === TWITCH_OWNER_LOGIN);
}

function twitchBinding(event) {
  const owner = twitchOwnerId();
  const client = process.env.TWITCH_CLIENT_ID;
  if (!owner || !client || !/^[A-Za-z0-9]{4,100}$/.test(client)) return "";
  const header = event?.headers?.cookie || event?.headers?.Cookie || "";
  const name = "thorshall_twitch_session";
  const matches = header.split(";").filter(item => item.split("=")[0].trim() === name);
  const supplied = readCookie(header, name);
  if (matches.length !== 1 || !/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/.test(supplied)) return "";
  return sign("twitch-owner-v3:" + client + ":" + owner + ":" + TWITCH_OWNER_LOGIN + ":" + supplied);
}

// Only the owner bridge calls this, after a fresh server-to-server Twitch check.
function twitchAdminCookie(event, verifiedViewer, expiresAt, renewable = false) {
  if (!isTwitchOwner(verifiedViewer)) return "";
  const binding = twitchBinding(event);
  const now = Math.floor(Date.now() / 1000);
  const exp = Math.min(now + TWITCH_GRANT_SECONDS, Math.floor(expiresAt / 1000));
  if (!binding || !Number.isSafeInteger(exp) || exp <= now) return "";
  const payload = Buffer.from(JSON.stringify({ access: "admin", exp, twitch: binding, ...(renewable ? { renewable: true } : {}) })).toString("base64url");
  return `${COOKIE_NAME}=${payload}.${sign(payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${exp - now}`;
}

// Only an explicit Admin click sets this marker. It cannot authorize reads or
// writes. Renewal still needs the matching live Twitch session and a fresh check.
function resumeCookie(event) {
  const binding = twitchBinding(event);
  if (!binding) return "";
  return `${RESUME_COOKIE}=${sign("resume-admin-v1:" + binding)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`;
}

function canResumeAdmin(event) {
  const marker = readCookie(event?.headers?.cookie || event?.headers?.Cookie, RESUME_COOKIE);
  const binding = marker && twitchBinding(event);
  return Boolean(binding && safeEqual(marker, sign("resume-admin-v1:" + binding)));
}

function renewableGrantSeconds(event) {
  const session = validatedSession(event);
  return session?.twitch && session.renewable ? session.exp - Math.floor(Date.now() / 1000) : 0;
}

function expiredCookie(name) {
  return `${name}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

function readCookie(header, name) {
  let value = "";
  let seen = false;
  for (const item of String(header || "").split(";")) {
    const index = item.indexOf("=");
    if (index < 0) continue;
    if (item.slice(0, index).trim() === name) {
      if (seen) return "";
      seen = true;
      try { value = decodeURIComponent(item.slice(index + 1).trim()); }
      catch { return ""; }
    }
  }
  return value;
}

function isConfigured(access = "admin") {
  const normalized = String(access).toLowerCase();
  const signingSecret = secret();
  if (signingSecret.length < 32 || !VALID_ACCESS.has(normalized)) return false;
  return Boolean(adminPassword() || creatorPassword(normalized));
}

function authenticate(supplied, requestedAccess) {
  const normalized = String(requestedAccess || "admin").toLowerCase();
  if (!isConfigured(normalized)) return "";
  const master = adminPassword();
  if (master && safeEqual(supplied, master)) return "admin";
  const individual = creatorPassword(normalized);
  if (individual && safeEqual(supplied, individual)) return normalized;
  return "";
}

function validatedSession(event) {
  if (secret().length < 32) return null;
  const token = readCookie(event?.headers?.cookie || event?.headers?.Cookie, COOKIE_NAME);
  const parts = String(token).split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  if (!payload || !signature || !safeEqual(sign(payload), signature)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const access = String(decoded.access || "").toLowerCase();
    if (!VALID_ACCESS.has(access) || !Number.isSafeInteger(decoded.exp) || decoded.exp <= Math.floor(Date.now() / 1000)) return null;
    if (Object.hasOwn(decoded, "twitch")) {
      const binding = twitchBinding(event);
      if (!binding || access !== "admin" || typeof decoded.twitch !== "string" || !safeEqual(decoded.twitch, binding)) return null;
      // An in-flight renewal completing after Admin sign-out cannot undo it.
      if (decoded.renewable && !canResumeAdmin(event)) return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function sessionAccess(event) {
  return String(validatedSession(event)?.access || "").toLowerCase();
}

function isTwitchGrant(event) {
  return Boolean(validatedSession(event)?.twitch);
}

function isAuthorized(event, requiredAccess = "admin") {
  const required = String(requiredAccess).toLowerCase();
  if (!VALID_ACCESS.has(required)) return false;
  const access = sessionAccess(event);
  return access === "admin" || access === required;
}

function unauthorized() {
  return {
    statusCode: 401,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "WWW-Authenticate": "StatsSession"
    },
    body: JSON.stringify({
      ok: false,
      error: "Authentication required.",
      login: "/.netlify/functions/stats-session"
    })
  };
}

module.exports = {
  COOKIE_NAME,
  SMT_COOKIE,
  GSC_COOKIE,
  RESUME_COOKIE,
  resumeCookie,
  canResumeAdmin,
  renewableGrantSeconds,
  SESSION_SECONDS,
  sessionCookie,
  twitchOwnerId,
  isTwitchOwner,
  twitchAdminCookie,
  isTwitchGrant,
  expiredCookie,
  readCookie,
  adminPassword,
  authenticate,
  createSession,
  creatorPassword,
  isAuthorized,
  isConfigured,
  safeEqual,
  sessionAccess,
  unauthorized
};

"use strict";

const {
  COOKIE_NAME,
  SMT_COOKIE,
  GSC_COOKIE,
  RESUME_COOKIE,
  authenticate,
  sessionCookie,
  expiredCookie,
  readCookie,
  isAuthorized,
  isConfigured
} = require("../lib/stats-auth");
const { partners, getPartner } = require("../lib/partner-campaigns");

const {ownerPath} = require("../lib/owner-route.js");
const RETURN_ACCESS = new Map([
  ["/admin", "admin"],
  ["/admin/7smt", "admin"],
  ["/admin?view=hunts", "admin"],
  ["/manuel-stats1", "manuel"],
  ["/piyush-stats1", "piyush"],
  ["/radhika-stats1", "radhika"],
  ["/arshan-stats1", "arshan"],
  ["/partners", "mithra"],
  ["/ayush", "ayush"],
  ...Object.values(partners).map(partner => [partner.dashboardPath, partner.code])
]);

function safeReturn(value) {
  const path = String(value || "").trim();
  const workspace = ownerPath();
  if ([workspace,workspace+"/7smt",workspace+"?view=hunts"].includes(path)) return path;
  return RETURN_ACCESS.has(path) ? path : "/";
}

function requestedAccess(returnTo) {
  return RETURN_ACCESS.get(returnTo) || "admin";
}

function displayName(access) {
  const partner = getPartner(access);
  if (partner) return `${partner.code.toUpperCase()} · ${partner.name}`;
  return access === "admin" ? "Partner" : `${access.charAt(0).toUpperCase()}${access.slice(1)}`;
}

function parseForm(body) {
  return new URLSearchParams(String(body || ""));
}

function headers(extra = {}) {
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Netlify-CDN-Cache-Control": "no-store",
    "CDN-Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "X-Frame-Options": "DENY",
    // Native same-origin form POSTs need their Origin; no-referrer makes it null.
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'self'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    ...extra
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function loginPage(returnTo, access, message = "") {
  const notice = message ? `<p class="notice">${escapeHtml(message)}</p>` : "";
  const label = displayName(access);
  const campaignAdmin = returnTo === "/admin/7smt" || returnTo === ownerPath()+"/7smt";
  const ownerHub = access === "admin" || returnTo === "/admin" || campaignAdmin || returnTo === "/admin?view=hunts";
  const title = campaignAdmin ? "T7 · Campaign admin" : ownerHub ? "Thor's Hall Admin" : `Private ${escapeHtml(label)} Statistics`;
  const heading = ownerHub ? "Admin sign-in" : `Private ${escapeHtml(label)} statistics`;
  const description = campaignAdmin ? "Sign in with your admin password to manage the SoccerMatchToday dashboard." : ownerHub ? "Enter your owner password to manage partners, campaigns, payment records and bonus hunts." : "Enter the password assigned to this statistics page.";
  const actionLabel = campaignAdmin ? "Open dashboard" : ownerHub ? "Open admin" : "Open statistics";
  const accessLabel = ownerHub ? "Owner access only · expires after 8 hours" : "Access is limited to this creator · expires after 8 hours";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>${title} | Thor's Hall</title><style>:root{color-scheme:dark;--gold:#efc865;--line:#624923;--muted:#b8aa94}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:22px;background:radial-gradient(circle at 50% 0,#2d1d0d,#070504 52%);font-family:Inter,Arial,sans-serif;color:#f7f0e5}.card{width:min(450px,100%);padding:34px;border:1px solid var(--line);border-radius:22px;background:linear-gradient(180deg,#1d160e,#100d09);box-shadow:0 30px 90px #000}.brand{color:var(--gold);font:900 13px Georgia,serif;letter-spacing:.18em;text-transform:uppercase}h1{margin:11px 0 9px;font:900 34px/1.05 Georgia,serif;color:#ffe5a0}.sub{color:var(--muted);line-height:1.55}label{display:block;margin:22px 0 7px;color:#e0cc9d;font-weight:800}input{width:100%;padding:14px;border:1px solid #725628;border-radius:11px;background:#090806;color:#fff;font-size:16px}button{width:100%;margin-top:13px;padding:14px;border:0;border-radius:11px;background:linear-gradient(180deg,#f5d77d,#c99837);color:#211504;font-weight:900;cursor:pointer}.notice{padding:11px;border:1px solid #8d3f35;border-radius:10px;background:#2b1310;color:#ffd5cf}.small{margin-top:17px;color:#8f826f;font-size:12px;text-align:center}</style></head><body><main class="card"><div class="brand"><img style="vertical-align:middle;margin-right:9px" src="/img/hall-hammer.png" alt="" width="31" height="31">Thor's Hall</div><h1>${heading}</h1><p class="sub">${description}</p>${notice}<form method="post" action="/.netlify/functions/stats-session"><input type="hidden" name="return" value="${escapeHtml(returnTo)}"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit">${actionLabel}</button></form><div class="small">${accessLabel}</div></main></body></html>`;
}

exports.handler = async function (event) {
  const query = event.queryStringParameters || {};
  const method = String(event.httpMethod || "GET").toUpperCase();

  if (!["GET", "POST"].includes(method)) {
    return { statusCode: 405, headers: headers({ Allow: "GET, POST" }), body: "Method not allowed." };
  }
  if (method === "POST") {
    const origin = event.headers?.origin || event.headers?.Origin;
    const host = event.headers?.host || event.headers?.Host;
    // HTML form posts are same-origin. Reject a supplied cross-site Origin.
    if (event.headers?.["sec-fetch-site"] === "cross-site" || (host && !origin) || origin && (!host || origin !== `https://${host}`)) {
      return { statusCode: 403, headers: headers(), body: "Please sign in from this website." };
    }
    if (String(event.body || "").length > 8192) {
      return { statusCode: 413, headers: headers(), body: "Request too large." };
    }
  }

  if (query.logout === "1") {
    // Do not fall back into a separate viewer session after signing out.
    const cookies = event.headers?.cookie || event.headers?.Cookie;
    const other = [SMT_COOKIE, GSC_COOKIE, RESUME_COOKIE].filter(name => readCookie(cookies, name));
    if (other.length) {
      return {
        statusCode: 303,
        headers: headers({ Location: "/" }),
        multiValueHeaders: { "Set-Cookie": [COOKIE_NAME, ...other].map(expiredCookie) },
        body: ""
      };
    }
    return {
      statusCode: 303,
      headers: headers({
        Location: "/",
        "Set-Cookie": expiredCookie(COOKIE_NAME)
      }),
      body: ""
    };
  }

  const form = method === "POST" ? parseForm(event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body) : null;
  const returnTo = safeReturn(form?.get("return") || query.return);
  const access = requestedAccess(returnTo);

  if (!isConfigured(access)) {
    return {
      statusCode: 503,
      headers: headers(),
      body: loginPage(returnTo, access, "This statistics login is not configured in Netlify.")
    };
  }

  // Resolve legacy return hints only after successful authentication.
  const destination = () => returnTo.replace(/^\/admin(?=$|[/?])/, ownerPath());
  if (isAuthorized(event, access)) {
    return { statusCode: 303, headers: headers({ Location: destination() }), body: "" };
  }

  if (method === "POST") {
    const grantedAccess = authenticate(form.get("password") || "", access);
    if (grantedAccess) {
      return {
        statusCode: 303,
        headers: headers({
          Location: destination(),
          "Set-Cookie": sessionCookie(grantedAccess)
        }),
        body: ""
      };
    }
    return { statusCode: 401, headers: headers(), body: loginPage(returnTo, access, "Incorrect password for this statistics page.") };
  }

  return { statusCode: 200, headers: headers(), body: loginPage(returnTo, access) };
};

exports.config = {
  path: "/.netlify/functions/stats-session",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] }
};

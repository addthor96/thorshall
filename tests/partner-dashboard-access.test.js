"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// Test-only values. Production credentials belong in Netlify environment variables.
process.env.STATS_SESSION_SECRET = "test-only-session-secret-not-for-production";
process.env.STATS_ADMIN_PASSWORD = "test-only-admin-password";
process.env.STATS_PASSWORD_T2 = "test-only-t2-password";
process.env.STATS_PASSWORD_T1 = "test-only-t1-password";
process.env.STATS_PASSWORD_T3 = "test-only-t3-password";
process.env.STATS_PASSWORD_T4 = "test-only-t4-password";
process.env.STATS_PASSWORD_T5 = "test-only-t5-password";
process.env.STATS_PASSWORD_T6 = "test-only-t6-password";
process.env.STATS_PASSWORD_ADITYA = "test-only-aditya-password";
process.env.STATS_PASSWORD_MANUEL = "test-only-manuel-password";

const auth = require("../netlify/lib/stats-auth");
const { handler: login } = require("../netlify/functions/stats-session");
const { handler: dashboard } = require("../netlify/functions/partner-dashboard");

function event(access, extra = {}) {
  return {
    httpMethod: "GET", path: "/t2-dashboard", queryStringParameters: { partner: "t2" },
    headers: access ? { cookie: `${auth.COOKIE_NAME}=${auth.createSession(access)}` } : {},
    ...extra
  };
}

test("T2 password creates only T2 access; admin and legacy logins retain their scopes", () => {
  assert.equal(auth.authenticate("test-only-t1-password", "t1"), "t1");
  assert.equal(auth.authenticate("test-only-t1-password", "t2"), "");
  assert.equal(auth.authenticate("test-only-t2-password", "t1"), "");
  assert.equal(auth.authenticate("test-only-admin-password", "t1"), "admin");
  assert.equal(auth.authenticate("test-only-t2-password", "t2"), "t2");
  assert.equal(auth.authenticate("test-only-t2-password", "aditya"), "");
  assert.equal(auth.authenticate("test-only-t2-password", "admin"), "");
  assert.equal(auth.authenticate("test-only-aditya-password", "t2"), "");
  assert.equal(auth.authenticate("test-only-aditya-password", "aditya"), "");
  assert.equal(auth.authenticate("test-only-manuel-password", "manuel"), "manuel");
  assert.equal(auth.authenticate("test-only-admin-password", "t2"), "admin");
});

for (const subject of [
  { code: "t3", name: "Vinod Nampally", campaignId: "89590", campaignUrl: "https://playrainbet.com/twf35cati" },
  { code: "t4", name: "Haffiz Pareed", campaignId: "178627", campaignUrl: "https://playrainbet.com/tmvh9nqaf" },
  { code: "t5", name: "Rahul Sharma", campaignId: "181157", campaignUrl: "https://playrainbet.com/tgwmh9npi" },
  { code: "t6", name: "Onyenankeya George", campaignId: "181558", campaignUrl: "https://playrainbet.com/tw9inoehu" }
]) {
  const others = ["t1", "t2", "t3", "t4", "t5", "t6"].filter(code => code !== subject.code);
  const dashboardPath = `/${subject.code}-dashboard`;
  const password = `test-only-${subject.code}-password`;

test(`${subject.code.toUpperCase()} password and session stay limited to ${subject.name}'s dashboard`, async () => {
  assert.equal(auth.authenticate(password, subject.code), subject.code);
  assert.equal(auth.authenticate("test-only-admin-password", subject.code), "admin");
  for (const other of [...others, "admin"]) {
    assert.equal(auth.authenticate(password, other), "");
    assert.equal(auth.isAuthorized(event(subject.code), other), false);
  }
  for (const other of others) {
    assert.equal(auth.authenticate(`test-only-${other}-password`, subject.code), "");
    assert.equal(auth.isAuthorized(event(other), subject.code), false);
    assert.equal((await dashboard(event(subject.code, { path: `/${other}-dashboard`, queryStringParameters: { partner: other } }))).statusCode, 303);
  }
  const route = { path: dashboardPath, queryStringParameters: { partner: subject.code } };
  for (const access of [null, ...others, "manuel"]) {
    const result = await dashboard(event(access, route));
    assert.equal(result.statusCode, 303);
    assert.equal(result.headers.Location, `/.netlify/functions/stats-session?return=${encodeURIComponent(dashboardPath)}`);
    assert.equal(result.body, "");
  }
  for (const access of [subject.code, "admin"]) {
    const result = await dashboard(event(access, route));
    assert.equal(result.statusCode, 200);
    assert.ok(result.body.includes(subject.name));
    assert.ok(result.body.includes(subject.campaignId));
    assert.ok(result.body.includes(subject.campaignUrl));
    assert.match(result.headers["Cache-Control"], /private, no-store/);
    assert.equal(result.headers["Netlify-CDN-Cache-Control"], "no-store");
    assert.equal(result.headers.Vary, "Cookie");
    assert.match(result.headers["X-Robots-Tag"], /noindex/);
    assert.equal(result.headers["X-Frame-Options"], "DENY");
  }
});

test(`${subject.code.toUpperCase()} login returns a scoped secure cookie and preserves its intended route`, async () => {
  const page = await login({ httpMethod: "GET", headers: {}, queryStringParameters: { return: dashboardPath } });
  assert.ok(page.body.includes(`${subject.code.toUpperCase()} · ${subject.name}`));
  const response = await login({ httpMethod: "POST", headers: { origin: "https://thorshall.gg", host: "thorshall.gg" }, body: new URLSearchParams({ return: dashboardPath, password }).toString() });
  assert.equal(response.statusCode, 303);
  assert.equal(response.headers.Location, dashboardPath);
  assert.match(response.headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Strict/);
  const cookie = response.headers["Set-Cookie"].split(";")[0];
  assert.equal(auth.sessionAccess({ headers: { cookie } }), subject.code);
  assert.equal(auth.isAuthorized({ headers: { cookie } }, "admin"), false);
  for (const other of others) {
    const rejected = await login({ httpMethod: "POST", headers: {}, body: new URLSearchParams({ return: dashboardPath, password: `test-only-${other}-password` }).toString() });
    assert.equal(rejected.statusCode, 401);
    assert.equal(rejected.headers["Set-Cookie"], undefined);
  }
});

test(`${subject.code.toUpperCase()} dashboard routes reach the protected function and canonical URL without a slash loop`, () => {
  const rules = fs.readFileSync(path.join(__dirname, "../_redirects"), "utf8").split(/\r?\n/).map(line => line.trim().split(/\s+/));
  assert.ok(rules.some(([from, to, status]) => from === `${dashboardPath}.html` && to === dashboardPath && status === "301!"));
  assert.ok(rules.some(([from, to, status]) => from === dashboardPath && to === `/.netlify/functions/partner-dashboard?partner=${subject.code}` && status === "200!"));
  assert.equal(rules.some(([from, to, status]) => from === `${dashboardPath}/` && to === dashboardPath && /^301!?$/.test(status)), false);
  const headers = fs.readFileSync(path.join(__dirname, "../_headers"), "utf8").split(/\r?\n\s*\r?\n/);
  for (const route of [dashboardPath, `${dashboardPath}.html`]) {
    const block = headers.find(value => value.split(/\r?\n/)[0] === route);
    assert.ok(block, `Missing private headers for ${route}`);
    assert.match(block, /X-Robots-Tag:\s*noindex, nofollow, noarchive/);
    assert.match(block, /Cache-Control:\s*private, no-store/);
  }
});
}

test("retired partner credentials and already-issued signed sessions are rejected", async () => {
  assert.equal(auth.creatorPassword("aditya"), "");
  assert.equal(auth.isConfigured("aditya"), false);
  assert.equal(auth.authenticate("test-only-admin-password", "aditya"), "");
  assert.throws(() => auth.createSession("aditya"), /Invalid statistics access scope/);

  // Reproduce a previously issued, correctly signed session without minting a
  // newly allowed access scope. Retirement must invalidate old cookies too.
  const payload = Buffer.from(JSON.stringify({ access: "aditya", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.STATS_SESSION_SECRET).update(payload).digest("base64url");
  const headers = { cookie: `${auth.COOKIE_NAME}=${payload}.${signature}` };
  assert.equal(auth.sessionAccess({ headers }), "");
  for (const scope of ["admin", "t1", "t2", "t3", "t4", "t5", "t6", "manuel", "aditya"]) assert.equal(auth.isAuthorized({ headers }, scope), false);
  assert.equal((await dashboard(event(null, { headers }))).statusCode, 303);

  const oldReturn = await login({ httpMethod: "POST", headers: {}, body: new URLSearchParams({ return: "/aditya-stats1", password: "test-only-admin-password" }).toString() });
  assert.equal(oldReturn.statusCode, 303);
  assert.equal(oldReturn.headers.Location, "/");
  const oldPassword = await login({ httpMethod: "POST", headers: {}, body: new URLSearchParams({ return: "/aditya-stats1", password: "test-only-aditya-password" }).toString() });
  assert.equal(oldPassword.statusCode, 401);
  assert.equal(oldPassword.headers["Set-Cookie"], undefined);
});

test("T1 dashboard isolates campaign 130933 and permits master access", async () => {
  const extra = { path: "/t1-dashboard", queryStringParameters: { partner: "t1" } };
  for (const access of [null, "t2", "manuel"]) {
    const result = await dashboard(event(access, extra));
    assert.equal(result.statusCode, 303);
    assert.equal(result.headers.Location, "/.netlify/functions/stats-session?return=%2Ft1-dashboard");
  }
  for (const access of ["t1", "admin"]) {
    const result = await dashboard(event(access, extra));
    assert.equal(result.statusCode, 200);
    assert.match(result.body, /Motion review Agency/);
    assert.match(result.body, /130933/);
    assert.match(result.body, /https:\/\/playrainbet.com\/t5cni9vfb/);
  }
});

test("anonymous and other partner requests cannot read dashboard HTML", async () => {
  for (const access of [null, "radhika", "manuel"]) {
    const result = await dashboard(event(access));
    assert.equal(result.statusCode, 303);
    assert.equal(result.headers.Location, "/.netlify/functions/stats-session?return=%2Ft2-dashboard");
    assert.equal(result.body, "");
    assert.match(result.headers["Cache-Control"], /no-store/);
  }
});

test("T2 and admin can read T2 dashboard, protected responses are never shared-cacheable", async () => {
  for (const access of ["t2", "admin"]) {
    const result = await dashboard(event(access));
    assert.equal(result.statusCode, 200);
    assert.match(result.body, /Swagat Nayak/);
    assert.match(result.body, /150649/);
    assert.match(result.headers["Cache-Control"], /private, no-store/);
    assert.equal(result.headers["Netlify-CDN-Cache-Control"], "no-store");
    assert.equal(result.headers.Vary, "Cookie");
    assert.match(result.headers["X-Robots-Tag"], /noindex/);
    assert.equal(result.headers["X-Frame-Options"], "DENY");
  }
});

test("direct function URL also requires auth; unknown campaign is not selectable", async () => {
  assert.equal((await dashboard(event(null, { path: "/.netlify/functions/partner-dashboard" }))).statusCode, 303);
  assert.equal((await dashboard(event("t2", { path: "/.netlify/functions/partner-dashboard", queryStringParameters: { partner: "unknown" } }))).statusCode, 404);
  const known = await dashboard(event("t2", { queryStringParameters: { partner: "aditya", campaignId: "124604" } }));
  assert.equal(known.statusCode, 200);
  assert.match(known.body, /150649/);
});

test("tampered, malformed, expired and non-expiring cookies fail closed", () => {
  const signed = payload => {
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return encoded + "." + crypto.createHmac("sha256", process.env.STATS_SESSION_SECRET).update(encoded).digest("base64url");
  };
  for (const token of ["%broken", "bad.signature", auth.createSession("t2") + ".extra", signed({ access: "t2", exp: 1 }), signed({ access: "t2" }), signed({ access: "t2", exp: "not-a-time" })]) {
    assert.equal(auth.isAuthorized({ headers: { cookie: `${auth.COOKIE_NAME}=${token}` } }, "t2"), false);
  }
});

test("unconfigured signing key never grants access", () => {
  const valid = event("t2");
  const secret = process.env.STATS_SESSION_SECRET;
  process.env.STATS_SESSION_SECRET = "";
  try {
    assert.equal(auth.isConfigured("t2"), false);
    assert.equal(auth.isAuthorized(valid, "t2"), false);
  } finally { process.env.STATS_SESSION_SECRET = secret; }
});

test("T2 login returns scoped secure cookie and the intended route", async () => {
  const response = await login({ httpMethod: "POST", headers: { origin: "https://thorshall.gg", host: "thorshall.gg" }, body: new URLSearchParams({ return: "/t2-dashboard", password: "test-only-t2-password" }).toString() });
  assert.equal(response.statusCode, 303);
  assert.equal(response.headers.Location, "/t2-dashboard");
  assert.match(response.headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Strict/);
  assert.match(response.headers["Cache-Control"], /private, no-store/);
  const cookie = response.headers["Set-Cookie"].split(";")[0];
  assert.equal(auth.sessionAccess({ headers: { cookie } }), "t2");
  assert.equal(auth.isAuthorized({ headers: { cookie } }, "admin"), false);
});

test("login page preserves same-origin form Origin without allowing null or foreign origins", async () => {
  const page = await login({ httpMethod: "GET", headers: {}, queryStringParameters: { return: "/t2-dashboard" } });
  assert.equal(page.headers["Referrer-Policy"], "same-origin");
  const body = new URLSearchParams({ return: "/t2-dashboard", password: "test-only-t2-password" }).toString();
  for (const origin of ["null", "https://elsewhere.invalid", "https://thorshall.gg.elsewhere.invalid"]) {
    const response = await login({ httpMethod: "POST", headers: { origin, host: "thorshall.gg" }, body });
    assert.equal(response.statusCode, 403);
    assert.equal(response.headers["Set-Cookie"], undefined);
  }
});

test("login handles base64 form posts and rejects cross-origin forms", async () => {
  const body = new URLSearchParams({ return: "/t2-dashboard", password: "test-only-t2-password" }).toString();
  const good = await login({ httpMethod: "POST", headers: {}, isBase64Encoded: true, body: Buffer.from(body).toString("base64") });
  assert.equal(good.statusCode, 303);
  const blocked = await login({ httpMethod: "POST", headers: { origin: "https://elsewhere.invalid", host: "thorshall.gg" }, body });
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.headers["Set-Cookie"], undefined);
});

test("login does not redirect to supplied external locations", async () => {
  const result = await login({ httpMethod: "POST", headers: {}, body: new URLSearchParams({ return: "https://elsewhere.invalid", password: "test-only-admin-password" }).toString() });
  assert.equal(result.statusCode, 303);
  assert.equal(result.headers.Location, "/");
});

test("logout expires the cookie and unsupported methods are rejected", async () => {
  const result = await login(event("t2", { queryStringParameters: { logout: "1" } }));
  assert.match(result.headers["Set-Cookie"], /Max-Age=0/);
  assert.equal((await dashboard(event("t2", { httpMethod: "POST" }))).statusCode, 405);
  assert.equal((await login(event("t2", { httpMethod: "PUT" }))).statusCode, 405);
});

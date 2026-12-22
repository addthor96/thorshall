"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const auth = require("../netlify/lib/stats-auth");
const { partners } = require("../netlify/lib/partner-campaigns");
const { handler: login } = require("../netlify/functions/stats-session");

const pages = [
  ["/admin", "admin"],
  ["/admin?view=hunts", "admin"],
  ["/admin/7smt", "admin"],
  ["/manuel-stats1", "manuel"],
  ["/piyush-stats1", "piyush"],
  ["/radhika-stats1", "radhika"],
  ["/arshan-stats1", "arshan"],
  ["/partners", "mithra"],
  ["/ayush", "ayush"],
  ...Object.values(partners).map(({ dashboardPath, code }) => [dashboardPath, code])
];
const scopes = new Set(pages.map(([, scope]) => scope));
const password = scope => `fixture-only-${scope}-password`;

function configure(t) {
  const values = { STATS_SESSION_SECRET: "fixture-only-session-key-for-page-tests", STATS_ADMIN_PASSWORD: password("admin") };
  for (const scope of scopes) {
    if (scope !== "admin") values[`STATS_PASSWORD_${scope.toUpperCase()}`] = password(scope);
  }
  for (const [key, value] of Object.entries(values)) {
    const before = process.env[key];
    t.after(() => {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    });
    process.env[key] = value;
  }
}

function post(path, scope) {
  return login({
    httpMethod: "POST",
    headers: { origin: "https://thorshall.gg", host: "thorshall.gg" },
    body: new URLSearchParams({ return: path, password: password(scope) }).toString()
  });
}

test("admin sign-in at every standard login returns to the requested page with site-wide access", async t => {
  configure(t);
  for (const [path] of pages) {
    const result = await post(path, "admin");
    assert.equal(result.statusCode, 303, path);
    assert.equal(result.headers.Location, path.replace(/^\/admin/,require("../netlify/lib/owner-route").ownerPath()));
    const cookie = result.headers["Set-Cookie"];
    assert.match(cookie, /; Path=\/; HttpOnly; Secure; SameSite=Strict/);
    const event = { headers: { cookie: cookie.split(";")[0] } };
    assert.equal(auth.sessionAccess(event), "admin", path);
    for (const scope of scopes) assert.ok(auth.isAuthorized(event, scope), `${path} to ${scope}`);
  }
});

test("each individual password and its session remain confined to the matching dashboard", async t => {
  configure(t);
  for (const scope of scopes) {
    if (scope === "admin") continue;
    for (const [path, required] of pages) {
      const result = await post(path, scope);
      if (scope !== required) {
        assert.equal(result.statusCode, 401, `${scope} to ${path}`);
        assert.equal(result.headers["Set-Cookie"], undefined);
        continue;
      }
      assert.equal(result.statusCode, 303);
      assert.equal(result.headers.Location, path);
      const event = { headers: { cookie: result.headers["Set-Cookie"].split(";")[0] } };
      assert.equal(auth.sessionAccess(event), scope);
      for (const target of scopes) assert.equal(auth.isAuthorized(event, target), target === scope);
    }
  }
});

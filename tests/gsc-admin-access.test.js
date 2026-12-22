"use strict";
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const auth = require("../netlify/lib/stats-auth");
const { handler: dashboard } = require("../netlify/functions/gsc-dashboard");
const { handler: report } = require("../netlify/functions/gsc-report");
const { handler: inspect } = require("../netlify/functions/gsc-index-status");

const host = "thorshall.gg", origin = "https://" + host;
const owner = "fixture-only-owner", legacy = "fixture-only-gsc";
const sessionKey = "fixture-only-shared-signing-secret-for-tests";
beforeEach(t => {
  const vars = {
    STATS_SESSION_SECRET: sessionKey, DASHBOARD_SESSION_SECRET: sessionKey,
    STATS_ADMIN_PASSWORD: owner, DASHBOARD_PASSWORD: legacy,
    GOOGLE_CLIENT_ID: "fixture-id", GOOGLE_CLIENT_SECRET: "fixture-secret", GSC_REFRESH_TOKEN: "fixture-token"
  };
  for (const [key, value] of Object.entries(vars)) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = value;
  }
  t.mock.method(globalThis, "fetch", async url =>
    Response.json(String(url).endsWith("/token") ? { access_token: "fixture-access" } : {}));
});

function login(password, source = origin) {
  return dashboard({ httpMethod: "POST", headers: { host, origin: source, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ password }).toString() });
}
const get = (cookie, queryStringParameters = {}) => ({ httpMethod: "GET", headers: { cookie }, queryStringParameters });
async function checkAccess(cookie, allowed) {
  const event = get(cookie, { url: origin + "/" });
  const page = await dashboard(event);
  assert.equal(page.statusCode, 200);
  assert.match(page.body, allowed ? /id="refresh"/ : /name="password"/);
  for (const endpoint of [report, inspect]) {
    const result = await endpoint(event);
    assert.equal(result.statusCode, allowed ? 200 : 401);
    assert.equal(JSON.parse(result.body).ok, allowed);
  }
}

test("Search Console accepts the site admin password and signs out of the shared session", async () => {
  const result = await login(owner);
  assert.ok([302, 303].includes(result.statusCode));
  const header = result.headers["Set-Cookie"];
  assert.match(header, /^th_stats_session=/);
  const cookie = header.split(";")[0];
  assert.equal(auth.sessionAccess(get(cookie)), "admin");
  await checkAccess(cookie, true);
  const logout = await dashboard(get(cookie, { logout: "1" }));
  assert.ok(logout.headers.Location === "/.netlify/functions/stats-session?logout=1" ||
    /^th_stats_session=;.*Max-Age=0/.test(logout.headers["Set-Cookie"]));
});

test("Search Console labels provisional dates from the daily report only", async () => {
  const cookie=auth.COOKIE_NAME+"="+auth.createSession("admin");
  for (const key of ["first_incomplete_date","firstIncompleteDate"]) {
    let marker;
    globalThis.fetch.mock.mockImplementation(async (url,args)=>{
      if (String(url).endsWith("/token")) return Response.json({access_token:"fixture-access"});
      if (args?.body && JSON.parse(args.body).dimensions?.includes("date")) {
        marker=JSON.parse(args.body).endDate;
        return Response.json({metadata:{[key]:marker}});
      }
      return Response.json({});
    });
    const result=await report(get(cookie));
    assert.equal(result.statusCode,200);
    assert.ok(marker);
    assert.equal(JSON.parse(result.body).period.firstIncompleteDate,marker);
  }
});

test("site admin sessions work without a separate Search Console password", async () => {
  delete process.env.DASHBOARD_PASSWORD;
  await checkAccess(auth.COOKIE_NAME + "=" + auth.createSession("admin"), true);
});

test("separate Search Console passwords grant only Search Console access", async () => {
  const result = await login(legacy);
  const cookie = result.headers["Set-Cookie"].split(";")[0];
  assert.match(cookie, /^th_gsc_session=/);
  assert.equal(auth.sessionAccess(get(cookie)), "");
  await checkAccess(cookie, true);
});

test("Search Console rejects foreign forms and unauthorised access before fetching any data", async () => {
  assert.equal((await login(owner, "https://example.invalid")).statusCode, 403);
  assert.equal((await login("incorrect")).statusCode, 401);
  const partner = auth.createSession("t1");
  for (const cookie of ["", auth.COOKIE_NAME + "=" + partner, "th_gsc_session=" + partner]) {
    await checkAccess(cookie, false);
  }
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});

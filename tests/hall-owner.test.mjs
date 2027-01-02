import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import stats from "../netlify/lib/stats-auth.js";
import twitch from "../netlify/lib/hunt-twitch-auth.js";
import route from "../netlify/lib/owner-route.js";
import { createOwnerHandler } from "../netlify/functions/hall-owner.mjs";
import admin from "../netlify/functions/admin-dashboard.js";
import passwordLogin from "../netlify/functions/stats-session.js";
import workspace from "../netlify/functions/owner-space.mjs";

const ORIGIN = "https://thorshall.gg";
const OWNER = "472349094";
const LOGIN = "4ddthor";
const DEPLOYMENT = { deploy: { context: "production", published: true } };
const POST = { origin: ORIGIN, "sec-fetch-site": "same-origin", "x-thorshall-request": "open-admin" };
const pair = cookie => cookie.split(";")[0];
const event = cookie => ({ path: route.ownerPath(), rawUrl: ORIGIN + route.ownerPath(), headers: { cookie, host: "thorshall.gg" } });
beforeEach(() => {
  Object.assign(process.env, {
    TWITCH_ADMIN_USER_ID: OWNER,
    TWITCH_CLIENT_ID: "testclient",
    TWITCH_CLIENT_SECRET: randomBytes(20).toString("hex"),
    TWITCH_REDIRECT_URI: twitch.DEFAULT_REDIRECT,
    STATS_ADMIN_PASSWORD: randomBytes(20).toString("hex"),
    STATS_SESSION_SECRET: randomBytes(32).toString("hex")
  });
});

// Exercise the real OAuth callback, session records and cookie checks with a
// private, in-memory database and no network or production credentials.
async function fixture(id = OWNER, remaining = 7200, username = LOGIN, remember = false) {
  const records = new Map();
  const provider = { calls: 0, revoked: false, failed: false, conflict: false };
  let seq = 0;
  const store = {
    async getWithMetadata(key) { return structuredClone(records.get(key)); },
    async setJSON(key, data, condition = {}) {
      if (provider.conflict && key.startsWith("session-") && condition.onlyIfMatch) return { modified: false };
      if ((condition.onlyIfNew && records.has(key)) ||
          (condition.onlyIfMatch && condition.onlyIfMatch !== records.get(key)?.etag)) return { modified: false };
      const etag = String(++seq);
      records.set(key, { etag, data: structuredClone(data) });
      return { modified: true, etag };
    },
    async delete(key) { records.delete(key); }
  };
  // Even a non-owner can present the same display text in these fixtures.
  const user = { id, login: username, display_name: "4ddThor" };
  const options = {
    connectStore: () => store,
    fetcher: async url => {
      if (provider.failed) throw new Error("private provider error");
      if (url.endsWith("/token")) return Response.json({ access_token: randomBytes(20).toString("hex"),
        ...(remember ? { refresh_token: randomBytes(20).toString("hex") } : {}) });
      if (url.endsWith("/validate")) {
        provider.calls++;
        if (provider.revoked) return Response.json({}, { status: 401 });
        return Response.json({ client_id: process.env.TWITCH_CLIENT_ID, user_id: user.id, login: user.login, expires_in: remaining });
      }
      if (url.endsWith("/users")) return Response.json({ data: [user] });
      throw new Error("unexpected call");
    }
  };
  const handle = twitch.createHandler(options);
  const auth = (action, cookie, query = {}) => handle({
    httpMethod: action === "logout" ? "POST" : "GET",
    rawUrl: ORIGIN + twitch.ENDPOINT + "?action=" + action,
    deployContext: "production", published: true,
    queryStringParameters: { action, ...query },
    headers: { cookie, origin: ORIGIN, "x-thorshall-request": "twitch-session" }
  });
  const start = await auth("login", "");
  const state = new URL(start.headers.Location).searchParams.get("state");
  const login = await auth("callback", pair(start.cookies[0]), { state, code: "testonly" });
  const sid = pair(login.cookies.find(c => c.startsWith(twitch.SESSION_COOKIE + "=")));
  const run = createOwnerHandler(options);
  const call = (method = "POST", cookie = sid, headers = {}, env = DEPLOYMENT, search = "") => run(
    new Request(ORIGIN + "/.netlify/functions/hall-owner" + search, {
      method, headers: { cookie, ...(method === "POST" ? POST : {}), ...headers }
    }), env
  );
  return { sid, call, provider, user, logout: cookie => auth("logout", cookie) };
}

const renew = { "x-thorshall-request": "renew-admin" };
const page = (cookie, search = "") => workspace(new Request(ORIGIN + route.ownerPath() + search, {headers:{cookie}}), DEPLOYMENT);
async function remembered() {
  const f = await fixture(OWNER, 7200, LOGIN, true);
  const opened = await f.call();
  const cookies = opened.headers.getSetCookie();
  const marker = cookies.find(c => c.startsWith(stats.RESUME_COOKIE + "="));
  assert.match(marker, /Path=\/; HttpOnly; Secure; SameSite=Strict;/);
  const ready = f.sid + "; " + pair(marker);
  const grant = cookies.find(c => c.startsWith(stats.COOKIE_NAME + "="));
  assert.match(grant, /Max-Age=900$/);
  return { ...f, ready, both: ready + "; " + pair(grant) };
}

test("the owner can resume either dashboard after sleep, with fresh verification before any private data", async t => {
  t.mock.timers.enable({apis:["Date"], now:Date.now()});
  const f = await remembered();
  for (const search of ["", "?view=hunts"]) {
    const html = await (await page(f.both, search)).text();
    assert.match(html, /data-grant-seconds="900" src="\/assets\/owner-renew.js/);
    assert.ok(html.indexOf("owner-renew.js") < html.indexOf("hall-nav.js"));
  }
  t.mock.timers.tick(9 * 3600000);
  assert.equal(stats.sessionAccess(event(f.both)), "");
  for (const search of ["", "?view=hunts"]) {
    const waiting = await page(f.ready, search);
    assert.equal(waiting.status, 200);
    assert.match(waiting.headers.get("cache-control"), /no-store/);
    assert.equal(waiting.headers.has("set-cookie"), false);
    const body = await waiting.text();
    assert.match(body, /data-owner-resume/);
    assert.doesNotMatch(body, /OWNER WORKSPACE|giveaway|Hunt Manager|\/r\//i);
  }
  const checks = f.provider.calls;
  const grant = await f.call("POST", f.ready, renew);
  assert.deepEqual(await grant.json(), {ok:true, expiresIn:900});
  assert.equal(f.provider.calls, checks + 1);
  assert.equal(grant.headers.getSetCookie().length, 1);
  const active = f.ready + "; " + pair(grant.headers.get("set-cookie"));
  assert.equal(stats.sessionAccess(event(active)), "admin");
  assert.match(await (await page(active)).text(), /OWNER WORKSPACE/);
  assert.match(await (await page(active, "?view=hunts")).text(), /hunt-admin.js/);
});

test("a renewal cannot undo Admin sign-out or authorize another browser", async () => {
  const f = await remembered();
  const result = await passwordLogin.handler({ ...event(f.both), httpMethod:"GET", queryStringParameters:{logout:"1"} });
  for (const name of [stats.RESUME_COOKIE, stats.COOKIE_NAME]) {
    assert.ok(result.multiValueHeaders["Set-Cookie"].includes(stats.expiredCookie(name)));
  }
  const late = await f.call("POST", f.both, renew);
  assert.equal(stats.sessionAccess(event(f.sid + "; " + pair(late.headers.get("set-cookie")))), "");
  assert.equal((await page(f.sid)).status, 404);
  const other = await fixture(OWNER, 7200, LOGIN, true);
  for (const cookie of [f.sid, f.ready + "x", f.ready.replace(f.sid, other.sid), f.ready + "; " + f.ready]) {
    assert.equal((await f.call("POST", cookie, renew)).status, 403);
  }
  assert.equal((await f.call("POST", f.ready, { ...renew, origin: "https://example.invalid" })).status, 403);
  assert.deepEqual(await (await f.call("GET", f.sid)).json(), {owner:true});
  assert.ok((await f.logout(f.both)).cookies.includes(stats.expiredCookie(stats.RESUME_COOKIE)));
  assert.equal((await f.call("POST", f.ready, renew)).status, 403);
});

test("a transient outage allows retry, but a changed Twitch account cannot renew", async () => {
  const f = await remembered();
  f.provider.failed = true;
  const unavailable = await f.call("POST", f.ready, renew);
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.has("set-cookie"), false);
  f.provider.failed = false;
  assert.equal((await f.call("POST", f.ready, renew)).status, 200);
  f.user.id = "411111";
  assert.equal((await f.call("POST", f.ready, renew)).status, 403);
  assert.deepEqual(await (await f.call("GET", f.sid)).json(), {owner:false});
});

test("only explicit POST grants admin after a fresh verification, bound to this Twitch session", async () => {
  const f = await fixture();
  const menu = await f.call("GET");
  assert.deepEqual(await menu.json(), { owner: true });
  assert.equal(menu.headers.has("set-cookie"), false);
  assert.match(menu.headers.get("cache-control"), /no-store/);
  assert.equal(f.provider.calls, 1);
  const opened = await f.call();
  assert.deepEqual(await opened.json(), { ok: true, path: route.ownerPath() });
  assert.equal(f.provider.calls, 2);
  const cookie = opened.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly; Secure; SameSite=Strict; Max-Age=900$/);
  const grant = pair(cookie), both = f.sid + "; " + grant;
  assert.equal(stats.sessionAccess(event(both)), "admin");
  assert.equal((await admin.handler(event(both))).statusCode, 200);
  assert.equal((await admin.handler(event(f.sid))).statusCode, 404);
  assert.equal((await admin.handler(event(grant))).statusCode, 404);
  assert.equal((await admin.handler(event(both + "invalid"))).statusCode, 404);
  assert.equal(stats.sessionAccess(event(grant)), "");
  assert.equal(stats.sessionAccess(event(both + "; " + grant)), "");
  assert.equal(stats.sessionAccess(event(both + "; " + f.sid)), "");
  assert.equal(stats.sessionAccess(event((await fixture()).sid + "; " + grant)), "");
  process.env.TWITCH_CLIENT_ID = "anotherclient";
  assert.equal(stats.sessionAccess(event(both)), "");
});

test("viewer, stale or ambiguous cookies cannot return the owner route", async () => {
  const f = await fixture("111111111", 7200, "viewer");
  const adminCookie = pair(stats.sessionCookie("admin"));
  const viewerCookie = pair(stats.sessionCookie("t1"));
  for (const cookie of [viewerCookie, f.sid + "; " + adminCookie, f.sid + "; " + viewerCookie,
    adminCookie + "; " + viewerCookie, viewerCookie + "; " + adminCookie, adminCookie + "; " + f.sid + "invalid"]) {
    assert.deepEqual(await (await f.call("GET", cookie)).json(), { owner: false });
    const denied = await f.call("POST", cookie);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.has("set-cookie"), false);
    assert.deepEqual(await denied.json(), { ok: false });
  }
});

test("manual owner navigation requires a valid signed session and same-origin POST", async () => {
  const f = await fixture(), password = pair(stats.sessionCookie("admin"));
  assert.deepEqual(await (await f.call("GET", password)).json(), { owner: false, admin: true });
  assert.deepEqual(await (await f.call("GET", f.sid + "; " + password)).json(), { owner: true, admin: true });
  const allowed = await f.call("POST", password);
  assert.deepEqual(await allowed.json(), { ok: true, path: route.ownerPath() });
  assert.equal(allowed.headers.has("set-cookie"), false);
  for (const headers of [{ origin: "" }, { "x-thorshall-request": "" }, { host: "unexpected.invalid" }]) {
    const denied = await f.call("POST", password, headers);
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { ok: false });
  }
});

test("manual sign-out removes private access and a viewer cannot reopen the dashboard", async () => {
  const viewer = await fixture("111111111", 7200, "viewer");
  const password = pair(stats.sessionCookie("admin"));
  const signedOut = await passwordLogin.handler({
    ...event(password), httpMethod: "GET", queryStringParameters: { logout: "1" }
  });
  assert.equal(signedOut.statusCode, 303);
  assert.equal(signedOut.headers["Set-Cookie"], stats.expiredCookie(stats.COOKIE_NAME));
  const browser = viewer.sid + "; " + pair(signedOut.headers["Set-Cookie"]);
  assert.equal(stats.isAuthorized(event(browser), "admin"), false);
  assert.equal((await admin.handler(event(browser))).statusCode, 404);
  assert.deepEqual(await (await viewer.call("GET", browser)).json(), { owner: false });
  assert.equal((await viewer.call("POST", browser)).status, 403);
});

test("legacy environment values cannot grant access to a different account using the owner login", async () => {
  const f = await fixture("111111111");
  for (const value of ["", LOGIN, "0", "000", " " + OWNER, OWNER + ",111", "111111111"]) {
    process.env.TWITCH_ADMIN_USER_ID = value;
    assert.deepEqual(await (await f.call("GET")).json(), { owner: false });
    const res = await f.call();
    assert.equal(res.status, 403);
    assert.equal(res.headers.has("set-cookie"), false);
  }
  assert.equal(f.provider.calls, 1);
  const owner = await fixture();
  owner.user.id = "111111111";
  assert.equal((await owner.call()).status, 403);
});

test("the wrong Twitch account stays a viewer even if its ID was configured by mistake", async () => {
  const other = "111111111";
  const f = await fixture(other, 7200, "otherviewer");
  const spoof = { "x-twitch-user-id": OWNER, "x-twitch-login": LOGIN, "x-admin": "true" };
  const cookie = f.sid + "; login=" + LOGIN + "; twitch_id=" + OWNER;
  for (const id of [OWNER, other]) {
    process.env.TWITCH_ADMIN_USER_ID = id;
    assert.deepEqual(await (await f.call("GET", cookie, spoof)).json(), { owner: false });
    const result = await f.call("POST", cookie, spoof);
    assert.equal(result.status, 403);
    assert.equal(result.headers.has("set-cookie"), false);
    assert.equal(stats.twitchAdminCookie(event(cookie), f.user, Date.now() + 60000), "");
    assert.equal((await admin.handler(event(cookie))).statusCode, 404);
  }
});

test("the pin works without a manual setting, and the same login with a different ID cannot open Admin", async () => {
  delete process.env.TWITCH_ADMIN_USER_ID;
  const other = await fixture("111111111");
  assert.deepEqual(await (await other.call("GET")).json(), { owner: false });
  assert.equal((await other.call()).status, 403);
  const f = await fixture();
  const both = f.sid + "; " + pair((await f.call()).headers.get("set-cookie"));
  assert.deepEqual(await (await f.call("GET")).json(), { owner: true });
  assert.equal((await admin.handler(event(both))).statusCode, 200);
});

test("a renamed account cannot use the cached owner login, even on a concurrent storage update", async () => {
  for (const conflict of [false, true]) {
    const f = await fixture();
    assert.deepEqual(await (await f.call("GET")).json(), { owner: true });
    f.user.login = "renamed";
    f.provider.conflict = conflict;
    const result = await f.call();
    assert.equal(result.status, conflict ? 503 : 403);
    assert.equal(result.headers.has("set-cookie"), false);
    assert.equal(f.provider.calls, 2);
    if (!conflict) assert.deepEqual(await (await f.call("GET")).json(), { owner: false });
  }
});

test("blocked requests never trigger elevation or contact the provider", async () => {
  const f = await fixture();
  const cases = [
    f.call("POST", ""), f.call("POST", f.sid + "bad"), f.call("POST", f.sid + "; " + f.sid),
    f.call("POST", f.sid, { origin: "" }), f.call("POST", f.sid, { origin: "https://other.invalid" }),
    f.call("POST", f.sid, { "sec-fetch-site": "cross-site" }),
    f.call("POST", f.sid, { "x-thorshall-request": "" }),
    f.call("POST", f.sid, {}, { deploy: { context: "production", published: false } }),
    f.call("POST", f.sid, {}, { deploy: { context: "deploy-preview", published: true } }),
    f.call("POST", f.sid, {}, DEPLOYMENT, "?id=" + OWNER), f.call("DELETE")
  ];
  for (const res of await Promise.all(cases)) {
    assert.ok([400,403,405].includes(res.status));
    assert.equal(res.headers.has("set-cookie"), false);
  }
  assert.equal(f.provider.calls, 1);
});

test("revoked or unavailable Twitch sessions fail closed without credentials in the response", async () => {
  for (const problem of ["failed", "revoked"]) {
    const f = await fixture();
    f.provider[problem] = true;
    const res = await f.call();
    assert.equal(res.status, problem === "failed" ? 503 : 403);
    assert.equal(res.headers.has("set-cookie"), false);
    assert.deepEqual(await res.json(), { ok: false });
  }
});

test("grant expiry is capped at Twitch expiry and signing out clears both cookies", async () => {
  const f = await fixture(OWNER, 92);
  const cookie = (await f.call()).headers.get("set-cookie");
  assert.ok(Number(cookie.match(/Max-Age=(\d+)/)[1]) <= 92);
  const both = f.sid + "; " + pair(cookie);
  const result = await f.logout(both);
  assert.equal(result.statusCode, 200);
  assert.ok(result.cookies.includes(stats.expiredCookie(stats.COOKIE_NAME)));
  assert.equal((await f.call()).status, 403);
});

test("the Admin page enforces grant expiry and Admin sign-out preserves the Twitch login", async t => {
  const f = await fixture();
  const both = f.sid + "; " + pair((await f.call()).headers.get("set-cookie"));
  const logout = await passwordLogin.handler({ ...event(both), httpMethod: "GET", queryStringParameters: { logout: "1" } });
  assert.equal(logout.headers["Set-Cookie"], stats.expiredCookie(stats.COOKIE_NAME));
  assert.deepEqual(await (await f.call("GET", f.sid)).json(), { owner: true });
  const later = Date.now() + 15 * 60 * 1000;
  t.mock.method(Date, "now", () => later);
  assert.equal((await admin.handler(event(both))).statusCode, 404);
});

test("Twitch sign-out clears private cookies and a fresh independent password login remains available", async () => {
  const f = await fixture();
  const password = pair(stats.sessionCookie("admin"));
  const both = f.sid + "; " + password;
  const opened = await f.call("POST", both);
  assert.equal(opened.status, 200);
  assert.equal(opened.headers.has("set-cookie"), false);
  const result = await f.logout(both);
  for (const name of [stats.COOKIE_NAME, stats.SMT_COOKIE, stats.GSC_COOKIE]) {
    assert.ok(result.cookies.includes(stats.expiredCookie(name)));
  }
  delete process.env.TWITCH_ADMIN_USER_ID;
  assert.equal(stats.sessionAccess(event(password)), "admin");
  assert.equal(stats.sessionAccess(event(pair(stats.sessionCookie("t1")))), "t1");
  const signedIn = await passwordLogin.handler({
    httpMethod: "POST", headers: { host: "thorshall.gg", origin: ORIGIN },
    body: new URLSearchParams({ return: route.ownerPath(), password: process.env.STATS_ADMIN_PASSWORD }).toString()
  });
  assert.equal(signedIn.statusCode, 303);
  assert.equal(signedIn.headers.Location, route.ownerPath());
  const manual = pair(signedIn.headers["Set-Cookie"]);
  assert.equal(stats.isTwitchGrant(event(manual)), false);
  assert.equal((await admin.handler(event(manual))).statusCode, 200);
});

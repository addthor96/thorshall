import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import auth from "../netlify/lib/hunt-twitch-auth.js";
import stats from "../netlify/lib/stats-auth.js";

const ORIGIN = "https://thorshall.gg";
const OWNER = { id: "472349094", login: "4ddthor", display_name: "4ddThor" };
const DAY = 86400;
const pair = cookie => cookie.split(";")[0];
const sessionCookie = res => res.cookies?.find(item => item.startsWith(auth.SESSION_COOKIE + "="));
const user = response => JSON.parse(response.body).user;

beforeEach(() => {
  Object.assign(process.env, {
    TWITCH_CLIENT_ID: "testownerapp",
    TWITCH_CLIENT_SECRET: randomBytes(24).toString("hex"),
    TWITCH_REDIRECT_URI: auth.DEFAULT_REDIRECT,
    STATS_ADMIN_PASSWORD: randomBytes(24).toString("hex"),
    STATS_SESSION_SECRET: randomBytes(32).toString("hex")
  });
});

// No live OAuth, Blobs, or clock. A refresh token can be used only once.
async function fixture(profile = OWNER, tokenSeconds = 4 * 3600) {
  let now = Date.parse("2026-12-27T08:00:00Z");
  let version = 0, token, refresh, expiresAt;
  const secrets = [process.env.TWITCH_CLIENT_SECRET, process.env.STATS_SESSION_SECRET];
  const records = new Map();
  const store = {
    getWithMetadata(key) { return structuredClone(records.get(key)); },
    setJSON(key, data, { onlyIfNew, onlyIfMatch } = {}) {
      if ((onlyIfNew && records.has(key)) || (onlyIfMatch && records.get(key)?.etag !== onlyIfMatch)) {
        return { modified: false };
      }
      const etag = String(++version);
      records.set(key, { etag, data: structuredClone(data) });
      return { modified: true, etag };
    },
    delete(key) { records.delete(key); }
  };
  const provider = { profile: { ...profile }, exchanges: 0, attempts: 0, validated: [], outage: false, revoked: false };
  function issue() {
    token = "privateAccessToken" + ++provider.exchanges;
    refresh = "privateRefreshToken" + provider.exchanges + "+/=%&?";
    secrets.push(token, refresh, encodeURIComponent(refresh));
    expiresAt = now + tokenSeconds * 1000;
    return Response.json({ access_token: token, refresh_token: refresh, expires_in: tokenSeconds, token_type: "bearer" });
  }
  async function fetcher(url, request) {
    if (url === "https://id.twitch.tv/oauth2/token") {
      const form = new URLSearchParams(request.body);
      assert.equal(request.method, "POST");
      assert.equal(form.get("client_id"), process.env.TWITCH_CLIENT_ID);
      assert.equal(form.get("client_secret"), process.env.TWITCH_CLIENT_SECRET);
      if (form.get("grant_type") === "authorization_code") return issue();
      provider.attempts++;
      assert.equal(form.get("grant_type"), "refresh_token");
      assert.equal(form.get("refresh_token"), refresh);
      if (provider.outage) return Response.json({ message: "temporarily unavailable" }, { status: 503 });
      if (provider.revoked) return Response.json({ message: "Invalid refresh token" }, { status: 400 });
      if (provider.wait) await provider.wait();
      return issue();
    }
    const who = provider.profile;
    if (url === "https://id.twitch.tv/oauth2/validate") {
      if (now >= expiresAt || request.headers.Authorization !== "OAuth " + token) return Response.json({}, { status: 401 });
      provider.validated.push(token);
      return Response.json({ client_id: process.env.TWITCH_CLIENT_ID, user_id: who.id, login: who.login,
        expires_in: Math.floor((expiresAt - now) / 1000) });
    }
    assert.equal(url, "https://api.twitch.tv/helix/users");
    assert.equal(request.headers.Authorization, "Bearer " + token);
    if (provider.profileOutage) return Response.json({}, { status: 503 });
    return Response.json({ data: [who] });
  }
  const handle = auth.createHandler({ now: () => new Date(now), connectStore: () => store, fetcher });
  async function call(action, cookie = "", query = {}) {
    const params = { action, ...query };
    const response = await handle({
      httpMethod: action === "logout" ? "POST" : "GET",
      rawUrl: ORIGIN + auth.ENDPOINT + "?" + new URLSearchParams(params),
      queryStringParameters: params, deployContext: "production", published: true,
      headers: { host: "thorshall.gg", origin: ORIGIN, cookie, "sec-fetch-site": "same-origin", "x-thorshall-request": "twitch-session" }
    });
    const snapshot = JSON.stringify([response, ...records.values()]);
    for (const secret of secrets) assert.equal(snapshot.includes(secret), false, "no credentials in responses or plaintext storage");
    return response;
  }
  async function login(previous = "") {
    const start = await call("login", previous);
    const state = new URL(start.headers.Location).searchParams.get("state");
    const result = await call("callback", [previous, pair(start.cookies[0])].filter(Boolean).join("; "), { code: "test-code", state });
    assert.match(result.headers.Location, /twitch=connected/);
    return sessionCookie(result);
  }
  const cookie = await login();
  return { provider, cookie, login, advance: seconds => { now += seconds * 1000; },
    session: (sid = pair(cookie)) => call("session", sid), logout: () => call("logout", pair(cookie)) };
}

test("a verified owner returns after eight hours and after the initial 90 days with validated, rotated tokens", async () => {
  const f = await fixture();
  assert.match(f.cookie, /HttpOnly; SameSite=Lax; Max-Age=7776000; Secure/);
  let browser = pair(f.cookie);
  for (const elapsed of [9 * 3600, 80 * DAY, 30 * DAY]) {
    f.advance(elapsed);
    const read = await f.session(browser);
    assert.equal(read.statusCode, 200);
    assert.equal(user(read).id, OWNER.id);
    assert.match(sessionCookie(read), /Max-Age=7776000/);
    browser = pair(sessionCookie(read));
  }
  assert.equal(f.provider.attempts, 3);
  for (let n = 1; n <= 4; n++) assert.ok(f.provider.validated.includes("privateAccessToken" + n));
  f.advance(90 * DAY + 1);
  assert.equal(user(await f.session(browser)), null);
  assert.equal(f.provider.attempts, 3, "an idle session cannot renew");
});

test("the same display name, login alone or ID alone cannot get a remembered owner session", async () => {
  for (const profile of [{ ...OWNER, id: "1111" }, { ...OWNER, login: "different" }]) {
    const f = await fixture(profile, DAY);
    assert.match(f.cookie, /Max-Age=28800;/);
    f.advance(9 * 3600);
    assert.equal(user(await f.session()), null);
    assert.equal(f.provider.attempts, 0);
  }
});

test("Twitch outages preserve the session for retry, but rejected refresh credentials end it", async () => {
  const f = await fixture();
  f.advance(DAY);
  f.provider.outage = true;
  assert.equal((await f.session()).statusCode, 503);
  f.provider.outage = false;
  const recovered = await f.session();
  assert.equal(user(recovered).id, OWNER.id);
  f.advance(DAY);
  f.provider.revoked = true;
  const sid = pair(sessionCookie(recovered));
  assert.equal(user(await f.session(sid)), null);
  assert.equal(user(await f.session(sid)), null);
  assert.equal(f.provider.attempts, 3);
});

test("a temporary profile outage after rotation retries verification without recycling the old token", async () => {
  const f = await fixture();
  f.advance(DAY);
  f.provider.profileOutage = true;
  const paused = await f.session();
  assert.equal(paused.statusCode, 503);
  assert.ok(!user(paused));
  f.provider.profileOutage = false;
  const recovered = await f.session();
  assert.equal(user(recovered).id, OWNER.id);
  assert.equal(f.provider.attempts, 1);
  f.advance(DAY);
  assert.equal(user(await f.session(pair(sessionCookie(recovered)))).id, OWNER.id);
  assert.equal(f.provider.attempts, 2);
});

test("a different identity returned after renewal cannot keep owner access", async () => {
  for (const change of [{ id: "555" }, { login: "renamed" }]) {
    const f = await fixture();
    f.advance(DAY);
    Object.assign(f.provider.profile, change);
    const result = await f.session();
    assert.equal(user(result), null);
    assert.equal(f.provider.attempts, 1);
    assert.equal(user(await f.session()), null);
  }
});

test("two tabs opening after token expiry share one refresh", async () => {
  const f = await fixture();
  f.advance(DAY);
  f.provider.wait = () => new Promise(resolve => setTimeout(resolve, 15));
  const results = await Promise.all([f.session(), f.session()]);
  assert.equal(f.provider.attempts, 1);
  for (const result of results) assert.equal(user(result).id, OWNER.id);
});

test("signing out during a refresh cannot recreate a session", async () => {
  const f = await fixture();
  f.advance(DAY);
  f.provider.wait = async () => { f.logoutResult = await f.logout(); };
  const result = await f.session();
  assert.equal(f.logoutResult.statusCode, 200);
  assert.ok(f.logoutResult.cookies.includes(stats.expiredCookie(stats.COOKIE_NAME)));
  assert.ok(!user(result));
  assert.equal(user(await f.session()), null);
});

test("switching to another Twitch account invalidates the remembered cookie", async () => {
  const f = await fixture();
  f.provider.profile = { id: "7788", login: "newviewer", display_name: "NewViewer" };
  const next = await f.login(pair(f.cookie));
  assert.equal(user(await f.session()), null);
  assert.equal(user(await f.session(pair(next))).id, "7788");
  assert.match(next, /Max-Age=14400;/);
  assert.equal(f.provider.attempts, 0);
});

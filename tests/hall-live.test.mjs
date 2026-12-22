import test from "node:test";
import assert from "node:assert/strict";
import { createLiveHandler } from "../netlify/functions/hall-live.mjs";

const endpoint = "https://thorshall.gg/.netlify/functions/hall-live";
const env = { TWITCH_CLIENT_ID: "testApp", TWITCH_CLIENT_SECRET: "testSecret" };
const token = (value = "testAccess", expires_in = 3600) => Response.json({ access_token: value, expires_in });
const live = () => Response.json({ data: [{ user_login: "4ddthor", type: "live", title: "not public here" }] });
const offline = () => Response.json({ data: [] });
const unknown = { status: "unknown", checkedAt: null };

function fixture(responses, settings = env) {
  let now = Date.parse("2026-12-21T11:00:00Z");
  const calls = [];
  const serve = createLiveHandler({
    env: settings, now: () => now,
    fetcher: async (url, options) => {
      calls.push({ url, ...options });
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    }
  });
  const request = (method = "GET", query = "") => serve(new Request(endpoint + query, {
    method, headers: { Cookie: "session=private", Authorization: "viewer" }
  }));
  return {
    calls, request, read: async () => (await request()).json(),
    advance: seconds => { now += seconds * 1000; }
  };
}

test("fixed channel, server credentials only and one shared request per cache window", async () => {
  const h = fixture([token(), live(), offline()]);
  const results = await Promise.all(Array.from({ length: 30 }, h.read));
  for (const result of results) assert.deepEqual(result, { status: "live", checkedAt: "2026-12-21T11:00:00.000Z" });
  assert.equal(h.calls.length, 2);
  const [auth, helix] = h.calls;
  assert.equal(auth.url, "https://id.twitch.tv/oauth2/token");
  assert.equal(auth.method, "POST");
  assert.deepEqual(Object.fromEntries(auth.body), {
    grant_type: "client_credentials", client_id: env.TWITCH_CLIENT_ID, client_secret: env.TWITCH_CLIENT_SECRET
  });
  assert.equal(helix.url, "https://api.twitch.tv/helix/streams?user_login=4ddthor&first=1");
  assert.deepEqual(helix.headers, { "Client-Id": env.TWITCH_CLIENT_ID, Authorization: "Bearer testAccess" });
  for (const call of h.calls) {
    assert.equal(call.redirect, "error");
    assert.ok(call.signal instanceof AbortSignal);
  }
  h.advance(23);
  const hit = await h.request();
  assert.equal(hit.headers.get("Netlify-CDN-Cache-Control"), "public, durable, max-age=7");
  assert.equal(hit.headers.get("Set-Cookie"), null);
  h.advance(7);
  assert.deepEqual(await h.read(), { status: "offline", checkedAt: "2026-12-21T11:00:30.000Z" });
  assert.equal(h.calls.length, 3);
});

test("missing credentials and invalid requests never reach Twitch", async () => {
  const h = fixture([], {});
  assert.deepEqual(await h.read(), unknown);
  assert.equal(h.calls.length, 0);
  const configured = fixture([]);
  const bad = await configured.request("GET", "?user_login=other");
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get("Cache-Control"), "no-store");
  assert.equal((await configured.request("POST")).status, 405);
  assert.equal(configured.calls.length, 0);
  assert.equal(await (await h.request("HEAD")).text(), "");
});

test("invalid, failed and timed-out responses are never reported as offline", async () => {
  for (const response of [
    new Error("testSecret"), new Response("invalid json"), new Response("private error", { status: 503 }),
    Response.json({ error: "malformed" }), Response.json({ data: "invalid" }),
    Response.json({ data: [{ user_login: "other", type: "live" }] }),
    Response.json({ data: [{ user_login: "4ddthor", type: "" }] })
  ]) {
    const h = fixture([token(), response]);
    assert.deepEqual(await h.read(), unknown);
  }
  for (const auth of [token(""), token("bad", 0), new Response("unauthorized", { status: 401 })]) {
    const h = fixture([auth]);
    assert.deepEqual(await h.read(), unknown);
    assert.equal(h.calls.length, 1);
  }
});

test("one token replacement on 401 and preemptive rotation near expiry", async () => {
  const unauthorized = () => new Response(null, { status: 401 });
  const h = fixture([token(), unauthorized(), token("new", 80), live(), token("renewed"), offline()]);
  assert.equal((await h.read()).status, "live");
  assert.equal(h.calls[3].headers.Authorization, "Bearer new");
  h.advance(30);
  assert.equal((await h.read()).status, "offline");
  assert.equal(h.calls[5].headers.Authorization, "Bearer renewed");
  const rejected = fixture([token(), unauthorized(), token(), unauthorized()]);
  assert.deepEqual(await rejected.read(), unknown);
  assert.equal(rejected.calls.length, 4);
});

test("honours rate-limit reset without serving stale state and recovers afterwards", async () => {
  const reset = Date.parse("2026-12-21T11:02:00Z") / 1000;
  const limited = new Response(null, { status: 429, headers: { "Ratelimit-Reset": String(reset) } });
  const h = fixture([token(), live(), limited, offline()]);
  assert.equal((await h.read()).status, "live");
  h.advance(30);
  assert.deepEqual(await h.read(), unknown);
  h.advance(89);
  assert.deepEqual(await h.read(), unknown);
  assert.equal(h.calls.length, 3);
  h.advance(1);
  assert.equal((await h.read()).status, "offline");
});

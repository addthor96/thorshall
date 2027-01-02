"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("assets/owner-renew.js", "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));

function tab({ seconds = 900, resume = false, state = null } = {}) {
  const timers = new Map(), calls = [], events = [], posts = [];
  let now = 0, id = 0, channel;
  const window = new EventTarget(), document = new EventTarget(), retry = new EventTarget(), status = {};
  retry.hidden = true;
  document.hidden = false;
  document.currentScript = { dataset: { grantSeconds: resume ? undefined : String(seconds) } };
  document.hasAttribute = key => resume && key === "data-owner-resume";
  document.body = document;
  document.getElementById = key => key === "owner-resume-retry" ? retry : status;
  const location = {
    origin: "https://thorshall.gg", reload: () => events.push("reload"), replace: path => events.push(path)
  };
  const history = { state, replaceState(data) { this.state = data; } };
  window.addEventListener("thorshall:admin-session-expired", () => events.push("expired"));
  function go(seconds, fire = true) {
    now += seconds * 1000;
    for (const [key, item] of timers) {
      if (fire && item.due <= now) { timers.delete(key); item.callback(); }
    }
  }
  function visible(value) {
    document.hidden = !value;
    document.dispatchEvent(new Event("visibilitychange"));
  }
  class BroadcastChannel {
    constructor(name) { assert.equal(name, "th:account"); channel = this; }
    postMessage(msg) { posts.push(msg); }
    close() { this.closed = true; }
  }
  vm.runInNewContext(source, {
    document, window, history, location, Event, URL, AbortController, BroadcastChannel,
    Date: { now: () => now },
    setTimeout(callback, delay) { timers.set(++id, { due: now + delay, callback }); return id; },
    clearTimeout(key) { timers.delete(key); },
    fetch(url, options) {
      return new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new Error("aborted")));
        calls.push({ url, options, reply: async (status = 200, expiresIn = 900) => {
          resolve({ status, ok: status === 200, json: async () => ({ ok: true, expiresIn }) });
          await tick();
        } });
      });
    }
  });
  return { calls, events, posts, go, visible, window, document, retry, status, history,
    ready: window.thorshallOwnerReady, signal: data => channel.onmessage({ data }) };
}

test("one same-origin renewal covers the timer and simultaneous protected requests", async () => {
  const app = tab();
  app.go(719);
  await app.ready();
  assert.equal(app.calls.length, 0);
  app.go(1);
  const pending = Promise.all([app.ready(), app.ready()]);
  assert.equal(app.calls.length, 1);
  const { url, options } = app.calls[0];
  assert.equal(url, "/.netlify/functions/hall-owner");
  assert.equal(options.method, "POST");
  assert.equal(options.credentials, "same-origin");
  assert.equal(options.cache, "no-store");
  assert.equal(options.redirect, "error");
  assert.equal(options.headers["X-Thorshall-Request"], "renew-admin");
  assert.equal(options.body, undefined);
  await app.calls[0].reply(200, 100);
  await pending;
  app.go(49);
  assert.equal(app.calls.length, 1);
  app.go(1);
  assert.equal(app.calls.length, 2);
});

test("hidden tabs pause the heartbeat, and a wake after expiry gates the write exactly once", async () => {
  const app = tab();
  app.visible(false);
  app.go(1800);
  assert.equal(app.calls.length, 0);
  app.visible(true);
  let writes = 0;
  const save = app.ready().then(() => writes++);
  assert.equal(writes, 0);
  assert.equal(app.calls.length, 1);
  await app.calls[0].reply();
  await save;
  assert.equal(writes, 1);
  app.go(720);
  await app.calls[1].reply();
  assert.equal(writes, 1);
});

test("sleep with no visibility event still requires renewal. A 503 retries only the grant", async () => {
  const app = tab();
  app.go(1000, false);
  let writes = 0;
  const failed = assert.rejects(app.ready().then(() => writes++), { status: 503 });
  await app.calls[0].reply(503);
  await failed;
  assert.deepEqual(app.events, []);
  app.go(15);
  await app.calls[1].reply();
  assert.equal(writes, 0);
  await app.ready();
  assert.equal(app.calls.length, 2);
});

test("a temporary outage while a grant is still usable doesn't lock the UI or flood the provider", async () => {
  const app = tab();
  app.go(720);
  await app.calls[0].reply(503);
  for (let count = 0; count < 10; count++) await app.ready();
  assert.equal(app.calls.length, 1);
  app.go(15);
  assert.equal(app.calls.length, 2);
  await app.calls[1].reply();
  assert.deepEqual(app.events, []);
});

test("a nearly expired initial grant renews before the first read, with a timeout on network loss", async () => {
  const app = tab({ seconds: 20 });
  const blocked = assert.rejects(app.ready(), { status: 503 });
  app.go(10);
  await blocked;
  assert.equal(app.calls[0].options.signal.aborted, true);
  app.go(15);
  await app.calls[1].reply(200, 24);
  await app.ready();
  assert.equal(app.calls.length, 2);
  app.go(12);
  assert.equal(app.calls.length, 3);
});

test("a verified denial stops renewals, locks the workspace and returns home", async () => {
  const app = tab();
  app.go(720);
  const blocked = assert.rejects(app.ready(), { status: 401 });
  await app.calls[0].reply(403);
  await blocked;
  app.go(3600);
  await assert.rejects(app.ready(), { status: 401 });
  assert.deepEqual(app.events, ["expired", "/"]);
  assert.equal(app.calls.length, 1);
});

test("cross-tab account changes require a new check, logout cancels pending operations", async () => {
  const app = tab();
  app.signal("check");
  const blocked = assert.rejects(app.ready(), { status: 401 });
  app.signal("owner-logout");
  assert.equal(app.calls[0].options.signal.aborted, true);
  await blocked;
  assert.deepEqual(app.events, ["expired", "/"]);
});

test("both explicit sign-out controls abort an in-flight renewal before leaving", async () => {
  for (const selector of ["a[href]", "#th-logout"]) {
    const app = tab();
    app.go(720);
    const click = new Event("click");
    app.document.closest = key => key === selector ? new URL("https://thorshall.gg/.netlify/functions/stats-session?logout=1") : null;
    app.document.dispatchEvent(click);
    assert.equal(app.calls[0].options.signal.aborted, true);
    app.window.dispatchEvent(new Event("pagehide"));
    await tick();
    app.go(1000);
    assert.deepEqual(app.posts, ["owner-logout"]);
    assert.equal(app.calls.length, 1);
  }
});

test("back-forward cache restores verify again before any protected data is read", async () => {
  const app = tab();
  app.window.dispatchEvent(new Event("pagehide"));
  await assert.rejects(app.ready(), { status: 503 });
  app.window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  const read = app.ready();
  assert.equal(app.calls.length, 1);
  await app.calls[0].reply();
  await read;
});

test("the empty resume page retries explicitly and never loops on blocked cookies", async () => {
  const app = tab({ resume: true, state: { old: 1 } });
  await app.calls[0].reply(503);
  assert.equal(app.retry.hidden, false);
  app.retry.dispatchEvent(new Event("click"));
  await app.calls[1].reply();
  assert.deepEqual(app.events, ["reload"]);
  const blocked = tab({ resume: true, state: app.history.state });
  assert.equal(blocked.calls.length, 0);
  assert.equal(blocked.retry.hidden, false);
  blocked.retry.dispatchEvent(new Event("click"));
  await blocked.calls[0].reply(403);
  assert.match(blocked.status.textContent, /Sign in again/);
  assert.deepEqual(blocked.events, []);
  const privateView = tab({ state: app.history.state });
  assert.equal(privateView.history.state.thOwnerResume, undefined);
  assert.equal(privateView.history.state.old, 1);
});

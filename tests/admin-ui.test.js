"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

process.env.STATS_SESSION_SECRET = "test-only-admin-ui-signing-secret-not-for-production";
const auth = require("../netlify/lib/stats-auth");
const { renderAdminPage } = require("../netlify/lib/admin-page");
const { handler } = require("../netlify/functions/admin-dashboard");

const fixture = [
  { code: "t1", name: "Motion review Agency", campaignId: "130933", landingPath: "/t1", dashboardPath: "/t1-dashboard", campaignUrl: "https://playrainbet.com/t5cni9vfb", passwordConfigured: false, management: { workflow: "active", notes: "", revision: 0, updatedAt: null } },
  { code: "t2", name: "Swagat Nayak", campaignId: "150649", landingPath: "/t2", dashboardPath: "/t2-dashboard", campaignUrl: "https://playrainbet.com/tggbn1yfr", passwordConfigured: true, management: { workflow: "review", notes: "Follow up", revision: 1, updatedAt: "2026-10-10T12:00:00Z" } }
];

class Element {
  constructor(id = "", tagName = "div") { this.id = id; this.tagName = tagName; this.children = []; this.dataset = {}; this.listeners = {}; this.attributes = {}; this._text = ""; this.value = ""; this.hidden = false; this.disabled = false; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; this._text = ""; }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  fire(type) { return this.listeners[type]?.({ preventDefault() {} }); }
  focus() {}
  descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); }
  find(className) { return this.descendants().find(child => child.className === className); }
}

async function start({ directory = () => ({ ok: true, partners: structuredClone(fixture) }), stats = () => ({ ok: true, metrics: { visits: 12, registrations: 3, ftd: 1, ngr: 17.2 }, range: { key: "month" } }), mutate = async (url, payload) => ({ ok: true, partner: { ...structuredClone(fixture.find(entry => url.endsWith(entry.code))), management: { workflow: payload.workflow, notes: payload.notes, revision: payload.expectedRevision + 1 } } }) } = {}) {
  const nodes = new Map();
  for (const [, tag, attributes, id] of renderAdminPage().matchAll(/<([a-z]+)([^>]*\bid="([^"]+)"[^>]*)>/g)) { const node = new Element(id, tag); node.hidden = /\bhidden\b/.test(attributes); node.disabled = /\bdisabled\b/.test(attributes); nodes.set(id, node); }
  const calls = [];
  const events = new Map();
  const context = {
    document: { getElementById: id => nodes.get(id), createElement: tag => new Element("", tag) },
    window: { addEventListener: (type, fn) => events.set(type, fn) },
    Intl, Date, URLSearchParams, AbortController, setTimeout: () => 1, clearTimeout() {}, navigator: { clipboard: { writeText: async () => {} } },
    fetch: async (url, options = {}) => {
      calls.push({ url, options });
      let value;
      if (options.method) value = await mutate(url, JSON.parse(options.body));
      else if (url.includes("admin-data")) value = await directory();
      else if (url.includes("partner-stats")) { const code = new URL(url, "https://thorshall.gg").searchParams.get("partner"); value = { partner: { code }, ...await stats(code) }; }
      else throw new Error(`Unexpected admin request: ${url}`);
      if (value instanceof Error) throw value;
      return { ok: !value.status || value.status < 400, status: value.status || 200, json: async () => value };
    }
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../assets/admin.js"), "utf8"), context);
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
  await settle();
  const card = code => nodes.get("partner-list").children.find(node => node.dataset.partner === code);
  return { nodes, calls, events, settle, card };
}

test("admin HTML and direct function require the master session with private headers", async () => {
  const { ownerPath } = require("../netlify/lib/owner-route");
  for (const path of ["/admin", "/.netlify/functions/admin-dashboard", "/r/incorrect"]) {
    const res=await handler({path,httpMethod:"GET",headers:{cookie:auth.sessionCookie("admin").split(";")[0]}});
    assert.equal(res.statusCode,404);assert.equal(res.headers.Location,undefined);
  }
  for (const path of [ownerPath()]) {
    for (const access of [null, "t1", "t2", "manuel"]) {
      const response = await handler({ httpMethod: "GET", path, headers: access ? { cookie: `${auth.COOKIE_NAME}=${auth.createSession(access)}` } : {} });
      assert.equal(response.statusCode, 404);
      assert.equal(response.headers.Location, undefined);
      assert.equal(response.body, "Not found.");
    }
    const response = await handler({ httpMethod: "GET", path, headers: { cookie: `${auth.COOKIE_NAME}=${auth.createSession("admin")}` } });
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /OWNER WORKSPACE/);
    assert.equal(response.headers.Vary, "Cookie");
    assert.equal(response.headers["Cache-Control"], "private, no-store");
    assert.equal(response.headers["Netlify-CDN-Cache-Control"], "no-store");
    assert.match(response.headers["Content-Security-Policy"], /frame-ancestors 'none'/);
    assert.match(response.headers["X-Robots-Tag"], /noindex/);
  }
  assert.equal((await handler({ httpMethod: "POST", headers: {} })).statusCode, 405);
});

test("directory storage failure blocks editing and is not represented as zero partners", async () => {
  const app = await start({ directory: () => ({ status: 503 }) });
  assert.equal(app.nodes.get("summary-total").textContent, "—");
  assert.equal(app.nodes.get("directory-error").hidden, false);
  assert.equal(app.nodes.get("partner-list").children.length, 0);
  assert.equal(app.nodes.get("smt-campaign").hidden, false);
  assert.equal(app.calls.some(call => call.url.includes("partner-stats")), false);
  assert.match(app.nodes.get("directory-status").textContent, /unavailable/);
  assert.equal(app.nodes.get("partner-search").disabled, true);
  assert.equal(app.calls.some(call => call.url.includes("partner-payments")), false);
});

test("existing admin links the hunt manager and keeps unauthorized hunt requests behind owner login", async () => {
  const page = renderAdminPage();
  const workspace = require("../netlify/lib/owner-route.js").ownerPath();
  assert.ok(page.includes(`class="tool-card" href="${workspace}?view=hunts"`));
  assert.ok(!page.slice(0, page.indexOf('class="campaigns-section"')).includes("/7smt"));
  const campaignGrid = page.slice(page.indexOf('class="partner-grid"'));
  assert.ok(campaignGrid.includes(`href="${workspace}/7smt"`));
  assert.match(campaignGrid, /id="smt-campaign"[\s\S]*SoccerMatchToday/);
  assert.ok(page.includes(require("../netlify/lib/render-hall.cjs").header("admin")));
  for (const asset of ["hall-nav.css", "hall-nav.js", "hall-profile.css", "hall-profile.js"]) assert.ok(page.includes("/assets/" + asset));
  assert.match(page, /data-hall-page="admin"/);
  assert.match(page, /Sign out of admin/);
  assert.doesNotMatch(page, /<a[^>]+href="\/[^"]*"[^>]+target="_blank"/);
  assert.match(page, /id="partner-list"/);
  assert.doesNotMatch(page, /id="recent-payments"|id="payments-status"|id="payments-title"/);
  for (const access of [null,"t1","t2","manuel"]) {
    const response = await handler({ httpMethod:"GET", path:require("../netlify/lib/owner-route").ownerPath(), queryStringParameters:{view:"hunts"}, headers:access?{cookie:`${auth.COOKIE_NAME}=${auth.createSession(access)}`}:{}});
    assert.equal(response.statusCode, 404);
      assert.equal(response.headers.Location, undefined);
  }
});

test("independent report failures preserve useful data without inventing zero or fetching dashboard payment ledgers", async () => {
  const records = structuredClone(fixture); records[1].name = "<img src=x>";
  const app = await start({ directory: () => ({ ok: true, partners: records }), stats: code => code === "t1" ? { status: 503 } : { ok: true, metrics: { visits: 9, ngr: 20 }, range: { key: "month" } } });
  assert.equal(app.nodes.get("summary-total").textContent, "3");
  assert.equal(app.nodes.get("summary-ready").textContent, "1");
  assert.match(app.card("t1").find("partner-source").textContent, /unavailable/);
  assert.match(app.card("t1").find("partner-metrics").textContent, /—/);
  assert.match(app.card("t2").find("partner-metrics").textContent, /9/);
  assert.match(app.card("t2").find("partner-name").textContent, /<img src=x>/);
  assert.equal(app.card("t2").descendants().some(node => node.tagName === "img"), false);
  assert.equal(app.calls.filter(call => call.url.includes("partner-stats")).length, 2);
  assert.equal(app.calls.some(call => call.url.includes("partner-payments")), false);
});

test("admin runs at most two partner reports at a time, and a failed report frees its slot", async () => {
  const partners = Array.from({length: 6}, (_, i) => ({
    ...structuredClone(fixture[0]), code: `t${i+1}`, landingPath: `/t${i+1}`, dashboardPath: `/t${i+1}-dashboard`
  }));
  const pending = [], started = [];
  const app = await start({
    directory: () => ({ ok: true, partners }),
    stats: code => new Promise(resolve => { started.push(code); pending.push(resolve); })
  });
  const success = { ok: true, metrics: { visits: 7 }, range: { key: "month" } };
  assert.deepEqual(started, ["t1", "t2"]);
  for (let i = 0; i < partners.length; i++) {
    assert.equal(pending.length, Math.min(2, partners.length - i));
    pending.shift()(i === 0 ? { status: 502 } : success);
    await app.settle();
  }
  assert.deepEqual(started, partners.map(p => p.code));
  assert.match(app.card("t1").find("partner-source").textContent, /unavailable/);
  assert.match(app.card("t6").find("partner-metrics").textContent, /7/);
});

test("search and private workflow filtering use registry data", async () => {
  const app = await start();
  app.nodes.get("partner-search").value = "150649";
  app.nodes.get("partner-search").fire("input");
  assert.equal(app.card("t1").hidden, true);
  assert.equal(app.card("t2").hidden, false);
  assert.equal(app.nodes.get("smt-campaign").hidden, true);
  app.nodes.get("partner-search").value = "";
  app.nodes.get("workflow-filter").value = "paused";
  app.nodes.get("workflow-filter").fire("change");
  assert.equal(app.nodes.get("no-matches").hidden, false);
});

test("T7 appears with campaigns and never uses the numbered partner stats API", async () => {
  const app = await start();
  const smt = app.nodes.get("smt-campaign");
  assert.equal(smt.hidden, false);
  assert.match(app.nodes.get("directory-status").textContent, /^3 of 3/);
  for (const query of ["T7", "t7smt", "SoccerMatchToday", "soccer match today"]) {
    app.nodes.get("partner-search").value = query;
    app.nodes.get("partner-search").fire("input");
    assert.equal(smt.hidden, false);
    assert.equal(app.card("t1").hidden, true);
    assert.equal(app.card("t2").hidden, true);
    assert.equal(app.nodes.get("no-matches").hidden, true);
    assert.match(app.nodes.get("directory-status").textContent, /^1 of 3/);
  }
  app.nodes.get("workflow-filter").value = "active";
  app.nodes.get("workflow-filter").fire("change");
  assert.equal(smt.hidden, true);
  app.nodes.get("workflow-filter").value = "separate";
  app.nodes.get("workflow-filter").fire("change");
  assert.equal(smt.hidden, false);
  assert.equal(app.calls.some(call => /partner=t7|7smt/.test(call.url)), false);
  app.events.get("thorshall:admin-session-expired")();
  assert.equal(smt.hidden, true);
});

test("draft notes and workflow changes keep save and cancel in reach without losing the current filters", async () => {
  const app = await start();
  const search = app.nodes.get("partner-search"), filter = app.nodes.get("workflow-filter");
  search.value = "t2"; search.fire("input");
  filter.value = "review"; filter.fire("change");
  const card = app.card("t2");
  card.find("partner-edit-toggle").fire("click");
  const form = card.find("notes-form");
  const notes = form.descendants().find(node => node.tagName === "textarea");
  const workflow = form.descendants().find(node => node.tagName === "select");
  notes.value = "Draft"; notes.fire("input");
  assert.equal(search.disabled, true);
  assert.equal(filter.disabled, true);
  // A queued filter event must not hide the only editor that can resolve this draft.
  search.value = "t1"; search.fire("input");
  assert.equal(card.hidden, false);
  search.value = "t2";
  notes.value = fixture[1].management.notes; notes.fire("input");
  assert.equal(search.disabled, false);
  assert.equal(filter.disabled, false);
  workflow.value = "paused"; workflow.fire("change");
  assert.equal(filter.disabled, true);
  form.descendants().find(node => node.textContent === "Cancel").fire("click");
  assert.equal(search.disabled, false);
  assert.equal(filter.disabled, false);
  assert.equal(search.value, "t2");
  assert.equal(filter.value, "review");
  assert.equal(card.hidden, false);
  assert.equal(app.card("t1").hidden, true);
  card.find("partner-edit-toggle").fire("click");
  workflow.value = "paused"; workflow.fire("change");
  await form.fire("submit");
  assert.equal(search.disabled, false);
  assert.equal(filter.disabled, false);
  assert.equal(card.hidden, true);
  filter.value = "paused"; filter.fire("change");
  assert.equal(card.hidden, false);
});

test("private note saves use expected revision and an ambiguous retry keeps the identical payload", async () => {
  let attempt = 0;
  const app = await start({ mutate: async (url, payload) => ++attempt === 1 ? new Error("Connection lost") : { ok: true, partner: { ...structuredClone(fixture[1]), management: { ...payload, revision: 2 } } } });
  const card = app.card("t2");
  card.find("partner-edit-toggle").fire("click");
  const form = card.find("notes-form");
  const notes = form.descendants().find(node => node.tagName === "textarea");
  const workflow = form.descendants().find(node => node.tagName === "select");
  notes.value = "Contact partner next week"; notes.fire("input");
  workflow.value = "paused";
  assert.equal(app.nodes.get("refresh-all").disabled, true);
  card.find("partner-edit-toggle").fire("click");
  assert.equal(notes.value, "Contact partner next week");
  await form.fire("submit");
  assert.equal(notes.disabled, true);
  assert.match(form.textContent, /Retry save/);
  const search = app.nodes.get("partner-search"), filter = app.nodes.get("workflow-filter");
  assert.equal(search.disabled, true);
  assert.equal(filter.disabled, true);
  filter.value = "active"; filter.fire("change");
  assert.equal(card.hidden, false);
  filter.value = "all";
  assert.equal(form.descendants().find(node => node.textContent === "Retry save").disabled, false);
  let prevented = false;
  app.events.get("beforeunload")({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  await form.fire("submit");
  const writes = app.calls.filter(call => call.options.method);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].options.body, writes[1].options.body);
  assert.equal(JSON.parse(writes[0].options.body).expectedRevision, 1);
  assert.equal(form.hidden, true);
  assert.equal(search.disabled, false);
  assert.equal(filter.disabled, false);
  assert.equal(card.find("partner-workflow").textContent, "On hold");
  assert.equal(app.nodes.get("summary-review").textContent, "0");
});

test("revision conflict reload failure blocks another write until workspace refresh", async () => {
  let reads = 0;
  const app = await start({ directory: () => ++reads > 1 ? { status: 503 } : { ok: true, partners: structuredClone(fixture) }, mutate: async () => ({ status: 409 }) });
  const card = app.card("t2");
  card.find("partner-edit-toggle").fire("click");
  await card.find("notes-form").fire("submit");
  assert.equal(card.find("partner-edit-toggle").disabled, true);
  assert.match(card.find("card-message").textContent, /before editing/);
});

test("expired session clears all private data and stops queued requests", async () => {
  const partners = Array.from({ length: 6 }, (_, index) => ({ ...structuredClone(fixture[0]), code: `t${index + 1}`, landingPath: `/t${index + 1}`, dashboardPath: `/t${index + 1}-dashboard` }));
  const app = await start({ directory: () => ({ ok: true, partners }), stats: () => ({ status: 401 }) });
  assert.equal(app.nodes.get("session-error").hidden, false);
  assert.equal(app.nodes.get("partner-search").disabled, true);
  assert.equal(app.nodes.get("workflow-filter").disabled, true);
  assert.equal(app.nodes.get("partner-list").children.length, 0);
  assert.equal(app.nodes.get("summary-total").textContent, "—");
  assert.equal(app.nodes.get("refresh-all").disabled, true);
  assert.ok(app.calls.filter(call => call.url.includes("partner-stats")).length < partners.length);
  assert.equal(app.calls.some(call => call.url.includes("partner-payments")), false);
});

test("bfcache leaving clears notes and restore refetches authorized directory", async () => {
  const app = await start();
  const card = app.card("t2");
  card.find("partner-edit-toggle").fire("click");
  const notes = card.find("notes-form").descendants().find(node => node.tagName === "textarea");
  notes.value = "Private unsaved notes";
  app.events.get("pagehide")();
  assert.equal(notes.value, "");
  assert.equal(app.nodes.get("partner-list").children.length, 0);
  app.events.get("pageshow")({ persisted: true });
  await app.settle();
  assert.equal(app.nodes.get("partner-list").children.length, 2);
  assert.equal(app.calls.filter(call => call.url === "/.netlify/functions/admin-data").length, 2);
});

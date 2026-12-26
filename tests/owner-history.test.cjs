"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
require("../assets/rainbet-tips");
const { historyBatch, batch } = globalThis.RainbetTips;
const { createHandler } = require("../netlify/lib/giveaway-handler");
const { LEDGER_KEY, validateLedger, MAX_ENTRIES } = require("../netlify/lib/giveaway-store");
const { DETAILS_KEY } = require("../netlify/lib/giveaway-details");
const { renderAdminPage } = require("../netlify/lib/admin-page");
const fixture = "My username: secret-sender\nComplete q-ref-A Tip Sent Ásta $3.25 Dec 12, 10:03 PM\nComplete q-ref-B Tip Sent Rose... $5.25 Dec 12, 9:42 PM";
const url="https://thorshall.gg/.netlify/functions/giveaways";
function setup() {
  const rows = new Map(), writes=[], reads=[], logs=[];
  let counter=0, clock=0;
  const store = {
    async getWithMetadata(key, options) {
      assert.equal(options.consistency, "strong");
      reads.push(key);
      return structuredClone(rows.get(key) || null);
    },
    async setJSON(key, data, condition) {
      if (rows.has(key) ? condition.onlyIfMatch !== rows.get(key).etag : !condition.onlyIfNew) return {modified:false};
      const etag = "v"+(++counter);
      writes.push(key);
      rows.set(key, { data:structuredClone(data), etag });
      return {modified:true, etag};
    }
  };
  const handle = createHandler({ accessFor: e => e.access, connectStore: () => store,
    now: () => new Date(Date.UTC(2026,11,25,21,25,clock++)), logDiagnostic: x => logs.push(x) });
  async function call(method="GET", body, query={}, access="admin") {
    const r = await handle({httpMethod:method, rawUrl:url, access, queryStringParameters:query,
      headers:{origin:"https://thorshall.gg",host:"thorshall.gg","content-type":"application/json","x-thorshall-request":"giveaways"},
      body:JSON.stringify(body)});
    return {status:r.statusCode, data:JSON.parse(r.body),headers:r.headers};
  }
  return {rows,store,reads,writes,logs,call,history:async()=> (await call("GET",undefined,{history:"1"})).data};
}
test("private timeline enforces owner access before reads, including restoration", async () => {
  const t=setup();
  const tips = await historyBatch(fixture);
  for(const access of ["", "partner","t1"]) {
    assert.equal((await t.call("GET",undefined,{history:"1"},access)).status,access?403:401);
    assert.equal((await t.call("POST",{tips,detailsOnly:true},{},access)).status,access?403:401);
  }
  assert.deepEqual(t.reads,[]);
  assert.equal((await t.call("GET",undefined,{history:"1",bad:"1"})).status,400);
  assert.equal((await t.call("POST",{tips},{history:"1"})).status,400);
  const owner = await t.call("GET",undefined,{history:"1"});
  assert.equal(owner.status,200);
  assert.match(owner.headers["Cache-Control"],/private, no-store/);
  assert.equal(owner.headers["Netlify-CDN-Cache-Control"],"no-store");
  assert.match(renderAdminPage(),/id="giveaway-history-tab"/);
});
test("details stay out of the original ledger, tracker overview and public endpoint", async () => {
  const t=setup();
  const tips=await historyBatch(fixture);
  const save=await t.call("POST",{tips});
  assert.equal(save.status,201);assert.equal(save.data.totalMinor,850);
  assert.doesNotMatch(JSON.stringify(save),/Rose|Ásta|recipient|tipDate/);
  const ledger = t.rows.get(LEDGER_KEY).data;
  assert.doesNotMatch(JSON.stringify(ledger),/recipient|tipDate|Rose|Ásta/);
  assert.doesNotMatch(JSON.stringify([...t.rows.values()]),/secret-sender|q-ref-A|q-ref-B/);
  assert.equal(validateLedger(ledger).totalMinor,850);
  assert.deepEqual((await t.history()).entries.map(e=>[e.recipient,e.tipDate]),[["Ásta","Dec 12, 10:03 PM"],["Rose...","Dec 12, 9:42 PM"]]);
  const {createHallTotal}=await import("../netlify/lib/hall-total.mjs");
  t.reads.length=0;
  const response=await createHallTotal(()=>t.store)(new Request("https://thorshall.gg/.netlify/functions/hall-total"),{deploy:{context:"production",published:true}});
  assert.deepEqual(await response.json(),{available:true,currency:"USD",totalMinor:850});
  assert.deepEqual(t.reads,[LEDGER_KEY]);
});
test("backfill is metadata-only, skips unknown IDs and amount mismatches, and never replaces history", async () => {
  const t=setup();
  await t.call("POST",{tips:await batch(fixture)});
  const manual={ requestId:randomUUID(),amount:"7.11" };
  await t.call("POST",manual);
  const before=structuredClone(t.rows.get(LEDGER_KEY)), origin=t.writes.length;
  const archive = await historyBatch(fixture+"\nComplete unseen999 Tip Sent Alice $7.11 Jan 3, 4:15 PM");
  archive[1].amount="100.00";
  const r = await t.call("POST",{tips:archive,detailsOnly:true});
  assert.deepEqual([r.data.matched,r.data.updated,r.data.skipped,r.data.totalMinor],[1,1,2,1561]);
  const retry=await t.call("POST",{tips:[{...archive[0],recipient:"Changed"}],detailsOnly:true});
  assert.equal(retry.data.updated,0);
  assert.deepEqual(t.writes.slice(origin),[DETAILS_KEY]);
  assert.deepEqual(t.rows.get(LEDGER_KEY),before);
  assert.deepEqual((await t.history()).entries.map(e=>e.recipient),[undefined,"Ásta",undefined]);
});
test("a lost acknowledgement on private fields is safe to retry and does not change money twice",async()=>{
  const t=setup(), writer=t.store.setJSON, tips=await historyBatch(fixture);
  t.store.setJSON=async(key,...args)=>{
    const result=await writer(key,...args);
    if (key===DETAILS_KEY) throw new Error("private test data");
    return result;
  };
  const r=await t.call("POST",{tips});
  assert.equal(r.status,503);assert.equal(t.rows.get(LEDGER_KEY).data.totalMinor,850);
  assert.doesNotMatch(JSON.stringify(t.logs),/private test data|Rose|Ásta/);
  t.store.setJSON=writer;
  assert.equal((await t.call("POST",{tips})).data.duplicate,true);
  assert.equal((await t.history()).entries.length,2);
  assert.deepEqual(t.writes,[LEDGER_KEY,DETAILS_KEY]);
});
test("manual and imported tips coexist, voids stay visible and a re-paste never revives them",async()=>{
  const t=setup(),tips=await historyBatch(fixture);
  await t.call("POST",{tips});
  const post={requestId:randomUUID(),amount:"0.95",recipient:"Edda",tipDate:"Dec 13, 10:15 PM"};
  assert.equal((await t.call("POST",post)).status,201);
  const orig=await t.history();
  assert.equal(orig.entries[0].source,"manual");
  const undo={requestId:randomUUID(),entryId:orig.entries[1].id,expectedRevision:orig.revision};
  assert.equal((await t.call("PATCH",undo)).status,200);
  await t.call("POST",{tips});
  const latest=await t.history();
  assert.equal(latest.totalMinor,620);assert.equal(latest.count,2);
  assert.equal(latest.entries[1].status,"void");assert.equal(latest.entries[1].recipient,"Ásta");
});
test("concurrent saves retain both updates and history extends beyond the latest twenty",async()=>{
  const t=setup();
  const batchA=await historyBatch(fixture);
  const batchB=await historyBatch(fixture.replaceAll("q-ref-","test2-"));
  const results = await Promise.all([t.call("POST",{tips:batchA}),t.call("POST",{tips:batchB})]);
  assert.ok(results.every(r=>r.status===201));
  assert.equal((await t.history()).entries.filter(e=>e.recipient).length,4);
  for(let i=0;i<21;i++) await t.call("POST",{requestId:randomUUID(),amount:"1.00"});
  const data=await t.history();
  assert.equal(data.entries.length,25);assert.equal(data.totalMinor,3800);
  assert.equal((await t.call()).data.entries.length,20);
});
test("invalid private fields fail before any write, corrupt history cannot erase entries or stop aggregate reads",async()=>{
  const t=setup(),tips=await historyBatch(fixture);
  for(const bad of [{sender:"username"},{tipDate:"http://wrong"},{recipient:"<invalid>"},{recipient:"too long".repeat(25)}]){
    assert.equal((await t.call("POST",{tips:[{...tips[0],...bad}]})).status,400);
  }
  assert.equal(t.writes.length,0);
  await t.call("POST",{tips});
  t.rows.get(DETAILS_KEY).data.entries[0].sender="unapproved";
  assert.equal((await t.call("GET",undefined,{history:"1"})).status,503);
  assert.equal((await t.call()).data.totalMinor,850);
  assert.deepEqual(t.writes,[LEDGER_KEY,DETAILS_KEY]);
});

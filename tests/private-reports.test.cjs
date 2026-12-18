"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
process.env.STATS_SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.RAINBET_STATISTIC_TOKEN = "unit-test-only";
process.env.STATS_ADMIN_PASSWORD = crypto.randomUUID();
process.env.GEORGINA_CAMPAIGN_ID = "";
const auth = require("../netlify/lib/stats-auth");
const { handler: login } = require("../netlify/functions/stats-session");
const { handler: aggregate } = require("../netlify/functions/rainbet-stats");
const scopes = ["manuel","piyush","radhika","arshan","ayush","mithra","admin"];
const routes = Object.fromEntries(scopes.map(scope => {
  const suffix = scope === "admin" ? "partners" : scope === "ayush" ? scope : scope + "-range";
  return [scope, require("../netlify/functions/rainbet-stats-" + suffix).handler];
}));
function event(scope) {
  return { httpMethod:"GET", headers: scope ? { cookie: auth.COOKIE_NAME+"="+auth.createSession(scope) } : {},
    queryStringParameters: { range:"30d" } };
}
const totals = { wager:50, deposits_sum:20, visits_count:7, registrations_count:2, first_deposits_count:1, ggr:12, ngr:-7, sb_ngr:8 };
function check(result, code) {
  assert.equal(result.statusCode, code);
  assert.match(result.headers["Cache-Control"], /private, no-store/);
  assert.equal(result.headers["Netlify-CDN-Cache-Control"], "no-store");
  assert.equal(result.headers["CDN-Cache-Control"], "no-store");
  if (code===401) assert.deepEqual(JSON.parse(result.body), JSON.parse(auth.unauthorized().body));
}
test("each private route requires the matching signed session before cache or upstream access",async t=>{
  let calls=0;
  t.mock.method(global,"fetch",async()=>{calls++;return new Response(JSON.stringify({totals:{data:[totals]}}));});
  for (const [scope,read] of Object.entries(routes)) {
    const prior=calls;
    check(await read(event()),401);
    check(await read(event("t1")),401);
    check(await read({...event(scope),httpMethod:"POST"}),405);
    assert.equal(calls,prior);
    check(await read(event(scope)),200);
    assert.ok(calls>prior);
    const warmed=calls;
    for (const other of [null,...scopes.filter(s=>s!==scope && s!=="admin")]) {
      check(await read(event(other)),401);
    }
    check(await read(event("admin")),200);
    assert.equal(calls,warmed);
  }
});
test("Mithra and Ayush logins are scoped, with no default password",async ()=>{
  for(const [route,scope] of [["/partners","mithra"],["/ayush","ayush"]]){
    const key = "STATS_PASSWORD_"+scope.toUpperCase();
    delete process.env[key];
    assert.equal(auth.authenticate("",scope),"");
    process.env[key]=crypto.randomUUID();
    const result=await login({httpMethod:"POST",headers:{},body:new URLSearchParams({return:route,password:process.env[key]}).toString()});
    assert.equal(result.statusCode,303);
    assert.equal(result.headers.Location,route);
    assert.equal(auth.sessionAccess({headers:{cookie:result.headers["Set-Cookie"].split(";")[0]}}),scope);
  }
});
test("the public widget returns only the four displayed totals and no errors from the provider",async t=>{
  let payload={totals:{data:[totals]}};
  t.mock.method(global,"fetch",async()=>new Response(JSON.stringify(payload)));
  for(const scope of [null,"admin"]){
    const response=await aggregate(event(scope));
    assert.equal(response.statusCode,200);
    const {updated,...publicFields}=JSON.parse(response.body);
    assert.deepEqual(publicFields,{ok:true,available:true,wager:50,deposits:20,visits:7,registrations:2});
  }
  payload={rows:{data:[totals]},message:"private-details"};
  const response=await aggregate(event());
  assert.equal(response.statusCode,502);
  assert.doesNotMatch(response.body,/private-details|wager|ngr/);
});
test("the static tracker pages recover via their own sign-in route",()=>{
  for(const name of ["manuel","piyush","radhika","arshan"]){
    const page=fs.readFileSync(path.join(__dirname,"..",name+"-stats1.html"),"utf8");
    assert.ok(page.includes("stats-session?return=%2F"+name+"-stats1"));
  }
});

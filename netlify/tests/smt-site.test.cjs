'use strict';
const test=require('node:test');
const a=require('node:assert/strict');
const auth=require('../lib/stats-auth.js');
const site=require('../lib/smt/site.cjs');
const {memoryStore}=require('../lib/smt/storage.cjs');
const base='https://thorshall.gg', admin='/admin/7smt', dashboard='/7smt-dashboard';
const ms=Date.parse('2026-12-20T10:15:00.000Z');
const secrets={STATS_SESSION_SECRET:'unit-test-smt-sessions-only-never-production',
  STATS_ADMIN_PASSWORD:'unit-test-owner-private',RAINBET_STATISTIC_TOKEN:'unit-test-smt-api-only'};
const issue={action:'issue',version:'0'}, revoke={action:'revoke',version:'1'};
const login=password=>({action:'login',password});
const signed=role=>auth.COOKIE_NAME+'='+auth.createSession(role);

function fixture(t){
  const original=Object.fromEntries(Object.keys(secrets).map(k=>[k,process.env[k]]));
  Object.assign(process.env,secrets);
  const network=t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected network call')});
  t.after(()=>{
    for(const [k,v] of Object.entries(original))if(v===undefined)delete process.env[k];else process.env[k]=v;
    a.equal(network.mock.callCount(),0);
  });
  const store=memoryStore(),calls=[];
  const transport=async(url,options)=>{
    calls.push({url:new URL(url),options});
    return Response.json({campaign_id:184345,currency:'USD',rows:{totals:{data:[{
      visits_count:9,registrations_count:4,first_deposits_count:1,depositing_players_count:2,
      wager:{amount:'2,528.15',currency:'USD'},deposits_sum:'58.50',ggr:5,ngr:-12.50,sb_ngr:0
    }]}}});
  };
  const hit=(path,cookie='',fields,origin=base,production=true)=>site.handle(new Request(base+path,{
    method:fields?'POST':'GET',headers:{cookie,origin},body:fields?new URLSearchParams(fields):undefined
  }),{production,clock:()=>ms,env:process.env,transport,connect:()=>store});
  return {hit,calls,owner:signed('admin')};
}
function clean(text,...extra){
  for(const sensitive of [...Object.values(secrets),...extra])a.ok(!text.includes(sensitive),'credential exposed');
  a.doesNotMatch(text,/partner_income|Sample data|Demo data|Mithra|89073/);
}
async function passwordFor(f){
  const response=await f.hit(admin,f.owner,issue);
  a.equal(response.status,200);a.match(response.headers.get('cache-control'),/no-store/);
  const html=await response.text();clean(html,f.owner);
  const password=html.match(/<code id="viewer-password">([^<]+)<\/code>/)?.[1];
  a.ok(password&&password.length>=20);
  const again=await (await f.hit(admin,f.owner)).text();
  clean(again,password);a.doesNotMatch(again,/id="viewer-password"/);
  return password;
}

test('7smt requires production and a scoped login before any report request',async t=>{
  const f=fixture(t);
  for(const path of [admin,dashboard])a.ok((await f.hit(path,f.owner,undefined,base,false)).status>=400);
  a.equal((await f.hit(admin)).status,303);
  for(const cookie of ['',signed('t1')]){
    const r=await f.hit(dashboard,cookie);a.equal(r.status,200);
    const body=await r.text();clean(body);
    a.match(body,/SoccerMatchToday/);a.match(body,/name="password"/);
    a.doesNotMatch(body,/184345|Tracked visits|viewer-password|2,528\.15/);
    a.equal((await f.hit(admin,cookie,issue)).status,403);
  }
  a.equal(f.calls.length,0);
});
test('7smt owner opens a single UTC month-to-date USD report scoped to 184345',async t=>{
  const f=fixture(t),r=await f.hit(admin,f.owner);
  a.equal(r.status,200);a.match(r.headers.get('cache-control'),/no-store/);
  const html=await r.text();clean(html,f.owner);
  a.match(html,/184345/);a.match(html,/\$2,528\.15/);a.match(html,/-\$12\.50/);
  a.equal(f.calls.length,1);
  const [{url,options}]=f.calls,q=url.searchParams;
  a.equal(url.origin,'https://portal.rainbetpartners.com');
  a.equal(options.method,'GET');a.equal(options.redirect,'manual');
  a.equal(options.headers.Authorization,secrets.RAINBET_STATISTIC_TOKEN);
  a.deepEqual(q.getAll('campaign_ids[]'),['184345']);a.equal(q.get('conversion_currency'),'USD');
  a.equal(q.get('from'),'2026-12-01T00:00:00.000Z');a.equal(q.get('to'),new Date(ms).toISOString());
  clean(url.href);
});
test('one-time 7smt credentials grant only the partner view and revocation rejects both login and cookie',async t=>{
  const f=fixture(t);await f.hit(admin,f.owner);
  const other='https://other.invalid';
  a.equal((await f.hit(admin,f.owner,issue,other)).status,403);
  const password=await passwordFor(f);
  const stale=await f.hit(admin,f.owner,issue);
  a.equal(stale.status,409);clean(await stale.text(),password);
  a.equal((await f.hit(dashboard,'',login(password),other)).status,403);
  const r=await f.hit(dashboard,'',login(password));
  a.equal(r.status,303);a.equal(r.headers.get('location'),dashboard);
  const set=r.headers.get('set-cookie');
  for(const flag of [/HttpOnly/i,/Secure/i,/SameSite=(?:Strict|Lax)/i])a.match(set,flag);
  const cookie=set.split(';')[0];clean(cookie,password);
  a.equal(auth.sessionAccess({headers:{cookie}}),'');
  const page=await f.hit(dashboard,cookie);
  a.equal(page.status,200);a.match(page.headers.get('cache-control'),/no-store/);
  const body=await page.text();clean(body,password,cookie,f.owner);
  a.match(body,/View only/);a.match(body,/\$2,528\.15/);a.match(body,/-\$12\.50/);
  a.match(body,/Sportsbook NGR<\/dt>\s*<dd[^>]*>\$0\.00/);
  a.doesNotMatch(body,/Owner tools|viewer-password|\/admin\/7smt|value="(?:issue|revoke|sync)"|playrainbet\.com/);
  a.equal((await f.hit(admin,cookie)).status,303);
  a.equal((await f.hit(admin,cookie,revoke)).status,403);
  a.equal((await f.hit(dashboard,cookie,revoke)).status,403);
  a.equal((await f.hit(admin,f.owner,revoke,other)).status,403);
  a.match(await (await f.hit(dashboard,cookie)).text(),/\$2,528\.15/);
  const revoked=await f.hit(admin,f.owner,revoke);
  a.equal(revoked.status,303);clean(await revoked.text(),password);
  a.equal((await f.hit(admin,f.owner,revoke)).status,409);
  a.doesNotMatch(await (await f.hit(dashboard,cookie)).text(),/Tracked visits|2,528\.15/);
  const retry=await f.hit(dashboard,'',login(password));
  a.equal(retry.status,401);clean(await retry.text(),password);
});
test('owner snapshot contains only the authenticated partner projection',async t=>{
  const f=fixture(t);await f.hit(admin,f.owner);
  const password=await passwordFor(f),action={action:'snapshot'};
  a.equal((await f.hit(admin,signed('t1'),action)).status,403);
  const response=await f.hit(admin,f.owner,action);
  a.equal(response.status,200);a.match(response.headers.get('cache-control'),/no-store/);
  const html=await response.text();clean(html,password,f.owner);
  a.match(html,/Campaign 184345/);a.match(html,/\$2,528\.15/);
  a.doesNotMatch(html,/<script|<form|\/admin\/7smt|viewer-password|playrainbet\.com|name="amount"/);
});
test('Prelaunch, trial, renewal and statement have distinct scopes and the banner is opt-in',async t=>{
  const f=fixture(t),store=memoryStore(), origin=base,headers={origin,cookie:f.owner};
  let now=ms;
  const options={production:true,clock:()=>now,env:process.env,connect:()=>store,
    transport:async url=>Response.json({campaign_id:184345,totals:{
      visits_count:4,registrations_count:2,first_deposits_count:1,deposits_sum:10,
      wager:30,ngr:0,sb_ngr:-16.79,depositing_players_count:1,ggr:1}})};
  const save=fields=>site.handle(new Request(base+admin,{method:'POST',headers,body:new URLSearchParams(fields)}),options);
  const read=async()=> (await site.handle(new Request(base+admin,{headers}),options)).text();
  const banner=()=>site.redirect(new Request(base+'/go/soccermatchtoday',{headers:{accept:'text/html','user-agent':'Mozilla/5.0 ExampleBrowser'}}),{geo:{country:{code:'NZ'}}},options);
  a.equal((await banner()).status,404);
  a.match(await read(),/Pre-launch figures/);
  a.equal((await save({action:'settle',key:'2026-12-mtd',revision:1,ref:'xx',amount:70,verified:'yes'})).status,409);
  a.equal((await save(issue)).status,200);
  const setup={action:'settings',version:1,start:'2026-12-20',renew:'yes',enabled:'yes',countries:'NZ'};
  a.equal((await save(setup)).status,409);
  a.equal((await save({...setup,approved:'yes',countries:'US'})).status,409);
  a.equal((await save({...setup,approved:'yes'})).status,303);
  a.equal((await save({...setup,version:2,start:'2026-12-18'})).status,409);
  a.equal((await banner()).status,302); // Do not follow the returned redirect.
  now+=60000;
  const opened=await read();
  a.doesNotMatch(opened,/Pre-launch figures/);
  a.match(opened,/2026-12-trial/);
  a.match(opened,/Banner clicks<\/dt><dd class="">1/);
  const settlement={action:'settle',key:'2026-12-trial',revision:1,verified:'yes',ref:'smt-202612',amount:'15.75'};
  a.equal((await save(settlement)).status,409);
  now=Date.parse('2027-01-25T22:00:00Z');
  await site.refresh(options);
  const split=await read();
  a.match(split,/2027-01-renewal · 50%/);
  a.match(split,/2027-01-trial · 100%/);
  const revision=Number(split.match(/name="revision" value="(\d+)"/)[1]);
  a.equal((await save({...settlement,revision})).status,303);
  a.equal((await save({...settlement,action:'pay',ref:'pay-123',revision:revision+1})).status,303);
  a.match(await read(),/Recorded payment · pay-123/);
  a.equal((await save({...revoke,version:2})).status,303);
  a.equal((await banner()).status,404);
});

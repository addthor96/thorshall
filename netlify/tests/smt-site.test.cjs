'use strict';
process.env.STATS_SESSION_SECRET='unit-test-smt-sessions-only-never-production';
const test=require('node:test');
const a=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const auth=require('../lib/stats-auth.js');
const site=require('../lib/smt/site.cjs');
const {memoryStore}=require('../lib/smt/storage.cjs');
const base='https://thorshall.gg', admin=require('../lib/smt/config.cjs').ADMIN, dashboard='/t7smt-dashboard';
const ms=Date.parse('2026-12-20T10:15:00.000Z');
const secrets={STATS_SESSION_SECRET:'unit-test-smt-sessions-only-never-production',
  STATS_ADMIN_PASSWORD:'unit-test-owner-private',RAINBET_STATISTIC_TOKEN:'unit-test-smt-api-only'};
const issue={action:'issue',version:'0'}, revoke={action:'revoke',version:'1'};
const login=password=>({action:'login',password});
const signed=role=>auth.COOKIE_NAME+'='+auth.createSession(role);

// The ID belongs to an authenticated partner screen only. In particular the
// owner settings, public login, downloadable report and filename must omit it.
function surface(html,privateDashboard=false){
  a.equal(html.includes('999999990'),privateDashboard,'campaign ID visibility');
  a.ok(!/playrainbet\.com|\/go\/soccermatchtoday|Banner clicks|Clicks through|banner (?:redirect|URL)|stop redirect|redirect (?:enabled|off)|name="(?:enabled|countries|approved)"/i.test(html),
    'removed banner controls, URL or counter exposed');
}
function configured(){
  const store=memoryStore();
  return {...store,get:key=>key==='binding/soccermatchtoday'?Promise.resolve({id:'999999990'}):store.get(key)};
}
function fixture(t){
  const original=Object.fromEntries(Object.keys(secrets).map(k=>[k,process.env[k]]));
  Object.assign(process.env,secrets);
  const network=t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected network call')});
  t.after(()=>{
    for(const [k,v] of Object.entries(original))if(v===undefined)delete process.env[k];else process.env[k]=v;
    a.equal(network.mock.callCount(),0);
  });
  const store=configured(),calls=[];
  const transport=async(url,options)=>{
    calls.push({url:new URL(url),options});
    return Response.json({campaign_id:999999990,currency:'USD',rows:{totals:{data:[{
      visits_count:9,registrations_count:4,first_deposits_count:1,depositing_players_count:2,
      wager:{amount:'2,528.15',currency:'USD'},deposits_sum:'58.50',ggr:5,ngr:-12.50,sb_ngr:0
    }]}}});
  };
  const hit=async(path,cookie='',fields,origin=base,production=true)=>{
    const response=await site.handle(new Request(base+path,{
      method:fields?'POST':'GET',headers:{cookie,origin},body:fields?new URLSearchParams(fields):undefined
    }),{production,clock:()=>ms,env:process.env,transport,connect:()=>store});
    for(const key of ['location','content-disposition'])surface(response.headers.get(key)||'');
    const html=await response.clone().text();
    const partnerView=new URL(base+path).pathname.toLowerCase()===dashboard.toLowerCase()&&!fields&&response.status===200&&
      cookie!==''&&!/name="password"/.test(html);
    surface(html,partnerView);
    return response;
  };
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

test('t7smt-dashboard uses the canonical title and admin link, redirects all previous links',async t=>{
  const f=fixture(t);
  for(const path of [dashboard,dashboard+'?utm_source=chatgpt.com']){
    const r=await f.hit(path);a.equal(r.status,200);
    const html=await r.text();
    a.match(html,/<title>[^<]*t7smt-dashboard[^<]*<\/title>/);
    a.match(html,/name="password"/);
  }
  for(const previous of ['/7smt-dashboard','/T7-dashboard','/t7-dashboard']){
    const old=await f.hit(previous+'?utm_source=chatgpt.com');
    a.equal(old.status,303);a.equal(old.headers.get('location'),dashboard);
  }
  a.equal(f.calls.length,0);
  const management=await f.hit(admin,f.owner);a.equal(management.status,200);
  const html=await management.text();
  a.match(html,/href="(?:https:\/\/thorshall\.gg)?\/t7smt-dashboard"/);
  a.doesNotMatch(html,/\/7smt-dashboard|\/t7-dashboard/i);
});
test('7smt requires production and a scoped login before any report request',async t=>{
  const f=fixture(t);
  for(const path of [admin,dashboard])a.ok((await f.hit(path,f.owner,undefined,base,false)).status>=400);
  a.equal((await f.hit(admin)).status,404);
  for(const cookie of ['',signed('t1')]){
    const r=await f.hit(dashboard,cookie);a.equal(r.status,200);
    const body=await r.text();clean(body);
    a.match(body,/SoccerMatchToday/);a.match(body,/name="password"/);
    a.doesNotMatch(body,/999999990|Tracked visits|viewer-password|2,528\.15/);
    a.equal((await f.hit(admin,cookie,issue)).status,403);
  }
  a.equal(f.calls.length,0);
});
test('7smt owner opens a single UTC month-to-date USD report scoped to 999999990',async t=>{
  const f=fixture(t),r=await f.hit(admin,f.owner);
  a.equal(r.status,200);a.match(r.headers.get('cache-control'),/no-store/);
  const html=await r.text();clean(html,f.owner);
  a.match(html,/Tracked visits/);a.match(html,/\$2,528\.15/);a.match(html,/-\$12\.50/);
  a.equal(f.calls.length,1);
  const [{url,options}]=f.calls,q=url.searchParams;
  a.equal(url.origin,'https://portal.rainbetpartners.com');
  a.equal(options.method,'GET');a.equal(options.redirect,'manual');
  a.equal(options.headers.Authorization,secrets.RAINBET_STATISTIC_TOKEN);
  a.deepEqual(q.getAll('campaign_ids[]'),['999999990']);a.equal(q.get('conversion_currency'),'USD');
  a.equal(q.get('from'),'2026-12-01T00:00:00.000Z');a.equal(q.get('to'),new Date(ms).toISOString());
  clean(url.href);
});
test('queries on both dashboard routes preserve authentication and ignore tracking parameters without a self-redirect',async t=>{
  const f=fixture(t);
  await f.hit(admin,f.owner);
  const password=await passwordFor(f);
  const viewer=(await f.hit(dashboard,'',login(password))).headers.get('set-cookie').split(';')[0];
  for(const [path,cookie] of [[admin,''],[admin,f.owner],[dashboard,''],[dashboard,viewer],[dashboard,f.owner]]){
    const plain=await f.hit(path,cookie),body=await plain.text();
    if(path===dashboard&&cookie){surface(body,true);a.match(body,/Tracked visits/)}
    for(const query of ['?utm_source=chatgpt.com','?campaign_id=89073&return=https%3A%2F%2Fexample.invalid&x=1&x=2']){
      const r=await f.hit(path+query,cookie);
      a.equal(r.status,plain.status);a.equal(r.headers.get('location'),plain.headers.get('location'));
      a.ok((await r.text())===body,'query changed the response');
    }
  }
  a.equal(f.calls.length,1);
  a.deepEqual(f.calls[0].url.searchParams.getAll('campaign_ids[]'),['999999990']);
});
test('the retired redirect is not a route or a site action',async t=>{
  const f=fixture(t);
  a.equal(site.redirect,undefined);
  const functions=path.join(__dirname,'../functions');
  for(const file of fs.readdirSync(functions).filter(name=>/^smt-.*\.[cm]?js$/.test(name))){
    a.ok(!fs.readFileSync(path.join(functions,file),'utf8').includes('/go/soccermatchtoday'),file);
  }
  for(const cookie of ['',f.owner]){
    const r=await f.hit('/go/soccermatchtoday',cookie);
    a.equal(r.status,404);a.equal(r.headers.get('location'),null);
  }
  a.equal(f.calls.length,0);
});
test('private ID stays scoped to the authenticated dashboard even without a provider connection',async t=>{
  const f=fixture(t);delete process.env.RAINBET_STATISTIC_TOKEN;
  const adminPage=await f.hit(admin,f.owner);
  a.equal(adminPage.status,200);surface(await adminPage.text());
  const viewer=await f.hit(dashboard,f.owner);
  a.equal(viewer.status,200);
  const html=await viewer.text();surface(html,true);
  a.match(html,/Tracked visits/);a.doesNotMatch(html,/\$\d/);
  a.equal(f.calls.length,0);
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
  a.match(body,/<title>[^<]*t7smt-dashboard[^<]*<\/title>/);
  surface(body,true);a.match(body,/Tracked visits/);
  a.doesNotMatch(body,/View only|>Admin</i);
  a.match(body,/<button>Sign out<\/button>/);a.match(body,/\$2,528\.15/);a.match(body,/-\$12\.50/);
  a.match(body,/Sportsbook NGR<\/dt>\s*<dd[^>]*>\$0\.00/);
  a.doesNotMatch(body,/Owner tools|viewer-password|\/admin\/7smt|value="(?:issue|revoke|sync)"|playrainbet\.com/);
  a.equal((await f.hit(admin,cookie)).status,404);
  a.equal((await f.hit(admin,cookie,revoke)).status,403);
  a.equal((await f.hit(dashboard,cookie,revoke)).status,403);
  a.equal((await f.hit(admin,f.owner,revoke,other)).status,403);
  a.match(await (await f.hit(dashboard,cookie)).text(),/\$2,528\.15/);
  const revoked=await f.hit(admin,f.owner,revoke);
  a.equal(revoked.status,303);clean(await revoked.text(),password);
  a.equal((await f.hit(admin,f.owner,revoke)).status,409);
  a.doesNotMatch(await (await f.hit(dashboard,cookie)).text(),/999999990|Tracked visits|2,528\.15/);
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
  a.match(response.headers.get('content-disposition'),/attachment;.*filename=.*\.html/i);
  a.match(html,/Tracked visits/);a.match(html,/\$2,528\.15/);
  a.doesNotMatch(html,/View only|>Admin<|Sign out|<script|<form|\/admin\/7smt|viewer-password|playrainbet\.com|name="amount"/);
});
test('Prelaunch, trial, renewal and statement have distinct scopes without redirect setup',async t=>{
  const f=fixture(t),store=configured(), origin=base,headers={origin,cookie:f.owner};
  let now=ms;
  const options={production:true,clock:()=>now,env:process.env,connect:()=>store,
    transport:async url=>Response.json({campaign_id:999999990,totals:{
      visits_count:4,registrations_count:2,first_deposits_count:1,deposits_sum:10,
      wager:30,ngr:0,sb_ngr:-16.79,depositing_players_count:1,ggr:1}})};
  const save=fields=>site.handle(new Request(base+admin,{method:'POST',headers,body:new URLSearchParams(fields)}),options);
  const read=async()=>{
    const html=await (await site.handle(new Request(base+admin,{headers}),options)).text();
    surface(html);return html;
  };
  a.match(await read(),/Pre-launch figures/);
  a.equal((await save({action:'settle',key:'2026-12-mtd',revision:1,ref:'xx',amount:70,verified:'yes'})).status,409);
  a.equal((await save(issue)).status,200);
  const setup={action:'settings',version:1,start:'2026-12-20',renew:'yes'};
  a.equal((await save({...setup,start:'2026-12-19'})).status,409);
  a.equal((await save(setup)).status,303);
  a.equal((await save({...setup,version:2,start:'2026-12-18'})).status,409);
  now+=60000;
  const opened=await read();
  a.doesNotMatch(opened,/Pre-launch figures/);
  a.match(opened,/2026-12-trial/);
  a.match(opened,/Tracked visits<\/dt><dd class="">4/);
  const settlement={action:'settle',key:'2026-12-trial',revision:1,verified:'yes',ref:'smt-202612',amount:'15.75'};
  a.equal((await save(settlement)).status,409);
  now=Date.parse('2027-01-25T22:00:00Z');
  await site.refresh(options);
  const split=await read();
  a.match(split,/data-period="2027-01-renewal"><summary>.*<small>Renewal · 50% partner share/);
  a.match(split,/data-period="2027-01-trial"><summary>.*<small>Trial · 100% partner share/);
  const revision=Number(split.match(/name="revision" value="(\d+)"/)[1]);
  a.equal((await save({...settlement,revision})).status,303);
  a.equal((await save({...settlement,action:'pay',ref:'pay-123',revision:revision+1})).status,303);
  a.match(await read(),/Recorded payment · pay-123/);
  a.equal((await save({...revoke,version:2})).status,303);
});
test('a missing or invalid private campaign binding cannot fall back to account totals',async t=>{
  const f=fixture(t), store=memoryStore();
  for(const bad of [null,{}, {id:''},{id:'12,45'},{id:'-1'}]){
    if(bad)await store.update('binding/soccermatchtoday',()=>bad);
    let called=false;
    const res=await site.handle(new Request(base+admin,{headers:{cookie:f.owner}}),
      {env:process.env,production:true,connect:()=>store,transport:()=>{called=true;throw Error()}});
    a.equal(res.status,503);a.equal(called,false);surface(await res.text());
  }
});
test('private pages normalize alternate links and reject posts with extra parameters',async t=>{
  const f=fixture(t);
  for(const path of [admin,dashboard]){
    const tagged=await f.hit(path+'/?utm_source=chatgpt.com');
    if(path===dashboard){
      a.equal(tagged.status,200);a.equal(tagged.headers.get('location'),null);
    }else{
      a.equal(tagged.status,404);a.equal(tagged.headers.get('location'),null);
    }
    for(const url of ['https://www.thorshall.gg'+path]){
      const res=await site.handle(new Request(url),{production:true,env:process.env});
      a.equal(res.status,303);a.equal(new URL(res.headers.get('location'),base).href,base+path);
    }
    a.equal((await f.hit(path+'?action=issue',f.owner,issue)).status,400);
  }
  a.equal(f.calls.length,0);
});

test('T7 accepts the existing owner password before viewer setup and after revocation',async t=>{
  const f=fixture(t);
  const form=login(secrets.STATS_ADMIN_PASSWORD);
  const blocked=await f.hit(dashboard,'',form,'https://other.invalid');
  a.equal(blocked.status,403);a.equal(blocked.headers.get('set-cookie'),null);
  for(const password of ['', 'not-an-admin-password']){
    const rejected=await f.hit(dashboard,'',login(password));
    a.equal(rejected.status,401);a.equal(rejected.headers.get('set-cookie'),null);
    clean(await rejected.text());
  }
  const enter=async(existing='')=>{
    const r=await f.hit(dashboard,existing,form);
    a.equal(r.status,303);a.equal(r.headers.get('location'),dashboard);
    const header=r.headers.get('set-cookie');clean(header);
    a.match(header,/^th_stats_session=.*; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800$/);
    const cookie=header.split(';')[0];
    const event={headers:{cookie}};
    a.equal(auth.sessionAccess(event),'admin');
    a.equal((await require('../functions/admin-dashboard').handler({...event,path:require('../lib/owner-route').ownerPath()})).statusCode,200);
    const page=await (await f.hit(dashboard,cookie)).text();
    clean(page,cookie);surface(page,true);
    a.match(page,/Tracked visits/);a.doesNotMatch(page,/View only|>Admin<|\/admin\/7smt/i);
    a.match(page,/stats-session\?logout=1/);
    return cookie;
  };
  const cookie=await enter();
  a.equal(f.calls.length,0);
  const password=await passwordFor(f);
  const viewer=(await f.hit(dashboard,'',login(password))).headers.get('set-cookie').split(';')[0];
  const management=await f.hit(admin,cookie);
  a.equal(management.status,200);
  a.equal((await f.hit(admin,cookie,revoke)).status,303);
  a.equal((await f.hit(dashboard,'',login(password))).status,401);
  await enter(signed('t1'));
  const end=await f.hit(dashboard,cookie,{action:'logout'});
  a.equal(end.headers.get('location'),'/.netlify/functions/stats-session?logout=1');
  const result=await require('../functions/stats-session').handler({
    headers:{cookie:cookie+'; '+viewer+'; th_gsc_session=old'},queryStringParameters:{logout:'1'}
  });
  const expired=result.multiValueHeaders['Set-Cookie'];
  a.deepEqual(expired.map(s=>s.split('=')[0]).sort(),[auth.COOKIE_NAME,auth.SMT_COOKIE,auth.GSC_COOKIE].sort());
  for(const value of expired)a.match(value,/Max-Age=0/);
});

test('T7 management has one campaign title, a matching style policy and private sections',async t=>{
  const f=fixture(t),response=await f.hit(admin,f.owner),html=await response.text();
  a.equal(response.status,200);a.equal((html.match(/<h1>/g)||[]).length,1);
  a.match(html,/<h1>SoccerMatchToday<\/h1>/);
  for(const id of ['overview','access','trial','statements','checks']){
    a.ok(html.includes('href="#'+id+'"'));
    a.ok(html.includes('class="pane" id="'+id+'"'));
  }
  const css=html.match(/<style>([\s\S]+?)<\/style>/)[1];
  const digest=require('node:crypto').createHash('sha256').update(css).digest('base64');
  a.ok(response.headers.get('content-security-policy').includes("style-src 'sha256-"+digest+"'"));
  a.match(html,/Trial not started/);a.match(html,/Set trial dates/);
  a.match(html,/aria-label="Download partner snapshot"/);
  a.doesNotMatch(html,/value="pay"|value="settle"/);
  for(const page of [await f.hit(dashboard,f.owner),await f.hit(dashboard),await f.hit(admin,f.owner,{action:'snapshot'})]){
    a.equal(page.status,200);
    a.doesNotMatch(await page.text(),/class="workspace|class="pane"|id="jump-|Set trial dates|\.workspace:has|value="sync"/);
  }
});

test('a failed refresh saves only its category, stays private, and clears on recovery',async t=>{
  const f=fixture(t),store=configured();
  let status=403;
  const transport=async()=>status===200?Response.json({campaign_id:999999990,totals:{
    visits_count:0,registrations_count:0,deposits_sum:0,wager:0,ngr:0,sb_ngr:0
  }}):new Response('private upstream body '+secrets.RAINBET_STATISTIC_TOKEN,{status});
  const open=(route,fields)=>site.handle(new Request(base+route,{
    method:fields?'POST':'GET',headers:{cookie:f.owner,origin:base},body:fields?new URLSearchParams(fields):undefined
  }),{production:true,clock:()=>ms,env:process.env,transport,connect:()=>store});
  const sync=()=>open(admin,{action:'sync',month:'2026-12'});
  const failed=await sync();
  a.equal(failed.headers.get('location'),admin+'#checks');
  const doc=await store.get('reports/smt-999999990-check');
  a.deepEqual(doc.attempts['2026-12'],{time:ms,ok:false,issue:'http_403'});
  const management=await (await open(admin)).text();
  a.match(management,/id="checks"[^]*HTTP 403/);
  const partner=await (await open(dashboard)).text();
  a.match(partner,/No figures have been verified yet/);
  a.doesNotMatch(partner,/HTTP 403|http_403|reporting permissions|Refresh month|View only|>Admin</);
  for(const body of [JSON.stringify(doc),management,partner])clean(body,'private upstream body');
  status=200;
  a.equal((await sync()).status,303);
  const restored=await (await open(admin)).text();
  a.doesNotMatch(restored,/Could not refresh|HTTP 403/);
  a.match(restored,/\$0\.00/);
});

test('an empty pre-launch check clears the old warning, uses the real timestamp and creates no financial rows',async t=>{
  const f=fixture(t),store=configured();
  let now=ms,reply={rows:{totals:{data:[]}}},calls=0;
  const options={production:true,env:process.env,clock:()=>now,connect:()=>store,
    transport:async()=>{calls++;return Response.json(reply)}};
  const open=(route,fields)=>site.handle(new Request(base+route,{
    method:fields?'POST':'GET',headers:{cookie:f.owner,origin:base},body:fields?new URLSearchParams(fields):undefined
  }),options);
  const path='reports/smt-999999990-check';
  await store.update(path,()=>({schema:1,scope:'smt-999999990-check',revision:1,rows:{},
    config:{name:'SoccerMatchToday',id:'999999990',start:null,checking:true,continued:false},
    attempts:{'2026-12':{time:ms-1000,ok:false,issue:'empty'}}}));
  const management=await (await open(admin)).text();
  clean(management);surface(management);
  a.equal(calls,1);
  a.match(management,/Rainbet API responded/);
  a.match(management,/No totals yet for this period/);
  a.doesNotMatch(management,/Could not refresh|Reporting inactive|Download partner snapshot|name="amount"|\$0\.00/);
  const doc=await store.get(path);
  a.deepEqual(doc.rows,{});
  a.deepEqual(doc.attempts['2026-12'],{time:ms,ok:true,emptyKeys:['2026-12-mtd']});
  now+=120000;
  const report=await (await open(dashboard)).text();
  surface(report,true);clean(report);
  a.match(report,/10:15 UTC/);a.match(report,/No totals yet/);
  a.match(report,/Tracked visits<\/dt><dd class="">—/);
  a.doesNotMatch(report,/10:17 UTC|Reporting inactive|failed|unavailable\. No figures|\$0\.00|View only|>Admin<|fromChecks/);
  a.equal((await open(admin,{action:'snapshot'})).status,409);
  await open(admin);a.equal(calls,1);
  const refresh={action:'sync',month:'2026-12',fromChecks:'1'};
  const result=await open(admin,refresh);
  a.equal(result.headers.get('location'),admin+'#checks');
  a.deepEqual((await store.get(path)).rows,{});
  reply={campaign_id:999999990,totals:{visits_count:0,registrations_count:0,deposits_sum:0,wager:0,ngr:0}};
  now+=60000;await open(admin,refresh);
  const updated=await (await open(dashboard)).text();
  a.doesNotMatch(updated,/No totals yet/);
  a.match(updated,/Tracked visits<\/dt><dd class="">0/);
  a.match(updated,/Casino NGR<\/dt><dd class="">\$0\.00/);
  a.match(updated,/Sportsbook NGR<\/dt><dd class="">—/);
});

test('T7 admin sign-in identifies the destination to the owner',async t=>{
  fixture(t);
  const result=await require('../functions/stats-session').handler({
    headers:{},httpMethod:'GET',queryStringParameters:{return:admin}
  });
  a.equal(result.statusCode,200);a.match(result.body,/SoccerMatchToday dashboard/);
  a.match(result.body,/Open dashboard/);a.ok(result.body.includes('name="return" value="'+admin+'"'));
  surface(result.body);clean(result.body);
});

test('automatic checks run in production before launch with viewer access off',async t=>{
  const f=fixture(t),store=configured(),key='reports/smt-999999990-check';
  const {config}=await import('../functions/smt-refresh.mjs');
  a.equal(config.schedule,'*/5 * * * *');
  let now=ms,calls=0;
  const opts={env:process.env,production:true,clock:()=>now,connect:()=>store,transport:async raw=>{
    const q=new URL(raw).searchParams;
    a.deepEqual(q.getAll('campaign_ids[]'),['999999990']);
    a.equal(q.get('from'),'2026-12-01T00:00:00.000Z');
    a.equal(q.get('to'),new Date(now).toISOString());
    if(++calls===1)return Response.json({rows:{data:[],totals:{data:[]}}});
    if(calls===3)return new Response('',{status:429});
    a.deepEqual(q.getAll('group_by[]'),['campaign']);
    const cells=Object.entries({visits_count:1,registrations_count:0,currency:'N/A',wager:0,deposits_sum:0})
      .map(([name,value])=>({name,value,type:typeof value}));
    return Response.json({report_type:'inline',rows:{data:[[{name:'campaign_id',value:999999990,type:'number'},...cells]]},
      totals:{data:[cells]},current_page:1,total_pages:1,total_count:1});
  }};
  await site.refresh({...opts,production:false});a.equal(calls,0);
  const get=async(path,cookie=f.owner)=>site.handle(new Request(base+path,{headers:{cookie}}),opts);
  await site.refresh(opts);
  a.deepEqual((await store.get(key)).rows,{});
  const first=await (await get(admin)).text();
  a.match(first,/Every 5 minutes/);a.match(first,/Last automatic check<\/dt><dd>[^<]+10:15 UTC/);
  a.match(first,/No totals yet/);
  now+=300000;await site.refresh(opts);
  const page=await (await get(dashboard)).text();
  a.match(page,/Tracked visits<\/dt><dd class="">1/);
  a.match(page,/Trial not started/);a.equal(calls,2);
  const loginPage=await (await get(dashboard,'')).text();
  a.doesNotMatch(loginPage,/Tracked visits|<script|999999990/);
  a.equal(await store.get('settings/999999990'),null);
  now+=300000;await a.rejects(site.refresh(opts),/Scheduled refresh failed/);
  const previous=await (await get(dashboard)).text();
  a.match(previous,/Tracked visits<\/dt><dd class="">1/);
  a.match(previous,/A report update failed/);
  a.equal((await store.get(key)).attempts['2026-12'].scheduled.ok,false);
  now+=300000;await site.refresh(opts);
  const doc=await store.get(key);
  a.deepEqual(doc.attempts['2026-12'].scheduled,{time:now,ok:true});
  a.equal(doc.rows['2026-12-mtd'].share,0);a.equal(doc.rows['2026-12-mtd'].history.length,1);
  a.equal(doc.rows['2026-12-mtd'].history[0].to,new Date(now).toISOString());
  const scheduledTime=now;now+=60000;
  const r=await site.handle(new Request(base+admin,{method:'POST',headers:{origin:base,cookie:f.owner},
    body:new URLSearchParams({action:'sync',month:'2026-12'})}),opts);
  a.equal(r.status,303);
  const after=await store.get(key);
  a.equal(after.attempts['2026-12'].scheduled.time,scheduledTime);
  a.equal(after.rows['2026-12-mtd'].history.length,2);
  a.equal(after.config.start,null);
});

test('only authenticated live reports receive the fixed reload script and CSP hash',async t=>{
  const f=fixture(t);
  let fixed;
  for(const route of [admin,dashboard]){
    const r=await f.hit(route,f.owner),html=await r.text();
    const scripts=[...html.matchAll(/<script>([^]*?)<\/script>/g)];
    a.equal(scripts.length,1);
    const code=scripts[0][1],policy=r.headers.get('content-security-policy');
    fixed??=code;a.equal(fixed,code);a.match(code,/location.reload/);
    a.doesNotMatch(code,/fetch\(|XMLHttpRequest|https?:|999999990|innerHTML|document.cookie/);
    const digest=require('node:crypto').createHash('sha256').update(code).digest('base64');
    a.ok(policy.includes("script-src 'sha256-"+digest+"'"));a.doesNotMatch(policy,/unsafe-inline|unsafe-eval/);
    a.equal((html.match(/<script/gi)||[]).length,1);
  }
  for(const r of [await f.hit(dashboard),await f.hit(admin,f.owner,issue),await f.hit(admin,f.owner,{action:'snapshot'})]){
    a.doesNotMatch(await r.text(),/<script/);
  }
});

test('T7 private banner is confined to the authenticated admin page, never an export or partner response',async t=>{
  const f=fixture(t),store=configured();
  const opts={env:process.env,clock:()=>ms,production:true,connect:()=>store,
    transport:async()=>Response.json({campaign_id:999999990,totals:{visits_count:1,registrations_count:0,deposits_sum:0,wager:0}})};
  const send=async(route,cookie,body,origin=base)=>site.handle(new Request(base+route,{
    method:body?'POST':'GET',headers:{cookie,origin},body
  }),opts);
  const url='https://playrainbet.com/dummy_test_only';
  const raster=(w,h)=>{
    const b=Buffer.alloc(38);
    b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WEBPVP8 ',8);
    b.write('9d012a',23,'hex');b.writeUInt16LE(w,26);b.writeUInt16LE(h,28);
    return new Blob([b],{type:'image/webp'});
  };
  function upload(version='0',href=url){
    const form=new FormData();
    form.set('action','banner');form.set('version',version);form.set('destination',href);
    form.set('desktop',raster(1456,180),'wide.webp');form.set('mobile',raster(640,200),'small.webp');
    return form;
  }
  a.equal((await send(admin,'',upload())).status,403);
  a.equal((await send(admin,signed('t1'),upload())).status,403);
  a.equal((await send(admin,f.owner,upload(),'https://other.invalid')).status,403);
  a.equal((await send(dashboard,f.owner,upload())).status,400);
  for(const bad of ['javascript:alert(1)',url+'?ref=extra',url+'#bad',url+'/more','https://playrainbet.com.evil.test/x123']){
    a.equal((await send(admin,f.owner,upload('0',bad))).status,409);
  }
  for(const bad of [new Blob(['<svg onload="alert(1)"/>']),raster(728,90),new Blob([Buffer.alloc(540000)])]){
    const data=upload();data.set('mobile',bad,'small.webp');
    a.equal((await send(admin,f.owner,data)).status,409);
  }
  const path='artwork/999999990';
  a.equal(await store.get(path),null);
  const before=await (await send(admin,f.owner)).text();
  a.match(before,/href="#banner"/);a.match(before,/Save private preview/);
  const ledger=await store.get('reports/smt-999999990-check');
  const saved=await send(admin,f.owner,upload());
  a.equal(saved.status,303);a.equal(saved.headers.get('location'),admin+'#banner');
  a.equal((await send(admin,f.owner,upload())).status,409);
  a.equal((await store.get(path)).version,1);
  a.equal(await store.get('settings/999999990'),null);
  a.deepEqual(await store.get('reports/smt-999999990-check'),ledger);
  const owner=await send(admin,f.owner),html=await owner.text();
  a.match(owner.headers.get('cache-control'),/private, no-store/);
  a.match(owner.headers.get('content-security-policy'),/img-src data:/);
  a.equal(html.split(url).length-1,2);
  a.equal(html.split('href="'+url+'" target="_blank" rel="sponsored nofollow noopener"').length-1,2);
  a.equal(html.split('src="data:image/webp;base64,').length-1,2);
  a.doesNotMatch(html,/999999990|<link rel="(?:prefetch|prerender)"/);
  const issued=await (await send(admin,f.owner,new URLSearchParams(issue))).text();
  const pass=issued.match(/<code id="viewer-password">([^<]+)<\/code>/)[1];
  const viewer=(await send(dashboard,'',new URLSearchParams(login(pass)))).headers.get('set-cookie').split(';')[0];
  a.equal((await send(admin,viewer,upload('1'))).status,403);
  for(const r of [await send(admin,''),await send(dashboard,''),await send(dashboard,viewer),
      await send(dashboard,f.owner),await send(admin,f.owner,new URLSearchParams({action:'snapshot'}))]){
    a.doesNotMatch(await r.text(),/playrainbet\.com|data:image\/webp|jump-banner|artwork-form/);
  }
  a.equal((await send(admin,f.owner,upload('1'))).status,303);
  a.equal((await store.get(path)).version,2);
});

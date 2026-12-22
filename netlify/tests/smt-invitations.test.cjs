'use strict';
process.env.STATS_SESSION_SECRET='invitation-tests-only-no-live-credentials';
const test=require('node:test');
const a=require('node:assert/strict');
const auth=require('../lib/stats-auth.js');
const {handle}=require('../lib/smt/site.cjs');
const {memoryStore}=require('../lib/smt/storage.cjs');
const base='https://thorshall.gg',admin=require('../lib/smt/config.cjs').ADMIN,view='/t7smt-dashboard',setup=view+'/setup';
const ownerKey='invitation-test-owner-only',pass='invitation test viewer passphrase';
const check=token=>({action:'check',token});
const activate=(token,password=pass)=>({action:'activate',token,password,confirm:password});

async function fixture(t){
  const vars={STATS_ADMIN_PASSWORD:ownerKey,STATS_SESSION_SECRET:'invitation-tests-only-no-live-credentials',RAINBET_STATISTIC_TOKEN:''};
  const old=Object.keys(vars).map(k=>[k,process.env[k]]);
  Object.assign(process.env,vars);
  const network=t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected network request')});
  t.after(()=>{
    for(const [k,v] of old)if(v===undefined)delete process.env[k];else process.env[k]=v;
    a.equal(network.mock.callCount(),0);
  });
  const db=memoryStore(),owner=auth.COOKIE_NAME+'='+auth.createSession('admin');
  await db.update('binding/soccermatchtoday',()=>({id:'999999990'}));
  let now=Date.parse('2026-12-20T14:30:00Z');
  const settings=()=>db.get('settings/999999990');
  const hit=(path,fields,cookie='',origin=base)=>handle(new Request(base+path,{
    method:fields?'POST':'GET',body:fields?new URLSearchParams(fields):undefined,headers:{cookie,origin}
  }),{production:true,env:process.env,connect:()=>db,clock:()=>now});
  const manage=async(action,extra={})=>hit(admin,{action,version:(await settings())?.version??0,...extra},owner);
  async function invite(){
    const response=await manage('invite');
    a.equal(response.status,200);a.match(response.headers.get('cache-control'),/no-store/);
    const url=(await response.text()).match(/<code id="setup-link">([^<]+)<\/code>/)?.[1];
    a.ok(url);const token=new URL(url).hash.slice(1);
    a.equal(url,base+setup+'#'+token);a.match(token,/^[\w-]{43}$/);
    a.ok(!JSON.stringify(await settings()).includes(token));
    a.ok(!(await (await hit(admin,null,owner)).text()).includes(token));
    return token;
  }
  const login=password=>hit(view,{action:'login',password});
  return {hit,settings,owner,manage,invite,login,advance:ms=>{now+=ms}};
}

test('only the owner can issue a link, and opening or validating it never grants access',async t=>{
  const {hit,owner,invite,settings}=await fixture(t);
  const request={action:'invite',version:0};
  a.equal((await hit(admin,request)).status,403);
  a.equal((await hit(admin,request,owner,'https://other.invalid')).status,403);
  const token=await invite(),before=await settings();
  a.equal((await hit(admin,request,owner)).status,409);
  const page=await hit(setup);
  a.equal(page.status,200);a.match(page.headers.get('cache-control'),/no-store/);
  a.doesNotMatch(await page.text(),/999999990|Tracked visits|viewer-password/);
  a.equal((await hit(setup,activate(token),'','https://other.invalid')).status,403);
  a.equal((await hit(setup,[...Object.entries(activate(token)),['token',token]])).status,400);
  a.equal((await hit(setup,check('x'.repeat(43)))).status,410);
  for(let n=0;n<2;n++){
    const r=await hit(setup,check(token));
    a.equal(r.status,200);a.equal(r.headers.get('set-cookie'),null);
    a.match(await r.text(),/autocomplete="new-password"/);
  }
  for(const f of [activate(token,'a'.repeat(14)),activate(token,'b'.repeat(129)),{...activate(token),confirm:'mismatch'}]){
    const r=await hit(setup,f);a.equal(r.status,400);a.ok(!(await r.text()).includes(f.password));
  }
  a.deepEqual(await settings(),before);
});

test('links expire after 24 hours and are invalidated by replacement, cancellation, password generation or revocation',async t=>{
  const {invite,hit,advance,manage}=await fixture(t);
  const first=await invite();
  advance(86400000-1);a.equal((await hit(setup,check(first))).status,200);
  advance(1);a.equal((await hit(setup,activate(first))).status,410);
  for(const action of ['invite','cancel-invite','issue','revoke']){
    const token=await invite();
    a.ok([200,303].includes((await manage(action)).status));
    a.equal((await hit(setup,activate(token))).status,410);
  }
});

test('setup preserves trial settings, replaces only viewer access and does not auto-login',async t=>{
  const {hit,invite,settings,manage,login}=await fixture(t);
  const old=(await (await manage('issue')).text()).match(/id="viewer-password">([^<]+)/)[1];
  const viewer=async password=>{
    const r=await login(password);a.equal(r.status,303);
    const cookie=r.headers.get('set-cookie').split(';')[0];
    a.ok(cookie.startsWith(auth.SMT_COOKIE+'='));
    a.match(await (await hit(view,null,cookie)).text(),/999999990/);
    a.equal((await hit(admin,{action:'invite',version:(await settings()).version},cookie)).status,403);
    return cookie;
  };
  const previous=await viewer(old),token=await invite();
  a.equal((await manage('settings',{start:'2026-12-24',renew:'yes'})).status,303);
  a.match(await (await hit(view,null,previous)).text(),/999999990/);
  a.equal((await login(old)).status,303);
  const r=await hit(setup,activate(token)),html=await r.text();
  a.equal(r.status,200);a.equal(r.headers.get('set-cookie'),null);
  a.match(html,/href="\/t7smt-dashboard"/);
  const row=await settings();
  for(const secret of [token,pass])a.ok(!(html+JSON.stringify(row)).includes(secret));
  a.equal(row.start,'2026-12-24');a.equal(row.renew,true);
  a.equal((await login(old)).status,401);
  a.match(await (await hit(view,null,previous)).text(),/name="password"/);
  const fresh=await viewer(pass);
  a.equal((await hit(setup,activate(token))).status,410);
  a.equal((await manage('revoke')).status,303);
  a.match(await (await hit(view,null,fresh)).text(),/name="password"/);
  a.equal((await login(pass)).status,401);
  a.equal(auth.sessionAccess({headers:{cookie:(await login(ownerKey)).headers.get('set-cookie')}}),'admin');
});

test('only one simultaneous redemption succeeds',async t=>{
  const {invite,hit,login}=await fixture(t),token=await invite();
  const passwords=[pass,'another test viewer passphrase'];
  const results=await Promise.all(passwords.map(password=>hit(setup,activate(token,password))));
  a.deepEqual(results.map(r=>r.status).sort(),[200,410]);
  for(const [i,r] of results.entries())a.equal((await login(passwords[i])).status,r.status===200?303:401);
});

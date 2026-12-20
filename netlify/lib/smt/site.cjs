'use strict';
const {createHash,createHmac,randomBytes}=require('node:crypto');
const {createEngine}=require('./engine.cjs');
const auth=require('../stats-auth.js');
const clicks=require('./clicks.cjs');
const {ORIGIN,PATH,ADMIN,campaign,GO,settings}=require('./config.cjs');
const L=require('./ledger.cjs');
const {render,esc,brand,prelaunch,snapshotPage}=require('./report.cjs');
const css=require('./style.cjs');
const styleHash=createHash('sha256').update(css).digest('base64');
const baseHeaders={
  'Cache-Control':'private, no-store, max-age=0','CDN-Cache-Control':'no-store',
  'Netlify-CDN-Cache-Control':'no-store','Vary':'Cookie',
  'Referrer-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow, noarchive',
  'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':`default-src 'none'; style-src 'sha256-${styleHash}'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`
};
function stop(status=404){
  return new Response(status===404?'Not found.':'Request unavailable.',{status,headers:baseHeaders});
}
function back(cookie,path=PATH){
  const headers={...baseHeaders,Location:path};
  if(cookie)headers['Set-Cookie']=cookie;
  return new Response(null,{status:303,headers});
}
function page(body,status=200){
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>SoccerMatchToday · Thor’s Hall</title><style>${css}</style></head><body>${body}</body></html>`,
    {status,headers:{...baseHeaders,'Content-Type':'text/html; charset=utf-8'}});
}
const hidden=(key,value)=>`<input type="hidden" name="${esc(key)}" value="${esc(value)}">`;
const form=action=>`<form method="post" action="${['login','logout'].includes(action)?PATH:ADMIN}">${hidden('action',action)}`;
function login(failed=false){
  return page(`<main class="login panel"><div class="logo">${brand}</div>
    <h1>SoccerMatchToday</h1><p>Sign in to view your campaign report.</p>
    ${failed?'<p role="alert" class="alert">Unable to sign in. Check your access details.</p>':''}
    ${form('login')}<label for="key">Dashboard password</label>
    <input type="password" id="key" name="password" autocomplete="current-password" required>
    <button class="primary">Sign in</button></form>
    <small>Private report · Session expires after four hours</small></main>`,failed?401:200);
}
function exportButton(){
  return `${form('snapshot')}<button>Download partner snapshot</button></form>`;
}
function accounts(db,now){
  const {rows}=L.view(db,true);
  const items=rows.map(r=>{
    const last=r.history.at(-1);
    const closed=now>=Date.parse(r.monthEnd)&&last.to===r.end&&db.attempts[r.month]?.ok;
    const shared=hidden('revision',db.revision)+hidden('key',r.key);
    const inputs=label=>`<label>${label} (USD)<input name="amount" inputmode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" required></label>
      <label>Unique reference<input name="ref" minlength="2" maxlength="64" required autocomplete="off"></label>`;
    const warning=last.metrics.depositors===null?'<p><b>Depositing players unavailable.</b> Confirm this field with the campaign report before sharing.</p>':'';
    return `<section><h2>${esc(r.key)} · ${r.share}% partner share</h2><p>${esc(r.from.slice(0,10))} until ${esc(r.end.slice(0,10))} (exclusive) · Last checked ${esc(r.checked)}</p>
      ${warning}
      ${r.confirmed?`<p>Statement ${esc(r.confirmed.ref)} · USD ${esc(r.confirmed.amount)} allocated · USD ${esc(r.confirmed.partner)} to partner · USD ${esc(r.remaining)} outstanding</p>`:''}
      ${r.payments.map(p=>`<p>Recorded payment · ${esc(p.ref)} · USD ${esc(p.amount)}</p>`).join('')}
      ${closed?`${form('settle')}${shared}${r.confirmed?hidden('replaces',r.confirmed.ref):''}${inputs('Final affiliate commission for this period')}
        <label class="check"><input type="checkbox" name="verified" value="yes" required>I checked this allocation against the final statement.</label>
        <button>${r.confirmed?'Correct statement':'Confirm statement'}</button></form>`:'<p>Confirmation requires a successful complete report and a closed UTC billing month.</p>'}
      ${closed&&r.confirmed&&L.cents(r.remaining)>0n?`${form('pay')}${shared}${inputs('Amount already sent')}
        <label class="check"><input type="checkbox" name="verified" value="yes" required>I verified the completed transfer.</label>
        <button>Record payment</button></form>`:''}
      </section>`;
  });
  return `<details class="panel admin"><summary>Monthly statements &amp; payments</summary>
    <p>Use the final affiliate commission allocated to each period. Split months need separate allocations. Recording a payment never sends funds.</p>
    ${items.join('')||'<p>No trial reports yet.</p>'}</details>`;
}
async function parse(request){
  if(!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||'')||
     Number(request.headers.get('content-length')||0)>4096||!request.body)throw Error();
  const reader=request.body.getReader(),parts=[];
  let length=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.byteLength;
    if(length>4096){await reader.cancel();throw Error()}
    parts.push(value);
  }
  const params=new URLSearchParams(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)));
  const fields=Object.create(null);
  for(const [k,v] of params){
    if(Object.hasOwn(fields,k))throw Error();
    fields[k]=v;
  }
  return fields;
}

// Partner passwords are generated here, shown once and stored only as a keyed
// digest. Both rotation and revocation invalidate all existing viewer cookies.
const KEY='settings/'+campaign.id, COOKIE='__Host-smt_session', TTL=4*60*60;
const cookie=(value,age=TTL)=>`${COOKIE}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Strict`;
function sign(env,purpose,value){
  const key=env.STATS_SESSION_SECRET||env.DASHBOARD_SESSION_SECRET;
  L.check(key?.length>=32,'Session unavailable.');
  return createHmac('sha256',key).update('smt/'+campaign.id+'/'+purpose+'/'+value).digest('base64url');
}
function hasAccess(env,digest,token,now){
  if(!digest||!token||!/^\d{13}\.[\w-]{43}$/.test(token))return false;
  const [exp,sig]=token.split('.');
  return Number(exp)>now&&Number(exp)<=now+TTL*1000&&auth.safeEqual(sign(env,'view',digest+'/'+exp),sig);
}
const initial=()=>({version:0,digest:null,start:'',renew:false,enabled:false,countries:''});
function saved(row){
  if(row===null)return initial();
  L.check(Number.isSafeInteger(row?.version)&&row.version>=1&&
    (row.digest===null||/^[\w-]{43}$/.test(row.digest))&&
    (row.start===''||/^20\d\d-\d\d-\d\d$/.test(row.start))&&
    typeof row.renew==='boolean'&&typeof row.enabled==='boolean'&&
    typeof row.countries==='string'&&(!row.countries||clicks.validList(row.countries)),'Unavailable settings.');
  return row;
}
const get=async store=>saved(await store.get(KEY));
function reportEnv(env,cfg){
  return {RAINBET_STATISTIC_TOKEN:env.RAINBET_STATISTIC_TOKEN?.trim(),
    SMT_REPORTING_ENABLED:'yes',SMT_CHECK_ONLY:cfg.start?'no':'yes',
    SMT_START_DATE:cfg.start,SMT_CONTINUE:cfg.renew?'yes':'no'};
}
function change(row,f,env,now,password){
  const cfg=saved(row), today=L.iso(now).slice(0,10);
  L.check(f.version===String(cfg.version),'Stale form.');
  if(f.action==='issue'){
    cfg.digest=sign(env,'password',password);
  }else if(f.action==='revoke'){
    cfg.digest=null;
    cfg.enabled=false;
  }else if(f.action==='settings'){
    const start=f.start||'';
    if(start!==cfg.start){
      L.check(!cfg.start||cfg.start>today,'Trial already started.');
      L.check(!start||(/^20\d\d-\d\d-\d\d$/.test(start)&&start>=today&&
        Number.isFinite(Date.parse(start))&&L.iso(start).slice(0,10)===start),'Invalid start date.');
      L.check(!cfg.enabled,'Disable redirect first.');
    }
    const renew=f.renew==='yes',enabled=f.enabled==='yes';
    const countries=[...new Set((f.countries||'').toUpperCase().split(/[,\s]+/).filter(Boolean))].join(',');
    L.check(!countries||clicks.validList(countries),'Invalid country.');
    L.check(!renew||start,'A renewal requires a start date.');
    L.check(!cfg.renew||renew||now<Date.parse(cfg.start)+30*86400000,'Renewal already started.');
    if(enabled)L.check(start&&cfg.digest&&countries&&f.approved==='yes'&&env.RAINBET_STATISTIC_TOKEN?.trim(),'Setup incomplete.');
    Object.assign(cfg,{start,renew,enabled,countries});
  }else throw Error();
  cfg.version++;
  return cfg;
}
function panel(cfg,view,db,now){
  const today=L.iso(now).slice(0,10), locked=cfg.start&&cfg.start<=today;
  const version=hidden('version',cfg.version);
  const latest=view.rows[0], last=latest?.snapshots.at(-1);
  const field=k=>!last?'Unchecked':last[k]==null?'Unavailable':'Returned';
  const failed=Object.entries(db?.attempts||{}).filter(([m,a])=>!a.ok&&(cfg.start||m===today.slice(0,7))).map(([m])=>esc(m));
  const unavailable=!db?'<p class="alert">Reporting token unavailable. Check the server configuration.</p>':
    failed.length?`<p class="alert">Could not verify a complete report for ${failed.join(', ')}. Refresh the month or check the campaign in Rainbet.</p>`:'';
  const label=cfg.start?locked?'Trial started':'Trial scheduled':'Pre-launch';
  return `<nav class="owner-nav"><a href="/admin">← Back to admin</a><a href="${PATH}">Partner view</a><a href="/.netlify/functions/stats-session?logout=1">Sign out</a></nav>
    <section class="panel admin overview"><h2>SoccerMatchToday · Campaign 184345</h2>
    <p>${label}${cfg.start?' · '+esc(cfg.start)+' UTC':''} · Viewer access ${cfg.digest?'enabled':'off'} · Banner redirect ${cfg.enabled?'enabled':'off'}</p>
    ${unavailable}
    <div class="field-check"><span>Casino NGR <b>${field('ngr')}</b></span><span>Sportsbook NGR <b>${field('sbNgr')}</b></span><span>Depositing players <b>${!latest?'Unchecked':latest.depositors==null?'Unavailable':'Returned'}</b></span></div>
    <p>${last?'Latest saved API report through '+esc(latest.to.slice(0,16).replace('T',' '))+' UTC. A returned field can be zero.':'No verified API totals yet.'}
      ${!cfg.start?'This month’s check is excluded from settlement.':'Trial and renewal reports refresh automatically.'}</p>
    <div class="actions">${db?form('sync')+`<label>Report month (UTC)<input type="month" name="month" max="${today.slice(0,7)}" value="${today.slice(0,7)}" ${!cfg.start?'readonly':''} required></label><button class="primary">Refresh month</button></form>`:''}
    ${last?exportButton():''}</div></section>
    <details class="panel admin"><summary>Partner access · ${cfg.digest?'Active':'Off'}</summary>
    <p>Check the campaign totals before sharing <a href="${PATH}">${ORIGIN+PATH}</a>. A viewer can read this campaign only. New passwords end existing viewer sessions.</p>
    <div class="actions">${form('issue')}${version}<button>${cfg.digest?'Rotate viewer password':'Create viewer password'}</button></form>
    ${cfg.digest?form('revoke')+version+'<button>Revoke access and stop redirect</button></form>':''}</div></details>
    <details class="panel admin"><summary>Trial dates, renewal &amp; banner</summary>
      <p>The first 30 days use 100% of this campaign’s confirmed affiliate commission. A renewal uses 50%. The start date locks at midnight UTC when the trial begins. Leave it blank to stay in pre-launch.</p>
      ${form('settings')}${version}
      <label>Trial start (UTC)<input name="start" type="date" min="${locked?esc(cfg.start):today}" value="${esc(cfg.start)}" ${locked?'readonly':''}></label>
      <label class="check"><input type="checkbox" name="renew" value="yes" ${cfg.renew?'checked':''}>Continue after 30 days at 50%</label>
      <label>Approved country codes<input name="countries" value="${esc(cfg.countries)}" placeholder="Two letters per country" maxlength="800"></label>
      <label class="check"><input type="checkbox" name="enabled" value="yes" ${cfg.enabled?'checked':''}>Enable the banner redirect during the agreement</label>
      <label class="check"><input type="checkbox" name="approved" value="yes">I verified the campaign, advertising permissions and eligibility for every listed country.</label>
      <button>Save settings</button></form>
      <p>Banner URL <code>${ORIGIN+GO}</code>. Clicks are counted only through this URL. Enabling requires a date, viewer password, approved countries and confirmation. Uncheck the redirect to pause it at any time.</p>
    </details>
    ${cfg.start&&db?accounts(db,now):''}`;
}
function notice(text,status=409){
  return page(`<main class="login panel"><div class="logo">${brand}</div><p role="alert">${esc(text)}</p><a class="back" href="${ADMIN}">Return to campaign</a></main>`,status);
}
function issued(password){
  return page(`<main class="login panel"><div class="logo">${brand}</div><h1>Viewer password</h1>
    <p>Copy this password now. It’s shown once. Share it privately with SoccerMatchToday.</p>
    <code id="viewer-password">${esc(password)}</code><a class="back" href="${ADMIN}">Back to campaign</a></main>`);
}
async function handle(request,options){
  const {production,env,connect,clock=Date.now,transport}=options;
  try{
    const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
    if(!production||url.origin!==ORIGIN||![ADMIN,PATH].includes(path)||url.search)return stop();
    const admin=path===ADMIN, post=request.method==='POST';
    if(!post&&request.method!=='GET'&&request.method!=='HEAD')return stop(405);
    if(post&&request.headers.get('origin')!==ORIGIN)return stop(403);
    const cookies=request.headers.get('cookie')||'';
    const owner=auth.isAuthorized({headers:{cookie:cookies}},'admin');
    if(admin&&!owner)return post?stop(403):back(null,'/.netlify/functions/stats-session?return='+encodeURIComponent(ADMIN));
    let f;
    if(post){
      try{f=await parse(request)}catch{return stop(400)}
      if(!admin&&f.action==='logout')return back(cookie('',0));
      if(!admin&&f.action!=='login')return stop(403);
    }
    const token=cookies.split(/;\s*/).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
    if(!admin&&!owner&&!post&&!token)return login();
    const store=connect(), now=clock(), cfg=await get(store);
    if(!admin&&post){
      if(!cfg.digest||!f.password||!auth.safeEqual(cfg.digest,sign(env,'password',f.password)))return login(true);
      const exp=now+TTL*1000;
      return back(cookie(exp+'.'+sign(env,'view',cfg.digest+'/'+exp)));
    }
    if(!admin&&!owner&&!hasAccess(env,cfg.digest,token,now))return login();
    if(admin&&post&&['settings','issue','revoke'].includes(f.action)){
      const password=f.action==='issue'?randomBytes(24).toString('base64url'):null;
      try{await store.update(KEY,row=>change(row,f,env,now,password))}
      catch{return notice('Changes were not confirmed. Reload the campaign and check dates, country codes and access settings.')}
      return password?issued(password):back(null,ADMIN);
    }
    const e=reportEnv(env,cfg);
    const app=e.RAINBET_STATISTIC_TOKEN?createEngine({env:e,store,clock,transport}):null;
    if(post&&f.action!=='snapshot'){
      if(!app)return notice('Reporting is unavailable. Check the server configuration.');
      try{
        if(f.action==='sync')await app.sync(f.month);
        else if(['settle','pay'].includes(f.action))await app.account(f.action,{...f,verified:f.verified==='yes'});
        else return stop(400);
        return back(null,ADMIN);
      }catch{return notice(f.action==='sync'?'Could not update this period. Check the selected month and campaign dates. Saved figures are retained.':
        'Check the saved statement, amount and unique reference before retrying. The page may have changed.')}
    }
    let db=app?await app.read():null;
    const month=L.iso(now).slice(0,7);
    // Only the signed-in owner or the scheduler can initiate a provider read.
    if(admin&&request.method==='GET'&&app&&now-(db.attempts[month]?.time||0)>15*60000&&
       L.plan(db.config,month).some(p=>Date.parse(p.from)<now)){
      try{await app.sync(month)}catch{/* show last verified totals and warning */}
      db=await app.read();
    }
    const view=db?await app.dashboard(db):prelaunch(now);
    if(post&&f.action==='snapshot'){
      if(!view.rows.length)return notice('No verified figures to download yet.');
      return new Response(snapshotPage(view),{headers:{...baseHeaders,'Content-Type':'text/html; charset=utf-8',
        'Content-Disposition':`attachment; filename="SoccerMatchToday-184345-${L.iso(now).slice(0,10)}.html"`}});
    }
    let body=render(view);
    if(admin)body=body.replace('View only</span>','Owner</span>').replace('Partner dashboard','Campaign admin')
      .replace('<main class="wrap">','<main class="wrap">'+panel(cfg,view,db,now));
    else{
      const control=owner?`<a href="${ADMIN}">Admin</a>`:form('logout')+'<button>Sign out</button></form>';
      body=body.replace('View only</span>',`View only</span><div class="exit">${control}</div>`);
    }
    return page(body);
  }catch{return stop(503)}
}
async function refresh({production,env,connect,clock=Date.now,transport}){
  if(!production)return;
  const store=connect(), cfg=await get(store);
  if(!cfg.start&&!cfg.digest)return;
  return createEngine({store,clock,transport,env:reportEnv(env,cfg)}).syncDue();
}
async function redirect(request,context,{production,env,connect,clock=Date.now}){
  if(!production||request.url!==ORIGIN+GO)return stop();
  try{
    const store=connect(),cfg=await get(store);
    if(!cfg.enabled||!cfg.digest||!cfg.start)return stop();
    return await clicks.redirect({request,context,store,now:clock(),config:settings(reportEnv(env,cfg)),
      env:{SMT_BANNER_ENABLED:'yes',SMT_APPROVED_COUNTRIES:cfg.countries}});
  }catch{return stop()}
}
module.exports={handle,refresh,redirect};

'use strict';
const {createHash,randomBytes}=require('node:crypto');
const {createEngine,RecordedFailure}=require('./engine.cjs');
const auth=require('../stats-auth.js');
const {ORIGIN,TITLE,PATH,LEGACY_PATHS,ADMIN,binding}=require('./config.cjs');
const L=require('./ledger.cjs');
const {render,esc,brand,prelaunch,snapshotPage}=require('./report.cjs');
const css=require('./style.cjs');
const {renderOwner}=require('./owner.cjs');
const artwork=require('./banner.cjs');
const invitations=require('./invitations.cjs');
const {SETUP,sign}=invitations;
const ownerCss=css+require('./owner-style.cjs');
const hash=sheet=>createHash('sha256').update(sheet).digest('base64');
const styleHash=hash(css);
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
const ownerHeaders={...baseHeaders,
  'Content-Security-Policy':baseHeaders['Content-Security-Policy'].replace(styleHash,hash(ownerCss))+'; img-src data:'
};
// Only authenticated report GETs receive this fixed, CSP-pinned script.
// Read the page after the server's five-minute poll. Never replay a POST,
// interrupt a form, or fetch the provider directly from a browser.
const follow=`(()=>{
  const slot=()=>Math.floor((Date.now()-45000)/300000);
  const loaded=slot();
  let dirty=false;
  document.addEventListener('input',()=>{dirty=true});
  document.addEventListener('change',()=>{dirty=true});
  function check(){
    if(dirty||document.hidden||slot()<=loaded)return;
    if(document.querySelector('.workspace')&&!['','#overview','#checks'].includes(location.hash))return;
    if(document.querySelector('details[open],input:focus,textarea:focus,select:focus'))return;
    location.reload();
  }
  document.addEventListener('visibilitychange',check);
  setInterval(check,15000);
})();`;
function page(body,status=200,admin=false,live=false,script=''){
  if(live)script=follow;
  const headers={...(admin?ownerHeaders:baseHeaders),'Content-Type':'text/html; charset=utf-8'};
  if(script)headers['Content-Security-Policy']+=`; script-src 'sha256-${hash(script)}'`;
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${admin?'T7 · SoccerMatchToday admin':TITLE} · Thor’s Hall</title><style>${admin?ownerCss:css}</style></head><body>${body}${script?'<script>'+script+'</script>':''}</body></html>`,
    {status,headers});
}
const hidden=(key,value)=>`<input type="hidden" name="${esc(key)}" value="${esc(value)}">`;
const form=action=>`<form method="post" action="${['login','logout'].includes(action)?PATH:ADMIN}">${hidden('action',action)}`;
function login(failed=false){
  return page(`<main class="login panel"><div class="logo">${brand}</div>
    <h1>${TITLE}</h1><p>Sign in to view the SoccerMatchToday campaign report.</p>
    ${failed?'<p role="alert" class="alert">Unable to sign in. Check your access details.</p>':''}
    ${form('login')}<label for="key">Dashboard password</label>
    <input type="password" id="key" name="password" autocomplete="current-password" required>
    <button class="primary">Sign in</button></form>
    <small>Report times are in UTC. Viewer sessions last four hours.</small></main>`,failed?401:200);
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

// Every viewer cookie is bound to the current verifier. Issuing a setup
// link leaves it valid, while a password change or revocation invalidates it.
const COOKIE=auth.SMT_COOKIE, TTL=4*60*60;
const cookie=(value,age=TTL)=>`${COOKIE}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Strict`;
function hasAccess(env,digest,token,now){
  if(!digest||!token||!/^\d{13}\.[\w-]{43}$/.test(token))return false;
  const [exp,sig]=token.split('.');
  return Number(exp)>now&&Number(exp)<=now+TTL*1000&&auth.safeEqual(sign(env,'view',digest+'/'+exp),sig);
}
const initial=()=>({version:0,digest:null,salt:null,invite:null,start:'',renew:false});
function saved(row){
  if(row===null)return initial();
  L.check(Number.isSafeInteger(row?.version)&&row.version>=1&&
    (row.start===''||/^20\d\d-\d\d-\d\d$/.test(row.start))&&
    typeof row.renew==='boolean','Unavailable settings.');
  const {version,start,renew}=row;
  return {version,start,renew,...invitations.readAccess(row)};
}
async function state(store,source){
  const campaign=await binding(store);
  const key='settings/'+campaign.id;
  const cfg=saved(await store.get(key));
  const env={SMT_CAMPAIGN_ID:campaign.id,RAINBET_STATISTIC_TOKEN:source.RAINBET_STATISTIC_TOKEN,
    STATS_SESSION_SECRET:source.STATS_SESSION_SECRET||source.DASHBOARD_SESSION_SECRET};
  return {campaign,key,cfg,env};
}
function reportEnv(env,cfg){
  return {SMT_CAMPAIGN_ID:env.SMT_CAMPAIGN_ID,RAINBET_STATISTIC_TOKEN:env.RAINBET_STATISTIC_TOKEN?.trim(),
    SMT_REPORTING_ENABLED:'yes',SMT_CHECK_ONLY:cfg.start?'no':'yes',
    SMT_START_DATE:cfg.start,SMT_CONTINUE:cfg.renew?'yes':'no'};
}
function change(row,f,env,now,secret){
  const cfg=saved(row), today=L.iso(now).slice(0,10);
  L.check(f.version===String(cfg.version),'Stale form.');
  if(f.action==='invite'){
    cfg.invite=invitations.pending(env,secret,now);
  }else if(f.action==='cancel-invite'){
    cfg.invite=null;
  }else if(f.action==='issue'||f.action==='revoke'){
    cfg.digest=f.action==='issue'?sign(env,'password',secret):null;
    cfg.salt=null;
    cfg.invite=null;
  }else if(f.action==='settings'){
    const start=f.start||'';
    if(start!==cfg.start){
      L.check(!cfg.start||cfg.start>today,'Trial already started.');
      L.check(!start||(/^20\d\d-\d\d-\d\d$/.test(start)&&start>=today&&
        Number.isFinite(Date.parse(start))&&L.iso(start).slice(0,10)===start),'Invalid start date.');
    }
    const renew=f.renew==='yes';
    L.check(!renew||start,'A renewal requires a start date.');
    L.check(!cfg.renew||renew||now<Date.parse(cfg.start)+30*86400000,'Renewal already started.');
    Object.assign(cfg,{start,renew});
  }else throw Error();
  cfg.version++;
  return cfg;
}
function notice(text,status=409){
  return page(`<main class="login panel"><div class="logo">${brand}</div><p role="alert">${esc(text)}</p><a class="back" href="${ADMIN}">Return to campaign</a></main>`,status);
}
function issued(password){
  return page(`<main class="login panel"><div class="logo">${brand}</div><h1>Viewer password</h1>
    <p>Copy this password now. It’s shown once. Share it privately with SoccerMatchToday.</p>
    <code id="viewer-password">${esc(password)}</code><a class="back" href="${ADMIN}?return=access#access">Back to campaign</a></main>`);
}
async function handle(request,options){
  const {production,env:source,connect,clock=Date.now,transport}=options;
  try{
    const url=new URL(request.url),route=url.pathname.replace(/\/$/,'');
    const legacy=LEGACY_PATHS.includes(route);
    const path=legacy?PATH:route;
    if(!production||![ADMIN,PATH,SETUP].includes(path))return stop();
    const read=request.method==='GET'||request.method==='HEAD';
    if(read&&url.origin==='https://www.thorshall.gg')return back(null,ORIGIN+path);
    if(url.origin!==ORIGIN)return stop();
    if(read&&legacy)return back(null,PATH);
    // Ignore URL parameters. A redirect to the same path can preserve the
    // original query at the edge. Only form bodies may select admin actions.
    if(url.search&&!read)return stop(400);
    const admin=path===ADMIN, post=request.method==='POST';
    if(!post&&request.method!=='GET'&&request.method!=='HEAD')return stop(405);
    if(post&&request.headers.get('origin')!==ORIGIN)return stop(403);
    if(path===SETUP){
      if(read)return invitations.opening(page);
      let fields;
      try{fields=await parse(request)}catch{return stop(400)}
      if(!['check','activate'].includes(fields.action))return stop(403);
      const store=connect();
      return await invitations.redeem({page,fields,store,clock,saved,...await state(store,source)});
    }
    const cookies=request.headers.get('cookie')||'';
    const owner=auth.isAuthorized({headers:{cookie:cookies}},'admin');
    if(admin&&!owner)return post?stop(403):back(null,'/.netlify/functions/stats-session?return='+encodeURIComponent(ADMIN));
    if(admin&&post&&/^multipart\/form-data;/i.test(request.headers.get('content-type')||'')){
      const store=connect(),campaign=await binding(store);
      try{await artwork.save(request,store,campaign.id)}
      catch{return notice('Banner not saved. Check the campaign link and the two image sizes, then reopen the banner tab.')}
      return back(null,ADMIN+'#banner');
    }
    let f;
    if(post){
      try{f=await parse(request)}catch{return stop(400)}
      if(!admin){
        if(f.action==='logout')return owner?back(null,'/.netlify/functions/stats-session?logout=1'):back(cookie('',0));
        if(f.action!=='login')return stop(403);
        // Owner access does not depend on a partner password having been issued.
        if(auth.authenticate(f.password||'','admin')==='admin')return back(auth.sessionCookie('admin'));
      }
    }
    const token=auth.readCookie(cookies,COOKIE);
    if(!admin&&!owner&&!post&&!token)return login();
    const store=connect(), now=clock(), {campaign,key,cfg,env}=await state(store,source);
    if(!admin&&post){
      if(!cfg.digest||!f.password||!auth.safeEqual(cfg.digest,await invitations.digest(env,f.password,cfg.salt)))return login(true);
      const exp=now+TTL*1000;
      return back(cookie(exp+'.'+sign(env,'view',cfg.digest+'/'+exp)));
    }
    if(!admin&&!owner&&!hasAccess(env,cfg.digest,token,now))return login();
    if(admin&&post&&['settings','issue','revoke','invite','cancel-invite'].includes(f.action)){
      const secret=f.action==='invite'?randomBytes(32).toString('base64url'):
        f.action==='issue'?randomBytes(24).toString('base64url'):null;
      let next;
      try{next=await store.update(key,row=>change(row,f,env,now,secret))}
      catch{return notice('Changes were not confirmed. Reload the campaign and check the dates and access settings.')}
      if(f.action==='invite')return invitations.showLink(page,secret,next.invite.expires);
      return f.action==='issue'?issued(secret):back(null,ADMIN+(f.action==='settings'?'#trial':'#access'));
    }
    const e=reportEnv(env,cfg);
    const app=e.RAINBET_STATISTIC_TOKEN?createEngine({env:e,store,clock,transport}):null;
    if(post&&f.action!=='snapshot'){
      if(!app)return notice('Reporting is unavailable. Check the server configuration.');
      try{
        if(f.action==='sync')await app.sync(f.month);
        else if(['settle','pay'].includes(f.action))await app.account(f.action,{...f,verified:f.verified==='yes'});
        else return stop(400);
        return back(null,ADMIN+(f.action==='sync'?(f.fromChecks==='1'?'#checks':''):'#statements'));
      }catch(error){
        if(error instanceof RecordedFailure)return back(null,ADMIN+'#checks');
        return notice(f.action==='sync'?'Could not update this period. Check the selected month and campaign dates. Saved figures are retained.':
        'Check the saved statement, amount and unique reference before retrying. The page may have changed.')}
    }
    let db=app?await app.read():null;
    const month=L.iso(now).slice(0,7);
    // Only the signed-in owner or the scheduler can initiate a provider read.
    // Retry a legacy empty-result failure once under the corrected parser.
    if(admin&&request.method==='GET'&&app&&(db.attempts[month]?.issue==='empty'||now-(db.attempts[month]?.time||0)>15*60000)&&
       L.plan(db.config,month).some(p=>Date.parse(p.from)<now)){
      try{await app.sync(month)}catch{/* show last verified totals and warning */}
      db=await app.read();
    }
    const view=db?await app.dashboard(db):prelaunch(now,campaign);
    if(post&&f.action==='snapshot'){
      if(!view.rows.length)return notice('No verified figures to download yet.');
      return new Response(snapshotPage(view,campaign),{headers:{...baseHeaders,'Content-Type':'text/html; charset=utf-8',
        'Content-Disposition':`attachment; filename="SoccerMatchToday-${L.iso(now).slice(0,10)}.html"`}});
    }
    const live=!!app&&request.method==='GET';
    if(admin){
      const banner=await artwork.load(store,campaign.id);
      return page(renderOwner({cfg,view,db,now,form,hidden,banner}),200,true,live);
    }
    const signOut=owner?'<a href="/.netlify/functions/stats-session?logout=1">Sign out</a>':form('logout')+'<button>Sign out</button></form>';
    return page(render(view,{showCampaignId:true,signOut}),200,false,live);
  }catch{return stop(503)}
}
async function refresh({production,env,connect,clock=Date.now,transport}){
  if(!production)return;
  const store=connect(), {cfg,env:bound}=await state(store,env);
  // Reporting is independent of partner access. Before launch, reportEnv
  // selects the check-only ledger and cannot start a payable period.
  return createEngine({store,clock,transport,env:reportEnv(bound,cfg)}).syncDue();
}
module.exports={handle,refresh};

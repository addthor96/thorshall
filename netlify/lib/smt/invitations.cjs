'use strict';

const {scrypt,randomBytes,createHmac}=require('node:crypto');
const derive=require('node:util').promisify(scrypt);
const auth=require('../stats-auth.js');
const {ORIGIN,PATH,ADMIN}=require('./config.cjs');
const {brand,esc}=require('./report.cjs');
const {check,iso}=require('./ledger.cjs');

const SETUP=PATH+'/setup', LIFETIME=24*60*60*1000;
const validToken=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s);
function sign(env,purpose,value){
  const key=env.STATS_SESSION_SECRET||env.DASHBOARD_SESSION_SECRET;
  check(key?.length>=32,'Session unavailable.');
  return createHmac('sha256',key).update('smt/'+env.SMT_CAMPAIGN_ID+'/'+purpose+'/'+value).digest('base64url');
}

// Previously generated 192-bit passwords have no salt. Only new user-chosen
// passwords use the slower verifier. Each new salt also rotates the cookie key.
async function digest(env,password,salt){
  if(!salt)return sign(env,'password',password);
  const input=sign(env,'viewer-input',password.normalize('NFC'));
  const bytes=await derive(input,Buffer.from(salt,'base64url'),32,
    {N:32768,r:8,p:3,maxmem:64*1024*1024});
  return bytes.toString('base64url');
}
function readAccess(row){
  const {digest,salt=null,invite=null}=row;
  check(digest===null||validToken(digest),'Unavailable settings.');
  check(salt===null||(digest&&typeof salt==='string'&&/^[A-Za-z0-9_-]{22}$/.test(salt)),'Unavailable settings.');
  check(invite===null||(validToken(invite.hash)&&Number.isSafeInteger(invite.expires)),'Unavailable settings.');
  return {digest,salt,invite};
}
function pending(env,secret,now){
  return {hash:sign(env,'setup-link',secret),expires:now+LIFETIME};
}
function matches(env,cfg,token,now){
  return validToken(token)&&cfg.invite&&cfg.invite.expires>now&&
    auth.safeEqual(sign(env,'setup-link',token),cfg.invite.hash);
}

// These two fixed scripts are pinned by hash only on their respective pages.
// The fragment is removed before submitting. Link previews and GETs never
// redeem the invitation. Only a successful password submission can do that.
const openScript=`(()=>{
  const token=location.hash.slice(1);
  history.replaceState(null,'',location.pathname);
  if(!/^[A-Za-z0-9_-]{43}$/.test(token)){
    document.getElementById('opening').textContent='Open the full setup link from Thor’s Hall or ask for a new one.';
    return;
  }
  const form=document.getElementById('check-invitation');
  form.elements.token.value=token;
  form.submit();
})();`;
const copyScript=`(()=>{
  const button=document.getElementById('copy-link');
  const field=document.getElementById('setup-link');
  button.addEventListener('click',async()=>{
    try{
      await navigator.clipboard.writeText(field.textContent);
      button.textContent='Link copied';
    }catch{
      const range=document.createRange();
      range.selectNodeContents(field);
      const selection=getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      button.textContent='Copy the selected link manually';
    }
  });
})();`;
const panel=(title,body)=>`<main class="login panel"><div class="logo">${brand}</div><h1>${title}</h1>${body}</main>`;
const signIn=`<a class="back setup-return" href="${PATH}">Sign in to the dashboard</a>`;
function showLink(page,secret,expires){
  const expiry=iso(expires).slice(0,16).replace('T',' ');
  return page(panel('Your setup link',`
    <p>Send this link privately to SoccerMatchToday. Anyone with it can set the viewer password. It’s shown here only once.</p>
    <code id="setup-link">${ORIGIN+SETUP}#${secret}</code>
    <button type="button" class="primary" id="copy-link" aria-live="polite">Copy setup link</button>
    <small>Valid for one use until ${expiry} UTC. No invitation has been sent.</small>
    <a class="back setup-return" href="${ADMIN}?return=access#access">Back to partner access</a>`),200,false,false,copyScript);
}
function opening(page){
  return page(panel('Viewer setup',`
    <p id="opening" role="status">Checking your private link…</p>
    <noscript>Enable JavaScript and reopen the link to set your password.</noscript>
    <form method="post" action="${SETUP}" id="check-invitation" hidden>
      <input type="hidden" name="action" value="check"><input type="hidden" name="token">
    </form>${signIn}`),200,false,false,openScript);
}
function unavailable(page){
  return page(panel('Link unavailable',`<p>This link has expired, was replaced or has already been used. Ask Thor’s Hall for a new one if you still need access.</p>${signIn}`),410);
}
function choose(page,token,message=''){
  return page(panel('Set your password',`
    <p>Choose a password for read-only access to the SoccerMatchToday dashboard.</p>
    ${message?`<p role="alert" class="alert">${esc(message)}</p>`:''}
    <form method="post" action="${SETUP}">
      <input type="hidden" name="action" value="activate">
      <input type="hidden" name="token" value="${esc(token)}">
      <label for="password">New password</label>
      <input id="password" type="password" name="password" autocomplete="new-password" required minlength="15" aria-describedby="hint">
      <small id="hint">Use 15 to 128 characters. A few unrelated words work well.</small>
      <label for="confirm">Confirm password</label>
      <input id="confirm" type="password" name="confirm" autocomplete="new-password" required minlength="15">
      <button class="primary">Set password</button>
    </form>`),message?400:200);
}
class InvalidInvitation extends Error {}
async function redeem({page,fields,store,key,env,cfg,clock,saved}){
  const {token,password,confirm,action}=fields;
  if(!matches(env,cfg,token,clock()))return unavailable(page);
  if(action==='check')return choose(page,token);
  const length=Array.from(password||'').length;
  if(length<15||length>128||!password.trim()||auth.authenticate(password,'admin')==='admin'){
    return choose(page,token,'Choose a different password with 15 to 128 characters.');
  }
  if(password!==confirm)return choose(page,token,'The passwords didn’t match. Please enter both again.');
  const salt=randomBytes(16).toString('base64url');
  const verifier=await digest(env,password,salt);
  try{
    // Revalidate inside the conditional write, including on retries. A
    // replacement, cancellation or concurrent redemption must win over a stale page.
    await store.update(key,row=>{
      const current=saved(row);
      if(!matches(env,current,token,clock()))throw new InvalidInvitation();
      return {...current,version:current.version+1,invite:null,digest:verifier,salt};
    });
  }catch(error){
    if(error instanceof InvalidInvitation)return unavailable(page);
    throw error;
  }
  return page(panel('Password saved',`<p>Your setup link has been used. Sign in with your new password to view the SoccerMatchToday dashboard.</p>${signIn}`));
}
module.exports={SETUP,sign,digest,readAccess,pending,opening,showLink,redeem};

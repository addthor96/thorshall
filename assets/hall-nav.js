(() => {
  'use strict';
  const bar = document.getElementById('th-head');
  if (!bar) return;
  const icelandic = bar.lang === 'is';
  const t = (en, is) => icelandic ? is : en;
  const nav = bar.querySelector('#th-links');
  const toggle = bar.querySelector('#th-toggle');
  const menus = [...bar.querySelectorAll('details')];
  const closeMenus = except => menus.forEach(menu => { if (except !== menu) menu.open = false; });
  const mobile = window.matchMedia('(max-width: 1010px)');
  function expand(open) {
    closeMenus();
    bar.classList.toggle('th-expanded',open);
    toggle.setAttribute('aria-expanded',String(open));
  }
  toggle.addEventListener('click', event => {
    const open=!bar.classList.contains('th-expanded');
    expand(open);
    // On mobile the menu is drawn after the toggle, but comes first in the DOM.
    if(open && event.detail===0)nav.querySelector('a')?.focus();
  });
  bar.classList.add('th-js');
  mobile.addEventListener?.('change',()=>expand(false));
  for (const menu of menus) {
    menu.addEventListener('toggle', () => {
      if (!menu.open) return;
      if (!nav.contains(menu)) {
        bar.classList.remove('th-expanded');
        toggle.setAttribute('aria-expanded','false');
      }
      closeMenus(menu);
    });
  }
  document.addEventListener('click', e => {
    if (!bar.contains(e.target) || e.target.closest('a')) expand(false);
    else if (!e.target.closest('details')) closeMenus();
  });
  document.addEventListener('focusin', e => {
    if (!bar.contains(e.target)) expand(false);
    else menus.forEach(m=>{ if(!m.contains(e.target)) m.open=false; });
  });
  document.addEventListener('keydown', event => {
    if(event.key!=='Escape')return;
    const open = menus.find(m=>m.open);
    if(open){open.open=false;open.querySelector('summary').focus();}
    else if(bar.classList.contains('th-expanded')){expand(false);toggle.focus();}
  });
  // Use fixed first-party login destinations, never a user-supplied URL.
  const auth = '/.netlify/functions/hunt-twitch';
  const owner = '/.netlify/functions/hall-owner';
  const workspace = document.body?.dataset.hallPage==='admin';
  const returns=['/','/leaderboard','/info','/contact','/privacy','/affiliate-disclosure','/bonus-hunt'];
  const destination=returns.includes(location.pathname)?location.pathname:'/';
  function signInUrl(){
    const selected=destination==='/bonus-hunt' && /^#hunt=[A-Za-z0-9_-]{1,80}$/.test(location.hash);
    return auth+'?action=login&return='+encodeURIComponent(destination+(selected?location.hash:''));
  }
  const callback=/^\?twitch=(connected|failed|expired|cancelled|unavailable)$/.exec(location.search)?.[1];
  const connected=callback==='connected';
  if(destination!=='/bonus-hunt' && location.pathname===destination && callback){
    history.replaceState(history.state,'',destination+location.hash);
  }
  const channel = bar.querySelector('#th-channel');
  const login = bar.querySelector('#th-login');
  const account = bar.querySelector('#th-account');
  const userId = account.querySelector('#th-user-id');
  const admin = bar.querySelector('#th-admin');
  const notice = bar.querySelector('#th-owner-notice');
  const logout = bar.querySelector('#th-logout');
  let loginConfigured=true, confirming=connected, attempts=0;
  const signIn = t('Sign in with Twitch','Skrá inn með Twitch');
  const info = account.querySelector('small');
  // The redirect marker is only a cue to check. Identity always comes from
  // the signed session, including after another tab signs in or signs out.
  let sync;
  try { sync=new BroadcastChannel('th:account'); } catch {}
  function tellTabs(){try{sync?.postMessage('check');}catch{}}
  function message(text) {
    if(!notice)return;
    notice.dataset.kind='twitch';
    notice.textContent=text;
    notice.hidden=!text;
  }
  function checking(){
    login.querySelector('span').textContent=t('Checking Twitch…','Athuga Twitch…');
    login.setAttribute('aria-busy','true');
  }
  function resetLogin(){
    login.removeAttribute('aria-busy');
    login.querySelector('span').textContent=signIn;
    login.href=signInUrl();
  }
  if(destination==='/bonus-hunt'){
    login.href=signInUrl();
    window.addEventListener('hashchange',()=>{login.href=signInUrl();});
  }
  login.addEventListener('click',e=>{
    if(confirming || !loginConfigured){
      e.preventDefault();
      if(!loginConfigured)message(t('Twitch sign-in is temporarily unavailable.','Twitch innskráning er ekki tiltæk.'));
      return;
    }
    login.href=signInUrl();
    message('');
  });
  if(confirming)checking();
  else if(callback && destination!=='/bonus-hunt'){
    const errors={
      failed:t('Twitch sign-in failed. Please try again.','Innskráning mistókst. Reyndu aftur.'),
      unavailable:t('Twitch sign-in is temporarily unavailable.','Twitch innskráning er ekki tiltæk.'),
      expired:t('Your sign-in link expired. Please try again.','Innskráning rann út. Reyndu aftur.'),
      cancelled:t('Twitch sign-in was cancelled.','Hætt var við innskráningu.')
    };
    message(errors[callback]);
  }
  function clearOwner(){
    if(admin){admin.hidden=true;admin.disabled=false;}
    if(notice && notice.dataset.kind!=='twitch')notice.hidden=true;
  }
  function showId(id){
    if(!userId)return;
    userId.hidden=!id;
    userId.textContent=id?'Twitch ID '+id:'';
  }
  function visitor(enabled,reset=true) {
    if(reset){clearOwner();verified=false;previousPaint=0;}
    member='';
    account.querySelector('summary').removeAttribute('title');
    showId(null);
    account.hidden=true;
    account.open=false;
    account.querySelector('summary span').textContent='';
    info.textContent='';
    login.hidden=false;
    loginConfigured=enabled;
    resetLogin();
  }
  function setLive(state){
    const live=state==='live', offline=state==='offline';
    channel.dataset.status=live?'live':offline?'offline':'unknown';
    const label=live?t('Live','Í beinni'):offline?t('Offline','Ótengdur'):'Twitch';
    channel.querySelector('span').textContent=label;
    channel.title='4ddthor · '+(live||offline?label:t('Twitch status unavailable','Staða ekki tiltæk'));
    channel.setAttribute('aria-label',channel.title);
    document.querySelectorAll('[data-stream-label]').forEach(el=>el.textContent=live?'Watch live':'Watch on Twitch');
  }
  async function json(url, options={}) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),9000);
    try{
      const res=await fetch(url,{redirect:'error',cache:'no-store',credentials:'same-origin',signal:controller.signal,...options});
      if(!res.ok) return null;
      return await res.json();
    }catch{return null;}
    finally{clearTimeout(timer);}
  }
  let authSeq=0,liveSeq=0,sessionTimer,streamTimer;
  const validLogin=name=>typeof name==='string' && /^[a-z0-9_]{1,25}$/.test(name);
  const hintKey='th:header:1';
  let member='', verified=false, leaving=false, previousPaint=0, confirmedId;
  function confirmViewer(id){
    const changed=confirmedId!==undefined && confirmedId!==id;
    confirmedId=id;
    if(changed){
      document.dispatchEvent(new Event('hall:viewer-change'));
      // A logout from the prediction panel can also change the session.
      tellTabs();
    }
  }
  function paintMember(name){
    member=name;
    login.hidden=true;
    account.hidden=false;
    const label=account.querySelector('summary span');
    if(label.textContent!==name)label.textContent=name;
    account.querySelector('summary').title=name;
  }
  // Carry the display across exactly one same-tab navigation. No ID, cookie,
  // private URL or credential. A hint can never open the admin or grant access.
  function keepDisplay(){
    try{
      sessionStorage.removeItem(hintKey);
      if(leaving || logout.disabled || (!verified && !previousPaint))return;
      sessionStorage.setItem(hintKey,JSON.stringify({
        name:member,button:admin?.hidden===false,stream:channel.dataset.status,at:verified?Date.now():previousPaint
      }));
    }catch{} // Storage may be disabled.
  }
  function restoreDisplay(){
    try{
      const raw=sessionStorage.getItem(hintKey);
      sessionStorage.removeItem(hintKey);
      if(!raw || connected || location.search.includes('twitch='))return;
      const h=JSON.parse(raw);
      const age=Date.now()-h.at;
      if(!Number.isFinite(age)||age<0||age>15000)return;
      previousPaint=h.at;
      if(validLogin(h.name))paintMember(h.name);
      if(admin && h.button===true && (h.name==='' || h.name==='4ddthor'))admin.hidden=false;
      if(h.stream==='live'||h.stream==='offline')setLive(h.stream);
    }catch{}
  }
  document.addEventListener('click',e=>{
    const link=e.target.closest('a');
    if(link && link.origin===location.origin && ['/.netlify/functions/stats-session','/.netlify/functions/gsc-dashboard'].includes(link.pathname) && link.search.includes('logout=1'))leaving=true;
  });
  function retry(){
    clearTimeout(sessionTimer);
    if(!document.hidden)sessionTimer=setTimeout(session,12000);
  }
  async function session(){
    if(logout.disabled || admin?.disabled || document.hidden)return;
    clearTimeout(sessionTimer);
    const seq=++authSeq;
    const s=await json(auth+'?action=session');
    if(seq!==authSeq || document.hidden)return;
    // Do not treat a temporary outage as a logout or clear buttons mid-request.
    const user=s?.configured?s.user:null;
    if(confirming && (!s?.ok || !user)){
      if(++attempts<3){
        sessionTimer=setTimeout(session,attempts*650);
        return;
      }
      confirming=false;
      resetLogin();
      message(t('Could not confirm your Twitch session. Allow cookies for Thor’s Hall and try again.','Ekki tókst að staðfesta innskráningu. Reyndu aftur.'));
    }
    if(!s?.ok){retry();return;}
    if(user && !(validLogin(user.login) && typeof user.id==='string' && /^[1-9]\d{0,19}$/.test(user.id))){
      confirming=false;visitor(true);message(t('Please sign in again.','Skráðu þig inn aftur.'));retry();return;
    }
    confirmViewer(user?.id??null);
    const next=user?.login||'';
    if(member!==next){
      if(next!=='4ddthor' || !workspace)clearOwner();
      previousPaint=0;verified=false;
    }
    if(user){
      paintMember(user.login);
      showId(user.id);
      if(confirming){
        confirming=false;
        resetLogin();
        message('');
        tellTabs();
      }
    }else{
      visitor(s.configured===true,false);
    }
    const delay=Number.isFinite(s.revalidateAfter)?s.revalidateAfter:300;
    sessionTimer=setTimeout(session,Math.min(300,Math.max(delay,5))*1000);
    if(!admin)return;
    if(user && user.login!=='4ddthor'){
      clearOwner();verified=true;
      if(workspace)location.replace('/');
      return;
    }
    const access=await json(owner);
    if(seq!==authSeq || document.hidden)return;
    if(!access || typeof access.owner!=='boolean'){retry();return;}
    verified=true;
    const allowed=access.owner===true && !!user || access.admin===true;
    if(!allowed){
      clearOwner();
      if(workspace)location.replace('/');
      return;
    }
    admin.hidden=false;
    admin.title=user?'Admin':'Signed in with the admin password. Twitch is signed out.';
    if(workspace && !location.search)admin.setAttribute('aria-current','page');
  }
  admin?.addEventListener('click',async()=>{
    if(admin.hidden || admin.disabled || logout.disabled || document.hidden)return;
    const seq=++authSeq;
    clearTimeout(sessionTimer);
    admin.disabled=true;
    account.open=false;
    notice.hidden=true;
    admin.setAttribute('aria-busy','true');
    const grant=await json(owner,{method:'POST',headers:{'X-Thorshall-Request':'open-admin'}});
    admin.disabled=false;admin.removeAttribute('aria-busy');
    if(seq!==authSeq||document.hidden)return;
    if(grant?.ok===true && typeof grant.path==='string' && /^\/r\/[0-9a-f]{40}$/.test(grant.path)){
      location.assign(grant.path);
      return;
    }
    verified=false;previousPaint=0;
    notice.dataset.kind='admin';
    notice.textContent=t('Sign in again to open Admin.','Skráðu þig inn aftur.');
    notice.hidden=false;
    sessionTimer=setTimeout(session,5000);
  });
  async function liveStatus(){
    clearTimeout(streamTimer);
    const seq=++liveSeq;
    const state=await json('/.netlify/functions/hall-live',{credentials:'omit',cache:'default'});
    if(seq!==liveSeq)return;
    setLive(state?.status);
    streamTimer=setTimeout(liveStatus,60000+Math.random()*6000);
  }
  logout.addEventListener('click',async()=>{
    if(logout.disabled)return;
    logout.disabled=true;previousPaint=0;verified=false;
    clearOwner();
    clearTimeout(sessionTimer); ++authSeq;
    info.textContent='';
    const done=await json(auth+'?action=logout',{method:'POST',headers:{'X-Thorshall-Request':'twitch-session'}});
    logout.disabled=false;
    if(!done?.ok){
      info.textContent=t('Sign out failed. Try again.','Útskráning mistókst.');
      if(!document.hidden)session();
      return;
    }
    message('');
    confirmViewer(null);
    visitor(true);
    tellTabs();
    // Clear any prediction UI from the previous viewer.
    if(workspace)location.replace('/');
    else if(document.getElementById('hunt-view'))location.reload();
    else login.focus();
  });
  function pause(){
    ++liveSeq; ++authSeq;
    clearTimeout(sessionTimer); clearTimeout(streamTimer);
    expand(false);
  }
  function resume(){
    if(document.hidden || !/^https?:$/.test(location.protocol))return;
    liveStatus(); session();
  }
  // The hunt panel also supports its original independent logout action.
  if(document.getElementById('hunt-view')){
    const panel=document.getElementById('hunt-view');
    let signedIn=false;
    new MutationObserver(()=>{
      const control=panel.querySelector('.prediction-account');
      if(!control)return;
      const next=!control.hidden && !control.closest('[hidden]');
      if(next!==signedIn){signedIn=next;if(!document.hidden)session();}
    }).observe(panel,{childList:true,subtree:true,attributeFilter:['hidden'],attributes:true});
  }
  document.addEventListener('visibilitychange',()=>document.hidden?pause():resume());
  window.addEventListener('pagehide',()=>{keepDisplay();pause();});
  window.addEventListener('pageshow',e=>{if(e.persisted)resume();});
  if(sync)sync.onmessage=event=>{if(event.data==='check' && !document.hidden)session();};
  restoreDisplay();
  resume();
})();

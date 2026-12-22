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
  toggle.addEventListener('click', () => expand(!bar.classList.contains('th-expanded')));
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
  const home = document.body?.dataset.hallPage==='index';
  const signInUrl = auth+'?action=login&return='+encodeURIComponent(home?'/':'/bonus-hunt');
  if(home && location.pathname==='/' && location.search==='?twitch=connected'){
    history.replaceState(history.state,'','/'+location.hash);
  }
  const channel = bar.querySelector('#th-channel');
  const login = bar.querySelector('#th-login');
  const account = bar.querySelector('#th-account');
  const userId = account.querySelector('#th-user-id');
  const admin = account.querySelector('#th-admin');
  const logout = bar.querySelector('#th-logout');
  const noLogin = t('Predictions','Spár');
  const signIn = t('Sign in with Twitch','Skrá inn með Twitch');
  const info = account.querySelector('small');
  function clearOwner(){
    if(admin)admin.hidden=true;
  }
  function showId(id){
    if(!userId)return;
    userId.hidden=!id;
    userId.textContent=id?'Twitch ID '+id:'';
  }
  function visitor(enabled) {
    clearOwner();
    showId(null);
    account.hidden=true;
    account.open=false;
    account.querySelector('summary span').textContent='';
    info.textContent='';
    login.hidden=false;
    login.href=enabled?signInUrl:'/bonus-hunt';
    login.querySelector('span').textContent=enabled?signIn:noLogin;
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
  async function session(){
    if(logout.disabled)return;
    clearTimeout(sessionTimer);
    const seq=++authSeq;
    if(admin?.disabled)info.textContent='';
    clearOwner();
    const s=await json(auth+'?action=session');
    if(seq!==authSeq)return;
    if(s?.ok && s.configured && typeof s.user?.login==='string' && /^[a-z0-9_]{1,25}$/.test(s.user.login)){
      const id=s.user.id;
      const validId=typeof id==='string' && /^[1-9]\d{0,19}$/.test(id);
      showId(validId?id:null);
      login.hidden=true;
      account.hidden=false;
      account.querySelector('summary span').textContent='@'+s.user.login;
      const delay=Number.isFinite(s.revalidateAfter)?s.revalidateAfter:300;
      sessionTimer=setTimeout(session,Math.min(3600,Math.max(delay,5))*1000);
      // This read only controls visibility. The server verifies the current
      // Twitch session again when the owner explicitly opens Admin.
      if(admin && validId){
        const check=await json(owner);
        if(seq===authSeq && check?.owner===true)admin.hidden=false;
      }
    }else visitor(s?.ok===true && s.configured===true && s.user===null);
  }
  admin?.addEventListener('click',async()=>{
    if(admin.hidden || admin.disabled || account.hidden || logout.disabled || document.hidden)return;
    const seq=++authSeq;
    clearTimeout(sessionTimer);
    admin.disabled=true;
    info.textContent=t('Checking Twitch…','Staðfesti Twitch…');
    const grant=await json(owner,{method:'POST',headers:{'X-Thorshall-Request':'open-admin'}});
    admin.disabled=false;
    if(seq!==authSeq)return;
    if(grant?.ok===true){
      info.textContent='';
      location.assign('/admin');
      return;
    }
    info.textContent=t('Could not open Admin. Try again.','Ekki tókst að opna stjórnborðið. Reyndu aftur.');
    session();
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
    logout.disabled=true;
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
    visitor(true);
    // Clear any prediction UI from the previous viewer.
    if(document.getElementById('hunt-view'))location.reload();
    else login.focus();
  });
  function pause(){
    ++liveSeq; ++authSeq;
    clearTimeout(sessionTimer); clearTimeout(streamTimer);
    expand(false); visitor(false); setLive('unknown');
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
  window.addEventListener('pagehide',pause);
  window.addEventListener('pageshow',e=>{if(e.persisted)resume();});
  resume();
})();

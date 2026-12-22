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
  const workspace = document.body?.dataset.hallPage==='admin';
  const returns=['/','/leaderboard','/info','/contact','/privacy','/affiliate-disclosure','/bonus-hunt'];
  const destination=returns.includes(location.pathname)?location.pathname:'/';
  const signInUrl = auth+'?action=login&return='+encodeURIComponent(destination);
  if(destination!=='/bonus-hunt' && location.pathname===destination && location.search==='?twitch=connected'){
    history.replaceState(history.state,'',destination+location.hash);
  }
  const channel = bar.querySelector('#th-channel');
  const login = bar.querySelector('#th-login');
  const account = bar.querySelector('#th-account');
  const userId = account.querySelector('#th-user-id');
  const admin = bar.querySelector('#th-admin');
  const notice = bar.querySelector('#th-owner-notice');
  const logout = bar.querySelector('#th-logout');
  const noLogin = t('Predictions','Spár');
  const signIn = t('Sign in with Twitch','Skrá inn með Twitch');
  const info = account.querySelector('small');
  function clearOwner(){
    if(admin){admin.hidden=true;admin.disabled=false;}
    if(notice)notice.hidden=true;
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
      if(!validId)return;
    }else visitor(s?.ok===true && s.configured===true && s.user===null);
    // Discover the button independently from the location. A fresh, same-origin
    // owner POST is required to open it. The response never enters local storage.
    if(!admin || (!account.hidden && s?.user?.login!=='4ddthor'))return;
    const access=await json(owner);
    if(seq!==authSeq || document.hidden)return;
    admin.hidden=!(access?.owner===true && !account.hidden || access?.admin===true);
    if(workspace && access && admin.hidden)location.replace('/');
    if(!admin.hidden && workspace && !location.search)admin.setAttribute('aria-current','page');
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
    if(workspace)location.replace('/');
    else if(document.getElementById('hunt-view'))location.reload();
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

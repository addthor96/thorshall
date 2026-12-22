(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  // Preserve direct links left by the one-page preview.
  const params = new URLSearchParams(location.search);
  // Remove this opt-in to restore the original still home page.
  if(params.get('motion')!=='off')byId('hall-main')?.setAttribute('data-firelight','');
  const legacy = params.get('section');
  if (legacy==='guides' || ['#wallet-videos','#guides'].includes(location.hash)) {
    location.replace('/info'+(location.hash==='#wallet-videos'?'#wallet-videos':''));
    return;
  }
  if(legacy==='about' || location.hash==='#about') history.replaceState(history.state,'','/');
  // Only validated, completed giveaways. Never turn a network error into $0.
  const output = byId('hall-total');
  const status = byId('total-status');
  const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
  let timer, request;
  function pause() {
    clearTimeout(timer);
    request?.abort();
    request = null;
  }
  async function refresh() {
    pause();
    if (document.hidden) return;
    const controller = request = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),9000);
    let text = '—';
    try {
      const response = await fetch('/.netlify/functions/hall-total',{
        credentials:'omit',redirect:'error',signal:controller.signal
      });
      const data = response.ok && await response.json();
      if (data?.available === true && data.currency === 'USD' &&
          Number.isSafeInteger(data.totalMinor) && data.totalMinor >= 0 && data.totalMinor <= 50000000000000) {
        text = usd.format(data.totalMinor/100);
      }
    } catch { /* Keep the unavailable state. */ }
    finally { clearTimeout(timeout); }
    if (request !== controller) return;
    if (output.textContent !== text) {
      if(text==='—') output.textContent=text;
      else {
        const split=text.indexOf('.');
        const amount=document.createElement('span');
        const cents=document.createElement('span');
        amount.textContent=text.slice(0,split);
        cents.textContent=text.slice(split);
        cents.className='th-cents';
        output.replaceChildren(amount,cents);
      }
      output.classList.toggle('th-long-total',text.length > 9);
      output.classList.toggle('th-largest-total',text.length > 13);
    }
    status.hidden = text !== '—';
    byId('giveaways').toggleAttribute('data-unavailable',text==='—');
    timer = setTimeout(refresh,60000);
  }
  document.addEventListener('visibilitychange',()=>document.hidden ? pause() : refresh());
  window.addEventListener('pagehide',pause);
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
  refresh();
})();

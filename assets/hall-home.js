(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  // Preserve direct links left by the one-page preview.
  const params = new URLSearchParams(location.search);
  // Remove this opt-in to restore the original still home page.
  if(params.get('motion')!=='off')byId('hall-main')?.setAttribute('data-mist','');
  const legacy = params.get('section');
  if (legacy==='guides' || ['#wallet-videos','#guides'].includes(location.hash)) {
    location.replace('/info'+(location.hash==='#wallet-videos'?'#wallet-videos':''));
    return;
  }
  if(legacy==='about' || location.hash==='#about') history.replaceState(history.state,'','/');

  // Native links handle navigation even when tracking is blocked or JS is off.
  function recordJoin(event) {
    if (event.defaultPrevented || event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
    const source = event.currentTarget.dataset.joinSource;
    const fields = {source, campaign:'thorshall', campaign_id:''};
    try {
      if (typeof gtag === 'function') {
        gtag('event', 'rainbet_outbound_click', {...fields, transport_type:'beacon'});
      }
    } catch { /* Analytics is optional. */ }
    const body = new URLSearchParams({
      'form-name':'thorshall-join-click', ...fields, timestamp:new Date().toISOString(),
      referrer:'', destination:'https://rainbet.com?r=thorshall'
    }).toString();
    const type = 'application/x-www-form-urlencoded';
    try {
      if (navigator.sendBeacon?.('/', new Blob([body], {type}))) return;
    } catch { /* Try a keepalive request if beacon is blocked. */ }
    try {
      fetch('/', {method:'POST', headers:{'Content-Type':type}, body, keepalive:true})
        .catch(() => {});
    } catch { /* A blocked request must never interrupt the click. */ }
  }
  for (const link of document.querySelectorAll('a[data-join-source]')) {
    link.addEventListener('click', recordJoin, {passive:true});
    link.addEventListener('auxclick', recordJoin, {passive:true});
  }

  // Only validated, completed giveaways. Never turn a network error into $0.
  const output = byId('hall-total');
  const status = byId('total-status');
  const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
  const motion = params.get('motion');
  const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  let timer, request, finishCount, firstTotal = true;
  function showTotal(totalMinor) {
    const valid = totalMinor !== null;
    const text = valid ? usd.format(totalMinor / 100) : '—';
    status.hidden = valid;
    byId('giveaways').toggleAttribute('data-unavailable', !valid);
    if (output.textContent === text) return;
    output.classList.toggle('th-long-total',text.length > 9);
    output.classList.toggle('th-largest-total',text.length > 13);
    if (!valid) { output.textContent = text; return; }

    const amount = document.createElement('span');
    const cents = document.createElement('span');
    cents.className = 'th-cents';
    function paint(value) {
      const split = value.indexOf('.');
      const whole = value.slice(0,split), fraction = value.slice(split);
      if (amount.textContent !== whole) amount.textContent = whole;
      if (cents.textContent !== fraction) cents.textContent = fraction;
    }
    const animate = firstTotal && totalMinor > 0 && motion !== 'off' && motion !== 'mist'
      && !reduced?.matches && !window.navigator?.connection?.saveData && window.requestAnimationFrame;
    firstTotal = false;
    if (!animate) {
      paint(text);
      output.replaceChildren(amount,cents);
      return;
    }

    // Keep cents steady on larger amounts. All interpolation uses integer minor units.
    const step = totalMinor >= 10000 ? 100 : 1;
    const units = Math.floor(totalMinor / step);
    const magnitude = 10 ** (String(units).length - 1);
    const low = magnitude <= units * .6 ? magnitude : Math.floor(units * .2);
    const start = low + Math.floor(Math.random() * (units * .7 - low));
    const distance = units - start;
    const duration = Math.min(1650, distance * 40);
    let frame, began;
    output.setAttribute('aria-busy','true');
    paint(usd.format((totalMinor - distance * step) / 100));
    output.replaceChildren(amount,cents);
    const finish = () => {
      window.cancelAnimationFrame(frame);
      reduced?.removeEventListener?.('change',finish);
      paint(text);
      output.removeAttribute('aria-busy');
      finishCount = null;
    };
    finishCount = finish;
    reduced?.addEventListener?.('change',finish);
    function tick(now) {
      began ??= now;
      const progress = (now - began) / duration;
      if (progress >= 1 || document.hidden) { finish(); return; }
      const remaining = Math.ceil(distance * (1 - progress) ** 2);
      paint(usd.format((totalMinor - remaining * step) / 100));
      frame = window.requestAnimationFrame(tick);
    }
    frame = window.requestAnimationFrame(tick);
  }
  function pause() {
    finishCount?.();
    clearTimeout(timer);
    request?.abort();
    request = null;
  }
  async function refresh() {
    pause();
    if (document.hidden) return;
    const controller = request = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),9000);
    let totalMinor = null;
    try {
      const response = await fetch('/.netlify/functions/hall-total',{
        credentials:'omit',redirect:'error',signal:controller.signal
      });
      const data = response.ok && await response.json();
      if (data?.available === true && data.currency === 'USD' &&
          Number.isSafeInteger(data.totalMinor) && data.totalMinor >= 0 && data.totalMinor <= 50000000000000) {
        totalMinor = data.totalMinor;
      }
    } catch { /* Keep the unavailable state. */ }
    finally { clearTimeout(timeout); }
    if (request !== controller) return;
    showTotal(totalMinor);
    timer = setTimeout(refresh,60000);
  }
  document.addEventListener('visibilitychange',()=>document.hidden ? pause() : refresh());
  window.addEventListener('pagehide',pause);
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
  refresh();

  // The fjord and the total already work before the optional effects load.
  if (motion === 'off' || motion === 'mist' || navigator.connection?.saveData) return;
  const scene = document.querySelector('.th-landscape');
  if (!scene || !reduced || !window.IntersectionObserver || !window.ResizeObserver) return;
  const enhance = () => {
    if (document.hidden || reduced.matches) return idle();
    import('/assets/hall-fjord.js?v=20261223-folds')
      .then(module => reduced.matches ? idle() : module.start(scene, reduced))
      .catch(() => {}); // The still image and CSS mist remain in place.
  };
  function idle() {
    // Once started, the renderer handles later preference changes itself.
    if (reduced.matches) {
      reduced.addEventListener?.('change', idle, {once:true});
    } else if (document.hidden) {
      document.addEventListener('visibilitychange', idle, {once:true});
    } else if (window.requestIdleCallback) {
      window.requestIdleCallback(enhance, {timeout:1400});
    } else {
      setTimeout(enhance, 120);
    }
  }
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, {once:true});
})();

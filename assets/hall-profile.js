(() => {
  'use strict';
  const account = document.getElementById('th-account');
  const list = account?.querySelector('.th-list');
  if (!list || window.HallProfile) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'My profile';
  button.setAttribute('aria-haspopup', 'dialog');
  list.insertBefore(button, list.querySelector('#th-admin, #th-logout'));
  button.addEventListener('click', () => { account.open = false; open(); });

  async function request(body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch('/.netlify/functions/hall-profile', {
        method: body ? 'POST' : 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { 'X-Thorshall-Request': 'hall-profile', 'Content-Type': 'application/json' },
        signal: controller.signal, body: body ? JSON.stringify(body) : undefined
      });
      const result = await response.json();
      if (!response.ok || !result?.ok) throw new Error(result.error || 'Unable to open your profile.');
      return result;
    } finally { clearTimeout(timer); }
  }

  function open(forPrediction) {
    if (document.getElementById('hall-profile')) return Promise.resolve(false);
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.id = 'hall-profile';
      dialog.setAttribute('aria-labelledby', 'hall-profile-title');
      dialog.innerHTML = '<form method="dialog" autocomplete="off">' +
        '<h2 id="hall-profile-title">Twitch &middot; <bdi>…</bdi> &middot; Rainbet</h2>' +
        '<label>Rainbet username<input name="rainbetName" maxlength="64" required autocapitalize="none" spellcheck="false"></label>' +
        '<label>Rainbet ID<input name="rainbetId" maxlength="128" required autocapitalize="none" spellcheck="false"></label>' +
        '<p>Predictions you submit or edit show your Rainbet username publicly. Your ID stays private.</p>' +
        '<div class="hp-status" role="status"></div>' +
        '<div class="hp-actions"><button type="button">Cancel</button><button type="submit" disabled>Save profile</button></div></form>';
      const form = dialog.querySelector('form'), status = form.querySelector('.hp-status');
      const [username, id] = form.querySelectorAll('input');
      const [cancel, save] = form.querySelectorAll('button');
      if (forPrediction) save.textContent = 'Save and submit prediction';
      const disable = value => { username.disabled = id.disabled = save.disabled = value; };
      disable(true);
      let viewerId, saved = false, sending = false;
      const close = () => dialog.close();
      const viewerChanged = () => {
        saved = false;
        username.value = id.value = '';
        close();
      };
      dialog.addEventListener('close', () => {
        window.removeEventListener('pagehide', close);
        document.removeEventListener('hall:viewer-change', viewerChanged);
        dialog.remove();
        resolve(saved);
      }, { once: true });
      document.addEventListener('hall:viewer-change', viewerChanged, { once: true });
      window.addEventListener('pagehide', close, { once: true });
      dialog.addEventListener('cancel', event => { if (sending) event.preventDefault(); });
      cancel.addEventListener('click', close);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!viewerId || sending || save.disabled) return;
        username.value = username.value.trim();
        id.value = id.value.trim();
        if (!form.reportValidity()) return;
        sending = true;
        cancel.disabled = true;
        disable(true);
        status.textContent = 'Saving…';
        try {
          const result = await request({ viewerId, rainbetName: username.value, rainbetId: id.value });
          if (!dialog.open) return;
          if (result.viewerId !== viewerId || !result.rainbetName || !result.rainbetId) throw new Error('Reopen your profile and try again.');
          saved = true;
          if (forPrediction) return close();
          status.textContent = 'Profile saved.';
          cancel.textContent = 'Done';
          save.hidden = true;
        } catch (error) {
          status.textContent = error.name === 'Error' ? error.message : 'Save could not be confirmed. Try again.';
          disable(false);
        } finally { sending = false; cancel.disabled = false; }
      });
      document.body.append(dialog);
      dialog.showModal();
      request().then(result => {
        if (!dialog.open) return;
        if (!result.viewerId || (forPrediction && result.viewerId !== forPrediction)) throw new Error('Your Twitch account changed. Refresh the page.');
        viewerId = result.viewerId;
        form.querySelector('bdi').textContent = '@' + result.login;
        username.value = result.rainbetName || '';
        id.value = result.rainbetId || '';
        disable(false);
        status.textContent = '';
        (username.value && !id.value ? id : username).focus();
      }).catch(error => {
        status.textContent = error.name === 'Error' ? error.message : 'Could not load your profile. Please try again.';
        cancel.textContent = 'Close';
        save.hidden = true;
      });
    });
  }
  window.HallProfile = Object.freeze({ open });
})();

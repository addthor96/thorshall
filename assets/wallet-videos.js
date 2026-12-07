(() => {
  // Standard links remain available without JS or native dialog support.
  const links = document.querySelectorAll('a[data-wallet-video]');
  if (!links.length || !window.HTMLDialogElement || !HTMLDialogElement.prototype.showModal) return;

  // Seconds in the two English editions, including their opening titles.
  const guides = {
    deposit: [
      [0, 'Open Wallet on Rainbet'], [5.8, 'Deposit from Wallet'],
      [11.1, 'Find your wallet'], [17.2, 'If your wallet is missing'],
      [21.9, 'Use a wallet address'], [27.3, 'Choose SOL'],
      [32.4, 'Match the coin and network'], [39.3, 'Open Exodus on your phone'],
      [48.5, 'Tap Send'], [51.4, 'Open the scanner'],
      [55.5, 'Scan your own QR code'], [60.3, 'Check the coin on both devices'],
      [66.8, 'Enter the amount'], [73, 'Review and confirm']
    ],
    withdraw: [
      [0, 'Open Verification'], [9.7, 'Complete Level 2 if required'],
      [17.2, 'Verify your email'], [23.8, 'Open Wallet on Rainbet'],
      [27.8, 'Open Withdraw'], [32.2, 'Choose SOL'],
      [37.6, 'Check the network'], [43, 'Open Exodus on your phone'],
      [52.1, 'Tap Receive'], [55.9, 'Copy the address'],
      [61.2, 'Return to Rainbet'], [65.7, 'Paste the address'],
      [71.2, 'Check both apps'], [77.9, 'Enter the amount'],
      [82.9, 'Enter your 2FA code'], [88.7, 'Review and withdraw'],
      [96.2, 'Check Exodus']
    ]
  };

  const player = document.createElement('dialog');
  player.className = 'wallet-player';
  player.setAttribute('aria-labelledby', 'wallet-player-title');
  player.innerHTML = `
    <div class="wallet-screen">
      <div class="wallet-player-head">
        <div>
          <h2 id="wallet-player-title"></h2>
          <span class="wallet-subtitle"></span>
        </div>
        <button type="button" class="wallet-close" aria-label="Close video" autofocus>×</button>
      </div>
      <div class="wallet-stage">
        <video playsinline controls preload="none" lang="en"></video>
        <a class="wallet-direct" hidden>Open the MP4 video</a>
      </div>
      <div class="wallet-steps">
        <ol aria-label="Jump to a step"></ol>
        <select aria-label="Jump to a step"></select>
      </div>
    </div>`;
  document.body.append(player);
  const video = player.querySelector('video');
  const list = player.querySelector('ol');
  const selector = player.querySelector('select');
  const direct = player.querySelector('.wallet-direct');
  const title = player.querySelector('h2');
  let steps;
  let selected = -1;
  const stamp = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

  function highlight(index) {
    if (index === selected) return;
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    selected = index;
    selector.selectedIndex = index;
    const row = list.children[index];
    row.firstElementChild.setAttribute('aria-current', 'step');
    if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop - list.clientHeight / 3;
    }
  }

  function jump(index) {
    video.currentTime = steps[index][0];
    highlight(index);
  }

  selector.addEventListener('change', () => jump(selector.selectedIndex));
  video.addEventListener('timeupdate', () => {
    if (!player.open) return;
    let index = 0;
    while (index + 1 < steps.length && video.currentTime >= steps[index + 1][0]) index++;
    highlight(index);
  });
  video.addEventListener('error', () => {
    if (player.open && video.hasAttribute('src')) direct.hidden = false;
  });

  for (const link of links) {
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', event => {
      const guide = guides[link.dataset.walletVideo];
      if (!guide || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      steps = guide;
      selected = -1;
      list.replaceChildren();
      selector.replaceChildren();
      const deposit = link.dataset.walletVideo === 'deposit';
      title.textContent = deposit ? 'How to deposit' : 'How to withdraw';
      player.querySelector('.wallet-subtitle').textContent = deposit ? 'Exodus → Rainbet' : 'Rainbet → Exodus';
      video.setAttribute('aria-label', title.textContent + ' · English video guide');
      direct.href = link.href;
      direct.hidden = true;
      steps.forEach(([time, label], index) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        const timestamp = document.createElement('span');
        timestamp.textContent = stamp(time);
        button.append(timestamp);
        button.addEventListener('click', () => jump(index));
        item.append(button);
        list.append(item);
        selector.add(new Option((index + 1) + '. ' + label, index));
      });
      player.showModal();
      list.scrollTop = 0;
      highlight(0);
      video.src = link.href;
      // If the browser blocks playback, leave the native play button available.
      video.play().catch(() => {});
    });
  }

  player.querySelector('.wallet-close').addEventListener('click', () => player.close());
  player.addEventListener('click', event => {
    if (event.target === player) player.close();
  });
  player.addEventListener('close', () => {
    video.pause();
    video.removeAttribute('src');
    video.load();
  });
})();

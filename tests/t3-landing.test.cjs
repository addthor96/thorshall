'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const landing = fs.readFileSync(path.join(root, 't3.html'), 'utf8');
const join = fs.readFileSync(path.join(root, 'join.html'), 'utf8');
const joinScript = /<script>([\s\S]*?)<\/script>/.exec(join)[1];
const destination = 'https://playrainbet.com/twf35cati';
const buttons = [...landing.matchAll(/<a\b[^>]*data-rainbet-link[^>]*>/g)].map(match => {
  return new URL(/href="([^"]+)"/.exec(match[0])[1].replaceAll('&amp;', '&'), 'https://thorshall.gg');
});

function startJoin(url, behavior = 'ok') {
  const timers = new Map();
  const submissions = [];
  const redirects = [];
  const button = { addEventListener(_name, callback) { this.click = callback; } };
  const sourceLabel = {};
  const context = {
    URLSearchParams,
    location: { search: url.search, replace(value) { redirects.push(value); } },
    document: { referrer: 'https://thorshall.gg/t3', getElementById(id) { return id === 'continueButton' ? button : sourceLabel; } },
    fetch: async (_url, options) => {
      submissions.push(new URLSearchParams(options.body));
      if (behavior === 'offline') throw new Error('test-only offline');
      if (behavior === 'pending') return new Promise(() => {});
      return { ok: true };
    },
    setTimeout(callback, delay) { timers.set(delay, callback); return delay; },
    clearTimeout(id) { timers.delete(id); }
  };
  vm.runInNewContext(joinScript, context);
  return { timers, submissions, redirects, button };
}

test('all T3 Rainbet buttons retain campaign attribution through the universal join page', async () => {
  assert.equal(buttons.length, 3);
  assert.deepEqual(buttons.map(url => url.searchParams.get('src')), ['t3-header', 't3-hero', 't3-bottom']);
  assert.doesNotMatch(landing, /t2|150649|tggbn1yfr|rainbet\.com\?r=thorshall|<form\b/i);
  for (const url of buttons) {
    assert.equal(url.pathname, '/join');
    assert.equal(url.searchParams.get('campaign'), 't3');
    const app = startJoin(url);
    assert.equal(app.button.href, destination);
    await app.timers.get(650)();
    assert.deepEqual(app.redirects, [destination]);
    const submission = app.submissions[0];
    assert.equal(submission.get('form-name'), 'thorshall-join-click');
    assert.equal(submission.get('campaign'), 't3');
    assert.equal(submission.get('campaign_id'), '89590');
    assert.equal(submission.get('source'), url.searchParams.get('src'));
    assert.equal(submission.get('destination'), destination);
  }
});

test('T3 navigation still opens its assigned campaign when tracking fails or stalls', async () => {
  for (const behavior of ['offline', 'pending']) {
    const app = startJoin(buttons[0], behavior);
    const redirected = app.timers.get(650)();
    if (behavior === 'pending') app.timers.get(800)();
    await redirected;
    assert.deepEqual(app.redirects, [destination]);
    await app.button.click({ preventDefault() {} });
    assert.equal(app.submissions.length, 1);
    assert.equal(app.redirects.length, 1);
  }
});

test('a visitor cannot override the T3 campaign destination or operator campaign ID', async () => {
  const url = new URL('/join?campaign=t3&src=vinod&campaign_id=150649&destination=https://example.invalid', 'https://thorshall.gg');
  const app = startJoin(url);
  await app.timers.get(650)();
  assert.equal(app.submissions[0].get('campaign_id'), '89590');
  assert.deepEqual(app.redirects, [destination]);
});

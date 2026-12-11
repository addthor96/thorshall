'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const join = fs.readFileSync(path.join(root, 'join.html'), 'utf8');
const joinScript = /<script>([\s\S]*?)<\/script>/.exec(join)[1];
const rules = fs.readFileSync(path.join(root, '_redirects'), 'utf8').split(/\r?\n/).map(line => line.trim().split(/\s+/));
const headers = fs.readFileSync(path.join(root, '_headers'), 'utf8').split(/\r?\n\s*\r?\n/);

function startJoin(url, behavior = 'ok') {
  const timers = new Map();
  const submissions = [];
  const redirects = [];
  const button = { addEventListener(_name, callback) { this.click = callback; } };
  const sourceLabel = {};
  const context = {
    URLSearchParams,
    location: { search: url.search, replace(value) { redirects.push(value); } },
    document: { referrer: `https://thorshall.gg/${url.searchParams.get('campaign')}`, getElementById(id) { return id === 'continueButton' ? button : sourceLabel; } },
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

for (const [code, campaignId, destination] of [
  ['t3', '89590', 'https://playrainbet.com/twf35cati'],
  ['t4', '178627', 'https://playrainbet.com/tmvh9nqaf'],
  ['t5', '181157', 'https://playrainbet.com/tgwmh9npi'],
  ['t6', '181558', 'https://playrainbet.com/tw9inoehu']
]) {
const landing = fs.readFileSync(path.join(root, `${code}.html`), 'utf8');
const buttons = [...landing.matchAll(/<a\b[^>]*data-rainbet-link[^>]*>/g)].map(match => {
  return new URL(/href="([^"]+)"/.exec(match[0])[1].replaceAll('&amp;', '&'), 'https://thorshall.gg');
});

test(`all ${code.toUpperCase()} Rainbet buttons retain campaign attribution through the universal join page`, async () => {
  assert.equal(buttons.length, 3);
  assert.deepEqual(buttons.map(url => url.searchParams.get('src')), [`${code}-header`, `${code}-hero`, `${code}-bottom`]);
  assert.doesNotMatch(landing, /t2|150649|tggbn1yfr|rainbet\.com\?r=thorshall|<form\b/i);
  for (const url of buttons) {
    assert.equal(url.pathname, '/join');
    assert.equal(url.searchParams.get('campaign'), code);
    const app = startJoin(url);
    assert.equal(app.button.href, destination);
    await app.timers.get(650)();
    assert.deepEqual(app.redirects, [destination]);
    const submission = app.submissions[0];
    assert.equal(submission.get('form-name'), 'thorshall-join-click');
    assert.equal(submission.get('campaign'), code);
    assert.equal(submission.get('campaign_id'), campaignId);
    assert.equal(submission.get('source'), url.searchParams.get('src'));
    assert.equal(submission.get('destination'), destination);
  }
});

test(`${code.toUpperCase()} landing is publicly routable, canonical, and marked noindex`, () => {
  const landingPath = `/${code}`;
  const htmlPath = `${landingPath}.html`;
  assert.ok(rules.some(([from, to, status]) => from === htmlPath && to === landingPath && status === '301!'));
  assert.ok(rules.some(([from, to, status]) => from === landingPath && to === htmlPath && status === '200'));
  assert.match(landing, /<meta name="robots" content="noindex,nofollow">/);
  for (const route of [landingPath, htmlPath]) {
    const block = headers.find(value => value.split(/\r?\n/)[0] === route);
    assert.match(block ?? '', /X-Robots-Tag:\s*noindex, nofollow, noarchive/);
  }
});

test(`${code.toUpperCase()} navigation still opens its assigned campaign when tracking fails or stalls`, async () => {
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

test(`a visitor cannot override the ${code.toUpperCase()} campaign destination or operator campaign ID`, async () => {
  const url = new URL(`/join?campaign=${code}&src=${code}-test&campaign_id=150649&destination=https://example.invalid`, 'https://thorshall.gg');
  const app = startJoin(url);
  await app.timers.get(650)();
  assert.equal(app.submissions[0].get('campaign_id'), campaignId);
  assert.deepEqual(app.redirects, [destination]);
});
}

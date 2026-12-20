'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { settings, ORIGIN, GO } = require('../lib/smt/config.cjs');
const { createEngine } = require('../lib/smt/engine.cjs');
const { memoryStore } = require('../lib/smt/storage.cjs');
const { redirect } = require('../lib/smt/clicks.cjs');
const { render } = require('../lib/smt/report.cjs');

const id = '184345', destination = 'https://playrainbet.com/t0cyzp3l4';
// These dates, totals, credentials and location exist solely in the test.
const mockEnv = () => ({
  SMT_START_DATE: '2027-01-28',
  SMT_REPORTING_ENABLED: 'yes',
  RAINBET_STATISTIC_TOKEN: 'synthetic-report-header-private'
});

function offline(t) {
  t.mock.method(globalThis, 'fetch', () => { throw Error('No network in campaign tests'); });
  t.after(() => assert.equal(globalThis.fetch.mock.callCount(), 0));
}

test('SoccerMatchToday binds the supplied pair, rejects substitutions and requires explicit setup', t => {
  offline(t);
  const env = mockEnv();
  const config = settings(env, false);
  assert.equal(config.id, id);
  assert.equal(config.trackingUrl, destination);
  assert.equal(config.continued, false);
  assert.equal(settings({...env, SMT_CAMPAIGN_ID:id, SMT_TRACKING_URL:destination}, false).scope, config.scope);
  for (const other of [
    {SMT_CAMPAIGN_ID:'184346'}, {SMT_TRACKING_URL:'https://playrainbet.com/another-test'},
    {SMT_REPORTING_ENABLED:'no'}, {RAINBET_STATISTIC_TOKEN:''}, {SMT_START_DATE:''}
  ]) assert.throws(() => settings({...env, ...other}, false));
});

test('a simulated banner feeds the correct monthly report and cannot import another campaign', async t => {
  offline(t);
  const env = {...mockEnv(), SMT_CAMPAIGN_ID:id, SMT_TRACKING_URL:destination};
  const store = memoryStore(), queries = [];
  let now = Date.parse('2027-02-02T12:00:00Z'), replyID = id;
  const transport = async (url, opts) => {
    const query = new URL(url).searchParams;
    queries.push(query);
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'manual');
    assert.ok(opts.headers.Authorization.includes(env.RAINBET_STATISTIC_TOKEN));
    assert.ok(!url.includes(env.RAINBET_STATISTIC_TOKEN));
    return Response.json({
      campaign_id: Number(replyID), from: query.get('from'), to: query.get('to'), currency:'USD',
      totals:{ visits_count:11, registrations_count:4, first_deposits_count:2,
        depositing_players_count:3, wager:240, deposits_sum:119, ggr:-34,
        ngr:replyID === id ? '-41.32' : '9999.00', sb_ngr:'7.63' }
    });
  };
  const engine = createEngine({env, store, transport, clock:() => now});
  const simulate = async (at, agent='Mozilla/5.0 TestBrowser') => {
    // Use the handler in process. Inspect the Location header without following it.
    const response = await redirect({
      request:new Request(ORIGIN+GO, {headers:{accept:'text/html','user-agent':agent}}),
      config:engine.config, store, now:Date.parse(at),
      env:{...env, SMT_BANNER_ENABLED:'yes', SMT_APPROVED_COUNTRIES:'NZ'},
      context:{geo:{country:{code:'NZ'}}}
    });
    if (response.status === 302) assert.equal(response.headers.get('location'), destination);
    return response.status;
  };
  assert.equal(await simulate('2027-01-31T23:59:59Z'), 302);
  assert.equal(await simulate('2027-02-01T00:00:00Z'), 302);
  assert.equal(await simulate('2027-02-01T00:00:01Z'), 302);
  assert.equal(await simulate('2027-02-01T00:00:02Z','ExampleBot'), 404);
  assert.equal(queries.length, 0);
  await engine.syncDue();
  assert.equal(queries.length, 2);
  for (const q of queries) assert.deepEqual(q.getAll('campaign_ids[]'), [id]);
  assert.deepEqual(queries.map(q=>[q.get('from'),q.get('to')]).sort(), [
    ['2027-01-28T00:00:00.000Z','2027-02-01T00:00:00.000Z'],
    ['2027-02-01T00:00:00.000Z','2027-02-02T12:00:00.000Z']
  ]);
  const db = await engine.read(), view = engine.partner(db);
  assert.equal(view.config.id, id);
  assert.deepEqual(view.rows.map(r=>[r.key,r.clicks]), [['2027-02-trial',2],['2027-01-trial',1]]);
  const row = view.rows[0], m = row.snapshots.at(-1);
  assert.deepEqual([m.visits,m.registrations,m.ftd,row.depositors], [11,4,2,3]);
  assert.deepEqual([m.ggr,m.ngr,m.sbNgr,row.confirmed], ['-34.00','-41.32','7.63',null]);
  const html = render(view);
  for (const output of [JSON.stringify(db), JSON.stringify(view), html]) {
    assert.ok(!output.includes(env.RAINBET_STATISTIC_TOKEN));
    assert.ok(!output.includes(destination));
  }
  assert.match(html, /Banner clicks/);
  assert.match(html, /-\$41\.32/);
  replyID = '184346';
  now += 60000;
  await assert.rejects(engine.sync('2027-02'));
  const after = engine.partner(await engine.read());
  assert.equal(after.refreshFailed, true);
  assert.deepEqual(after.rows, view.rows);
});

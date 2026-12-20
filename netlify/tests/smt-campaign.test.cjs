'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { settings } = require('../lib/smt/config.cjs');
const { createEngine } = require('../lib/smt/engine.cjs');
const { memoryStore } = require('../lib/smt/storage.cjs');
const { render } = require('../lib/smt/report.cjs');

const id = '999999990';
// These dates, totals and credentials exist solely in the test.
const mockEnv = () => ({
  SMT_CAMPAIGN_ID:id,
  SMT_START_DATE: '2027-01-28',
  SMT_REPORTING_ENABLED: 'yes',
  RAINBET_STATISTIC_TOKEN: 'synthetic-report-header-private'
});

function offline(t) {
  t.mock.method(globalThis, 'fetch', () => { throw Error('No network in campaign tests'); });
  t.after(() => assert.equal(globalThis.fetch.mock.callCount(), 0));
}

test('SoccerMatchToday binds the campaign, rejects substitutions and requires explicit setup', t => {
  offline(t);
  const env = mockEnv();
  const config = settings(env);
  assert.equal(config.id, id);
  assert.equal(config.scope,'smt-999999990-20270128-59a3087d55a63297f93e4239');
  assert.equal(config.continued, false);
  assert.equal(settings({...env, SMT_CAMPAIGN_ID:id}).scope, config.scope);
  for (const other of [
    {SMT_CAMPAIGN_ID:undefined},{SMT_CAMPAIGN_ID:'invalid'}, {OTHER_CAMPAIGN_ID:id},
    {SMT_REPORTING_ENABLED:'no'}, {RAINBET_STATISTIC_TOKEN:''}, {SMT_START_DATE:''}
  ]) assert.throws(() => settings({...env, ...other}));
});

test('scheduled reads roll open samples forward and keep manual and closing reports',async t=>{
  offline(t);
  const env=mockEnv(),store=memoryStore();
  let now=Date.parse('2027-01-31T17:50:00Z'),visits=0;
  const engine=createEngine({env,store,clock:()=>now,transport:async()=>Response.json({
    campaign_id:id,totals:{visits_count:++visits,registrations_count:0,wager:0,deposits_sum:0}})});
  const history=async()=>(await engine.read()).rows['2027-01-trial'].history;
  await engine.syncDue();now+=300000;await engine.syncDue();
  assert.deepEqual((await history()).map(x=>x.metrics.visits),[2]);
  now+=300000;await engine.syncDue();now+=60000;await engine.sync('2027-01');
  now+=240000;await engine.syncDue();
  assert.deepEqual((await history()).map(x=>x.metrics.visits),[2,3,4,5]);
  now=Date.parse('2027-02-01T00:00:01Z');await engine.syncDue();
  const closed=await history();
  assert.equal(closed.length,5);assert.equal(closed.at(-1).to,'2027-02-01T00:00:00.000Z');
  now+=300000;assert.deepEqual(await engine.syncDue(),['2027-02']);
  assert.deepEqual(await history(),closed);
  now+=6*3600000;assert.deepEqual(await engine.syncDue(),['2027-02','2027-01']);
  assert.deepEqual((await history()).slice(0,-1),closed);
});

test('the dashboard uses campaign visits from the correct API periods and rejects other campaigns', async t => {
  offline(t);
  const env = {...mockEnv(), SMT_CAMPAIGN_ID:id};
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
      totals:{ visits_count:query.get('from').startsWith('2027-02') ? 11 : 7, registrations_count:4, first_deposits_count:2,
        depositing_players_count:3, wager:240, deposits_sum:119, ggr:-34,
        ngr:replyID === id ? '-41.32' : '9999.00', sb_ngr:'7.63' }
    });
  };
  const engine = createEngine({env, store, transport, clock:() => now});
  const initial = await engine.dashboard(await engine.read());
  assert.deepEqual(initial.awaiting, {key:'2027-02-trial',from:'2027-02-01T00:00:00.000Z',to:'2027-02-02T12:00:00.000Z'});
  assert.equal(queries.length, 0);
  await engine.syncDue();
  assert.equal(queries.length, 2);
  for (const q of queries) assert.deepEqual(q.getAll('campaign_ids[]'), [id]);
  assert.deepEqual(queries.map(q=>[q.get('from'),q.get('to')]).sort(), [
    ['2027-01-28T00:00:00.000Z','2027-02-01T00:00:00.000Z'],
    ['2027-02-01T00:00:00.000Z','2027-02-02T12:00:00.000Z']
  ]);
  const db = await engine.read(), view = await engine.dashboard(db);
  assert.equal(view.awaiting,undefined);
  assert.equal(view.config.id, id);
  assert.deepEqual(view.rows.map(r=>[r.key,r.snapshots.at(-1).visits]), [['2027-02-trial',11],['2027-01-trial',7]]);
  const row = view.rows[0], m = row.snapshots.at(-1);
  assert.deepEqual([m.visits,m.registrations,m.ftd,row.depositors], [11,4,2,3]);
  assert.deepEqual([m.ggr,m.ngr,m.sbNgr,row.confirmed], ['-34.00','-41.32','7.63',null]);
  const html = render(view);
  for (const output of [JSON.stringify(db), JSON.stringify(view), html]) {
    assert.ok(!output.includes(env.RAINBET_STATISTIC_TOKEN));
  }
  assert.match(html, /visits/i);
  assert.match(html, /-\$41\.32/);
  replyID = '999999991';
  now += 60000;
  await assert.rejects(engine.sync('2027-02'));
  const after = engine.partner(await engine.read());
  assert.equal(after.refreshFailed, true);
  assert.deepEqual(after.rows, view.rows);
});

test('trial totals and a new empty renewal remain independent, with no empty-period settlement',async t=>{
  offline(t);
  const env={...mockEnv(),SMT_CONTINUE:'yes'},store=memoryStore();
  let now=Date.parse('2027-02-28T12:00:00Z'), phase='split';
  const transport=async url=>{
    const trial=new URL(url).searchParams.get('from').startsWith('2027-02-01');
    return Response.json(phase==='split'&&!trial||phase==='loss'&&trial?
      {rows:{totals:{data:[]}}}:
      {campaign_id:id,totals:{visits_count:trial?11:0,registrations_count:0,deposits_sum:0,wager:0,ngr:trial?3:0}});
  };
  const engine=createEngine({env,store,transport,clock:()=>now});
  const month='2027-02',trial=month+'-trial',renewal=month+'-renewal';
  await engine.sync(month);
  const first=await engine.read(),v=await engine.dashboard(first);
  assert.deepEqual(Object.keys(first.rows),[trial]);
  assert.deepEqual(first.attempts[month].emptyKeys,[renewal]);
  assert.equal(v.awaiting,undefined);
  assert.equal(v.refreshFailed,false);
  assert.deepEqual(v.emptyPeriods.map(p=>p.key),[renewal]);
  const page=render(v);
  assert.equal((page.match(/id="p-2027-02-renewal"/g)||[]).length,1);
  assert.match(page,/Rainbet API · No totals yet/);
  assert.match(page,/Tracked visits<\/dt><dd class="">11/);
  assert.match(page,/Tracked visits<\/dt><dd class="">—/);
  now=Date.parse('2027-03-01T01:00:00Z');
  const settle=(db,key)=>engine.account('settle',{key,revision:String(db.revision),ref:'end-Feb',amount:'12.00',verified:true});
  await engine.sync(month);
  const second=await engine.read();
  await assert.rejects(settle(second,renewal));
  phase='loss';now+=60000;
  await assert.rejects(engine.sync(month));
  const conflict=await engine.read();
  assert.equal(conflict.attempts[month].issue,'disappeared');
  assert.deepEqual(conflict.rows,second.rows);
  await assert.rejects(settle(conflict,trial));
  phase='complete';now+=60000;
  await engine.sync(month);
  const final=await engine.read();
  assert.equal(final.rows[renewal].history[0].metrics.ngr,'0.00');
  assert.equal((await engine.dashboard(final)).emptyPeriods,undefined);
  await settle(final,trial);
  const saved=await engine.read();
  phase='loss';now+=60000;
  await assert.rejects(engine.sync(month));
  const failed=await engine.read();
  assert.deepEqual(failed.rows,saved.rows);
  await assert.rejects(engine.account('pay',{key:trial,revision:String(failed.revision),verified:true,ref:'paid',amount:'12.00'}));
});

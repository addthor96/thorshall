'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readDirect } = require('../lib/smt/transport.cjs');
const opts = { token:'test-only', campaignId:999999990, from:'2026-12-01T00:00:00.000Z', to:'2026-12-20T00:00:00.000Z' };
const core = { visits_count:9, registrations_count:4, first_deposits_count:1,
  deposits_sum:'58.50', wager:{amount:'2,528.15',currency:'USD'}, ggr:5 };
const report = extra => ({ rows:{ totals:{ data:[{ ...core, ...extra }] } } });

function fixture(...responses) {
  const calls = [];
  const read = () => readDirect(opts, async (url,request) => {
    const params = new URL(url).searchParams;
    calls.push({ params, method:request.method, columns:params.getAll('columns[]') });
    const [status, body] = responses.shift();
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {status});
  });
  return { calls, read };
}

test('named aggregate cells preserve separate signed revenues and reported zeros', async () => {
  const cells = Object.entries({...core, casino_ngr:-12.5, sb_ngr:{value:0}, depositing_players_count:2})
    .map(([name,value]) => ({name,value}));
  const {read} = fixture([200, {result:{totals:{data:[cells]}}}]);
  assert.deepEqual(await read(), { visits:9, registrations:4, ftd:1, deposits:'58.50',
    wager:'2528.15', ggr:'5', ngr:'-12.5', sbNgr:'0', depositors:2 });
  const sparse = await fixture([200, report({ngr:0})]).read();
  assert.equal(sparse.ngr,'0');
  assert.equal(sparse.sbNgr,null);
  assert.equal(sparse.depositors,null);
});

test('remove only refused fields on each retry and preserve scope throughout', async () => {
  const {calls,read} = fixture(
    [422,{errors:{columns:['sb_ngr is not available']}}],
    [401,{}],
    [400,{error:{field:'casino_ngr',message:'permission denied'}}],
    [422,'Unknown column depositing_players_count'],
    [200,report({})]
  );
  const metrics = await read();
  assert.equal(calls.length,5);
  assert.equal(metrics.ngr,null);
  assert.equal(metrics.sbNgr,null);
  assert.equal(metrics.depositors,null);
  assert.equal(metrics.ggr,'5');
  for (const [i,{params,method,columns}] of calls.entries()) {
    assert.equal(method,'GET');
    assert.deepEqual(params.getAll('campaign_ids[]'),['999999990']);
    assert.equal(params.get('from'),opts.from);
    assert.equal(params.get('to'),opts.to);
    assert.equal(params.get('conversion_currency'),'USD');
    assert.equal(columns.includes('sb_ngr'),i < 1);
    assert.equal(columns.includes('ngr'),i < 3);
    assert.equal(columns.includes('depositing_players_count'),i < 4);
    assert.ok(columns.includes('ggr'));
  }
});

test('multiple rejected metrics do not remove a supported sportsbook column', async () => {
  const {calls,read} = fixture([422,{detail:[
    {loc:['query','columns',6],msg:'ngr is unsupported'},
    {field:'depositing_players_count',code:'not_allowed'}
  ]}], [200,report({sb_ngr:'-13.07'})]);
  const metrics = await read();
  assert.equal(metrics.sbNgr,'-13.07');
  assert.equal(metrics.ngr,null);
  assert.deepEqual(calls[1].columns,calls[0].columns.filter(k => !['ngr','depositing_players_count'].includes(k)));
});

test('a generic column error gets only the established legacy retry', async () => {
  const error = [400,{error:'Invalid columns'}];
  const {calls,read} = fixture(error,error);
  await assert.rejects(read());
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1].columns,calls[0].columns.filter(k => k !== 'depositing_players_count'));
});

test('no column retries on unrelated validation, ambiguous errors, or service failures', async () => {
  for (const response of [
    [422,{errors:['Unknown column ngr','Invalid campaign_id']}],
    [422,{errors:{columns:['wager unsupported']}}],
    [422,{error:'Invalid token for sb_ngr'}],
    [422,{error:'Unsupported column ngr',totals:core}],
    [400,{error:'Bad request'}],
    [400,{error:'Invalid column unrelated_field'}],
    [400,{field:'campaign_id',message:'Unknown column sb_ngr'}],
    [500,{error:'Invalid column sb_ngr'}],
    [200,{error:'Unknown column ngr'}],
  ]) {
    const {calls,read} = fixture(response,[200,report({})]);
    await assert.rejects(read());
    assert.equal(calls.length,1);
  }
});

test('retries never allow mixed campaigns, partial totals, invalid amounts or different intervals', async () => {
  for (const data of [
    {totals:core,meta:{filters:{campaign_ids:[999999990,11]}}},
    {totals:core,scope:"account"},
    {totals:core,filters:{"campaign_ids[]":[999999990,11]}},
    {totals:core,rows:[{campaign_id:11}]},
    {totals:core,rows:[{campaign_id:999999990},{campaign_id:11}]},
    {totals:core,range:{to:opts.from}},
    {totals:core,summary:core},
    {rows:[core]},
    report({ngr:'malformed'}), report({wager:null}), report({currency:'EUR'})
  ]) {
    const {read} = fixture([422,'sb_ngr unsupported'],[200,data]);
    await assert.rejects(read());
  }
});

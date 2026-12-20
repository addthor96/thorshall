'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readDirect,issueCode,issueText,NO_TOTALS } = require('../lib/smt/transport.cjs');
const opts = { token:'test-only', campaignId:999999990, from:'2026-12-01T00:00:00.000Z', to:'2026-12-20T00:00:00.000Z' };
const core = { visits_count:9, registrations_count:4, first_deposits_count:1,
  deposits_sum:'58.50', wager:{amount:'2,528.15',currency:'USD'}, ggr:5 };
const report = extra => ({ campaign_id:opts.campaignId, rows:{ totals:{ data:[{ ...core, ...extra }] } } });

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
  const {read} = fixture([200, {campaign_id:opts.campaignId,result:{totals:{data:[cells]}}}]);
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
    assert.deepEqual(params.getAll('group_by[]'),['campaign']);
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

test('column validation may use list wording, with the same dates and scope on retry', async () => {
  const {calls,read} = fixture([422,{errors:{columns:['is not included in the list']}}],
    [200,report({ngr:'-1.2345678900',sb_ngr:'0.0000000000'})]);
  const m = await read();
  assert.equal(m.depositors,null);
  assert.equal(m.ngr,'-1.23456789');
  assert.equal(m.sbNgr,'0.00000000');
  const expected = new URLSearchParams(calls[0].params);
  expected.delete('columns[]','depositing_players_count');
  assert.equal(String(calls[1].params),String(expected));
});

test('equivalent UTC instants work, differing values and missing totals remain errors',async()=>{
  const obj={...report({}),from:'2026-12-01T00:00:00.000000+00:00',to:opts.to};
  assert.equal((await fixture([200,obj]).read()).visits,9);
  for (const [status,body,code] of [
    [200,{...obj,from:'2026-12-01T00:00:00.000001+00:00'},'dates'],
    [200,report({ngr:'1.0000000010'}),'precision'],
    [200,report({wager:null}),'wager'],
    [200,{...obj,campaign_id:1},'campaign'],
    [200,{...obj,currency:'EUR'},'currency'],
    [200,{...obj,success:false},'upstream'],
    [200,'<html>private</html>','json'],
    [302,{},'redirect'],[401,{},'http_401'],[403,{},'http_403'],
    [422,'{bad','http_422'],[429,{},'http_429'],[503,{},'http_503']
  ]) {
    const {read}=fixture([status,body],[status,body]);
    await assert.rejects(read(),error=>issueCode(error)===code);
  }
  assert.equal(issueCode(new Error('private')),'save');
  assert.doesNotMatch(issueText('private'),/private/);
});

test('explicitly empty API responses confirm a check without providing any numbers',async()=>{
  for(const body of [
    {rows:[],total_count:0},
    {rows:{totals:{data:[]}}},
    {totals:[]},
    {rows:{data:[]},totals:{data:[]}},
    {data:[],total:'0'},
    {result:{rows:[],pagination:{total:0}}},
    {campaign_id:opts.campaignId,from:opts.from,to:opts.to,rows:{data:[],totals:{data:[]}}}
  ]) assert.equal(await fixture([200,body]).read(),NO_TOTALS);
  assert.equal(await fixture([422,{error:'Invalid columns'}],[200,{rows:{totals:{data:[]}}}]).read(),NO_TOTALS);
  const zeros=await fixture([200,{campaign_id:opts.campaignId,totals:{visits_count:0,registrations_count:0,deposits_sum:0,wager:0,ngr:0}}]).read();
  assert.equal(zeros.visits,0);assert.equal(zeros.ngr,'0');assert.equal(zeros.sbNgr,null);
});

test('missing, inconsistent, failed or out-of-scope reports are never clean empty checks',async()=>{
  const empty={rows:[],total_count:0};
  for(const body of [
    {},{rows:[]},{data:{rows:[]}}, {totals:null},{...empty,total:3},
    {...empty,meta:{pagination:{total:1}}},{...empty,count:false},{...empty,success:false},
    {...empty,message:'Invalid campaign'},{...empty,visits_count:3},{...empty,totals:{wager:0}},
    {...empty,rows:[core]},{...empty,result:{rows:[core]}},{...empty,data:{errors:['denied']}},
    {...empty,campaign_id:1},{...empty,filters:{campaign_ids:[opts.campaignId,1]}},
    {...empty,status:'pending'},{...empty,scope:'account'},{...empty,currency:'EUR'},
    {totals:{data:[],error:'denied'}},{totals:{data:[],from:opts.to}},
    {rows:{totals:{campaign_id:1,data:[]}}},{rows:{totals:{data:[]},data:[core]}},
    {totals:[],summary:[]},{totals:{data:[],wager:0}}
  ]) await assert.rejects(fixture([200,body]).read());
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

const cells = record => Object.entries(record).map(([name,value])=>({
  name,value,type: typeof value === 'object' ? 'money' : typeof value
}));
const inline = (rows,totals) => ({
  report_type:'inline',rows:{data:rows.map(cells)},totals:{data:[cells(totals)]},
  current_page:1,total_pages:1,total_count:rows.length
});
const noBets = {visits_count:2,registrations_count:0,first_deposits_count:0,
  depositing_players_count:0,currency:'N/A',wager:0,deposits_sum:0,ngr:0,sb_ngr:0,ggr:0};
const sample = {campaign_id:opts.campaignId,...noBets};

test('inline campaign groups include visits with no wallet and signed USD money',async()=>{
  const empty=await fixture([200, inline([sample],noBets)]).read();
  assert.deepEqual(empty,{visits:2,registrations:0,ftd:0,depositors:0,ngr:'0',
    sbNgr:'0',deposits:'0',wager:'0',ggr:'0'});
  const money={...core,currency:'USD',depositing_players_count:3,
    ngr:{currency:'USD',amount_cents:'-30000.0',amount:'-300.00'},
    sb_ngr:{currency:'USD',amount:'1.12'},clean_net_revenue:'999.99'};
  const row={campaign_id:opts.campaignId,...money};
  const m=await fixture([200, inline([row],{...money,ngr:'-300'})]).read();
  assert.equal(m.ngr,'-300');
  assert.equal(m.sbNgr,'1.12');
  assert.equal(m.depositors,3);
  assert.equal(m.wager,'2528.15');
});

test('other campaigns and account totals never contribute to the selected campaign',async()=>{
  const other={...sample,campaign_id:11,visits_count:720};
  const body=inline([other,sample],{...noBets,visits_count:722});
  assert.equal((await fixture([200,body]).read()).visits,2);
  const missing=inline([other],noBets);
  await assert.rejects(fixture([200,missing]).read(),e=>issueCode(e)==='campaign');
});

test('unscoped, ambiguous, truncated, contradictory and foreign reports fail closed',async()=>{
  const row=inline([sample],noBets);
  const dup=inline([sample],noBets);
  dup.rows.data[0].push({name:'campaign_id',value:11});
  const conflict=inline([sample],noBets);
  conflict.totals.data[0][0].campaign_id=11;
  for(const [value,code] of [
    [{totals:core},'unscoped'],[inline([noBets],noBets),'unscoped'],
    [inline([sample,sample],noBets),'grouping'],[dup,'cells'],
    [conflict,'campaign'],
    [inline([{...sample,date:opts.from}],noBets),'grouping'],
    [inline([sample],{...noBets,visits_count:63}),'mismatch'],
    [inline([sample],{...noBets,casino_ngr:0}),'cells'],
    [inline([{...sample,ngr:-1}],noBets),'currency'],
    [inline([sample],{...noBets,currency:'EUR'}),'currency'],
    [inline([sample],{...noBets,ngr:{currency:'EUR',amount:'100'}}),'currency'],
    [{...row,current_page:2},'page'],[{...row,total_pages:2},'page'],
    [{...row,filters:{campaign_ids:[11]}},'campaign'],
    [{...row,totals:{data:[]}},'totals']
  ]) await assert.rejects(fixture([200,value]).read(),e=>issueCode(e)===code);
});

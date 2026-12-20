'use strict';

const test = require('node:test');
const a = require('node:assert/strict');
const {redirect,counts} = require('../lib/smt/clicks.cjs');

// Test only the function response. No network request or redirect is followed.
const config = { id:'11223', scope:'smt-11223-20261201', start:'2026-12-01', continued:false,
  trackingUrl:'https://playrainbet.com/mock-test' };
const env = {SMT_BANNER_ENABLED:'yes',SMT_APPROVED_COUNTRIES:'CA, NZ'};
const context = {geo:{country:{code:'CA'}}};
const now = Date.parse('2026-12-01T10:00:21.000Z');
const from = '2026-12-01T00:00:00.000Z';
const to = '2026-12-31T00:00:00Z';
const makeRequest = (extra={},method='GET',suffix='')=>new Request('https://thorshall.gg/test-banner'+suffix,{
  method,headers:{'user-agent':'Mozilla/5.0 SampleBrowser','accept':'text/html,application/xhtml+xml',
    'sec-fetch-mode':'navigate','sec-fetch-dest':'document','sec-fetch-user':'?1',
    'referer':'https://example.com/test?user=private','x-forwarded-for':'192.0.2.1','cookie':'client=private',...extra}
});
function fixture(){
  const map = new Map();
  const store = {
    get:async k=>map.get(k)??null,
    update:async (k,fn)=>{
      const prev=map.get(k)??null, copy=structuredClone(prev);
      const next=fn(prev);
      // Storage may replay the updater after a conditional write conflict.
      a.deepEqual(prev,copy);a.deepEqual(fn(prev),next);
      map.set(k,next);
      return next;
    }
  };
  return {store,map,go:opts=>redirect({request:makeRequest(),store,config,env,context,now,...opts}),
    count:opts=>counts({store,config,from,to,...opts})}
}
async function blocked(response) {
  const r=await response;
  a.equal(r.status,404);a.equal(r.headers.get('location'),null);a.equal(await r.text(),'');
  a.match(r.headers.get('Cache-Control'),/no-store/)
}
test('redirect is off until a dedicated eligible campaign and an active UTC window exist',async()=>{
  const {go,map,count}=fixture();
  for(const partial of [{SMT_BANNER_ENABLED:'true'},{SMT_BANNER_ENABLED:''},{SMT_APPROVED_COUNTRIES:''},
    {SMT_APPROVED_COUNTRIES:'*'},{SMT_APPROVED_COUNTRIES:'XX,CA'}]) await blocked(go({env:{...env,...partial}}));
  for(const partial of [{start:null},{start:'2026-02-30'},{scope:'../../another'},{id:'89073'},{id:''},{trackingUrl:null}])
    await blocked(go({config:{...config,...partial}}));
  await blocked(go({local:true}));await blocked(go({now:Date.parse(from)-1}));await blocked(go({now:Date.parse(to)}));
  await blocked(go({now:NaN}));await blocked(go({now:null}));await blocked(go({config:null}));
  a.equal(map.size,0);a.equal(await count(),null);
  a.equal((await go({now:Date.parse(from)})).status,302);
  a.equal((await go({now:Date.parse(to)-1})).status,302);
  a.equal((await go({now:Date.parse(to),config:{...config,continued:true}})).status,302);
  a.equal(await count(),2);
});
test('only trusted, explicitly allowed country codes pass, including when spoofable headers are present',async()=>{
  const {go,map}=fixture();
  const request=makeRequest({'x-country':'CA','cf-ipcountry':'CA','x-nf-geo':'CA'});
  for(const c of [null,{}, {geo:{country:{code:'NZ'}}}])await blocked(go({request,context:c,env:{...env,SMT_APPROVED_COUNTRIES:'CA'}}));
  for(const code of ['US','GU','PR','AS','VI','UM','MP','FR','MQ','PF','NC','YT','NL','AW','SX','BQ','CW',
    'AU','NF','CC','AT','DE','GB','UK','IM','JE','ES','SE','XX','ZZ','A1','']){
    await blocked(go({request,env:{...env,SMT_APPROVED_COUNTRIES:code},context:{geo:{country:{code}}}}));
  }
  a.equal(map.size,0)
});
test('only fixed HTTPS destinations are used and incoming query parameters cannot affect them',async()=>{
  const {go,map}=fixture();
  for(const trackingUrl of ['https://playrainbet.com/', 'http://rainbet.com/path','https://rainbet.com.example.net/link',
    'https://evil.test','javascript:alert(1)','https://rainbet.com@evil.test/a','https://user:secret@rainbet.com/a',
    'https://rainbet.com:8080/link','https://rainbet.com//other','https://rainbet.com/\nfoo','https://rainbet.com/#secret'])
    await blocked(go({config:{...config,trackingUrl}}));
  await blocked(go({request:makeRequest({},'GET','?next=https://evil.test/')}));
  a.equal(map.size,0);
  const trackingUrl='https://rainbet.com/?r=fixture';
  const r=await go({config:{...config,trackingUrl}});
  a.equal(r.status,302);a.equal(r.headers.get('location'),trackingUrl);a.equal(r.headers.get('referrer-policy'),'no-referrer');
  a.match(r.headers.get('netlify-cdn-cache-control'),/no-store/);
  a.equal(r.headers.get('set-cookie'),null)
});
test('HEAD, POST, fetches, missing agents, bots, prefetch and previews cannot add clicks',async()=>{
  const {go,map}=fixture();
  for(const method of ['HEAD','POST','OPTIONS','PUT'])await blocked(go({request:makeRequest({},method)}));
  for(const patch of [{'sec-fetch-dest':'image'},{'sec-fetch-mode':'cors'},{'sec-fetch-user':'?0'},
    {'user-agent':''},{'user-agent':'Discordbot'},{'user-agent':'curl/8.0'},{'user-agent':'facebookexternalhit/1.0'},
    {'sec-purpose':'prefetch;prerender'},{'x-purpose':'preview'},{purpose:'prefetch'}])
    await blocked(go({request:makeRequest(patch)}));
  await blocked(go({request:new Request('https://thorshall.gg/test-banner')}));
  for (const url of ['malformed','http://example.test/']) {
    await blocked(go({request:{method:'GET',url,headers:makeRequest().headers}}));
  }
  a.equal(map.size,0)
});
test('repeat requests are counted as redirects, UTC totals are isolated and no visitor information is persisted',async()=>{
  const {go,map,count}=fixture();
  const secondDay=Date.parse('2026-12-02T00:00:00Z');
  for(const t of [now,now,now-5000,secondDay,secondDay+3000])a.equal((await go({now:t})).status,302);
  a.equal(map.size,2);a.equal(await count(),5);
  a.equal(await count({to:'2026-12-02T00:00:00Z'}),3);
  a.equal(await count({from:'2026-12-02T00:00:00Z'}),2);
  a.equal(await count({from:'2026-12-03T00:00:00Z'}),null);
  a.equal(await count({config:{...config,scope:'smt-555-20261201'}}),null);
  const doc=map.get('smt-clicks/'+config.scope+'/2026-12-01');
  a.equal(doc.firstAt,new Date(now-5000).toISOString());
  a.deepEqual(Object.keys(doc).sort(),['firstAt','minutes','total','v']);
  a.doesNotMatch(JSON.stringify([...map]),/SampleBrowser|client|private|example\.com|192\.0\.2\.1|country|\bCA\b/);
});
test('ambiguous sub-minute cutoffs and invalid bounds are unavailable, never silently rounded up',async()=>{
  const {go,count}=fixture();
  await go({now:now-60000});await go({now});await go({now:now+1000});
  a.equal(await count({to:new Date(now).toISOString()}),1);
  a.equal(await count({to:new Date(now+200).toISOString()}),null);
  a.equal(await count({to:new Date(now+1001).toISOString()}),3);
  a.equal(await count({from:new Date(now).toISOString()}),null);
  a.equal(await count({from:to,to:from}),null);
  a.equal(await count({to:'2026-12-10'}),null);
  a.equal(await count({to:'2027-01-01T00:00:00Z'}),null);
});
test('errors and corrupt storage fail closed without leaking internals or publishing a false zero',async()=>{
  const {go,map,count}=fixture();
  const fail=()=>{throw Error('private provider failure')};
  const r=await go({store:{update:fail}});
  a.equal(r.status,503);a.equal(r.headers.get('location'),null);a.equal(await r.text(),'');
  a.equal(await count({store:{get:fail}}),null);
  await go();map.values().next().value.total=100;
  a.equal(await count(),null);a.equal((await go()).status,503)
});

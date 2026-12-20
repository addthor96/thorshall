'use strict';
const {createHash}=require('node:crypto');
const {check,iso}=require('./ledger.cjs');
const NAME='SoccerMatchToday', ORIGIN='https://thorshall.gg';
const PATH='/7smt-dashboard', ADMIN='/admin/7smt', GO='/go/soccermatchtoday';
// The ID scopes aggregate reports. Only the redirect handler uses the destination.
// No inbound URL, form, account default, or environment override can change the pair.
const campaign=Object.freeze({
  name:NAME,
  id:'184345',
  trackingUrl:'https://playrainbet.com/t0cyzp3l4'
});
const hash=x=>createHash('sha256').update(x.toLowerCase()).digest('hex').slice(0,24);
function settings(env){
  const {id,trackingUrl}=campaign, start=env.SMT_START_DATE;
  const ok=x=>check(x,'Tracker not configured.');
  ok(env.SMT_REPORTING_ENABLED==='yes');
  ok(env.SMT_CAMPAIGN_ID===undefined||env.SMT_CAMPAIGN_ID===id);
  ok(env.SMT_TRACKING_URL===undefined||env.SMT_TRACKING_URL===trackingUrl);
  ok(typeof env.RAINBET_STATISTIC_TOKEN==='string'&&env.RAINBET_STATISTIC_TOKEN.trim().length>0);
  // Keep setup checks outside the payable trial ledger.
  if(env.SMT_CHECK_ONLY==='yes'&&!start)return Object.freeze({...campaign,start:null,checking:true,
     continued:false,scope:'smt-'+id+'-check'});
  ok(typeof start==='string'&&/^20\d\d-\d\d-\d\d$/.test(start)&&Number.isFinite(Date.parse(start))&&iso(start).slice(0,10)===start);
  for(const [key,value] of Object.entries(env)){
    if(!key.startsWith('SMT_')&&(/CAMPAIGN.*ID/i.test(key)&&String(value)===id
      || /(?:TRACKING|AFFILIATE|CAMPAIGN).*URL/i.test(key)&&value===trackingUrl)) ok(false);
  }
  ok([undefined,'','no','yes'].includes(env.SMT_CONTINUE));
  return Object.freeze({...campaign,start,continued:env.SMT_CONTINUE==='yes',
     scope:'smt-'+id+'-'+start.replaceAll('-','')+'-'+hash(trackingUrl)});
}
module.exports={settings,ORIGIN,PATH,ADMIN,GO,campaign};

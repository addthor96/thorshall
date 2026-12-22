'use strict';
const {check,iso}=require('./ledger.cjs');
const NAME='SoccerMatchToday', ORIGIN='https://thorshall.gg';
const TITLE='t7smt-dashboard', PATH='/'+TITLE, ADMIN=require('../owner-route.js').ownerPath()+'/7smt';
const LEGACY_PATHS=Object.freeze(['/7smt-dashboard','/T7-dashboard','/t7-dashboard']);
// Keep existing ledgers in their original store namespace.
const LEGACY_SUFFIX='59a3087d55a63297f93e4239';
// This binding lives in the production site's private store. No browser
// parameter, form, public file or inferred default can choose a campaign.
function identity(id){
  check(typeof id==='string'&&/^[1-9]\d{0,14}$/.test(id),'Campaign unavailable.');
  return Object.freeze({name:NAME,id});
}
async function binding(store){
  const row=await store.get('binding/soccermatchtoday');
  return identity(row?.id);
}
function settings(env){
  const campaign=identity(env.SMT_CAMPAIGN_ID), {id}=campaign, start=env.SMT_START_DATE;
  const ok=x=>check(x,'Tracker not configured.');
  ok(env.SMT_REPORTING_ENABLED==='yes');
  ok(typeof env.RAINBET_STATISTIC_TOKEN==='string'&&env.RAINBET_STATISTIC_TOKEN.trim().length>0);
  // Keep setup checks outside the payable trial ledger.
  if(env.SMT_CHECK_ONLY==='yes'&&!start)return Object.freeze({...campaign,start:null,checking:true,
     continued:false,scope:'smt-'+id+'-check'});
  ok(typeof start==='string'&&/^20\d\d-\d\d-\d\d$/.test(start)&&Number.isFinite(Date.parse(start))&&iso(start).slice(0,10)===start);
  for(const [key,value] of Object.entries(env)){
    if(!key.startsWith('SMT_')&&/CAMPAIGN.*ID/i.test(key)&&String(value)===id)ok(false);
  }
  ok([undefined,'','no','yes'].includes(env.SMT_CONTINUE));
  return Object.freeze({...campaign,start,continued:env.SMT_CONTINUE==='yes',
     scope:'smt-'+id+'-'+start.replaceAll('-','')+'-'+LEGACY_SUFFIX});
}
module.exports={settings,ORIGIN,TITLE,PATH,LEGACY_PATHS,ADMIN,binding};

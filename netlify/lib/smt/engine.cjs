'use strict';
const L=require('./ledger.cjs');
const R=require('./report.cjs');
const T=require('./transport.cjs');
const {settings}=require('./config.cjs');
class RecordedFailure extends Error {}

function createEngine({env,store,clock=Date.now,transport}){
  const config=settings(env);
  const {id,start,name,continued,scope,checking=false}=config, plan={id,start,name,continued,checking};
  const path='reports/'+scope, source='API';
  function checked(doc) {
    if(doc===null) return {schema:1,scope,config:plan,revision:0,rows:{},attempts:{}};
    L.check(doc?.schema===1&&doc.scope===scope&&doc.config.id===id&&doc.config.start===start&&
      doc.config.name===name&&Number.isSafeInteger(doc.revision)&&doc.rows&&doc.attempts,'Wrong campaign.');
    for(const [key,r] of Object.entries(doc.rows)){
      const p=L.plan({...plan,continued:true},r.month).find(x=>x.key===key);
      L.check(p&&r.key===key&&p.from===r.from&&p.end===r.end&&p.share===r.share&&
        r.history.length&&r.history.every(h=>h.source===source),'Unexpected report.');
    }
    doc.config=plan;
    return doc;
  }
  const read=async()=>checked(await store.get(path));
  const update=fn=>store.update(path,previous=>{
    const db=checked(previous);
    if(fn(db)===false)return undefined;
    db.revision++;
    return db;
  });
  function partner(db){
    return R.publicData({...L.view(db),mode:'Direct API',now:L.iso(clock()),
      problem:Object.entries(db.attempts).some(([month,x])=>!x.ok&&(!checking||month===L.iso(clock()).slice(0,7)))});
  }
  async function dashboard(db){
    const view=partner(db);
    // Show the actual check time, never the time the viewer opened the page.
    // Rebuild period boundaries from this campaign's server-side plan.
    const emptyPeriods=[];
    for(const [month,attempt] of Object.entries(db.attempts)){
      if(!attempt.ok||!Array.isArray(attempt.emptyKeys)||(checking&&month!==view.asOf.slice(0,7)))continue;
      const checkedAt=L.iso(attempt.time);
      for(const p of L.plan(plan,month)){
        if(!attempt.emptyKeys.includes(p.key)||db.rows[p.key]||p.from>=checkedAt)continue;
        emptyPeriods.push({key:p.key,from:p.from,to:checkedAt<p.end?checkedAt:p.end,checkedAt});
      }
    }
    if(emptyPeriods.length)view.emptyPeriods=emptyPeriods.sort((a,b)=>b.from.localeCompare(a.from));
    if(plan.checking){
      view.rows=view.rows.filter(row=>row.from.slice(0,7)===view.asOf.slice(0,7));
      for(const row of view.rows){
        row.status='inactive';
        row.note='Pre-launch figures are excluded from the trial settlement.';
      }
      if(!view.rows.length&&!emptyPeriods.length)view.offline=true;
      return view;
    }
    const {asOf}=view;
    const period=L.plan(plan,asOf.slice(0,7)).find(p=>p.from<asOf&&asOf<p.end);
    if(period&&![...view.rows,...emptyPeriods].some(r=>r.key===period.key)){
      // Do not display the preceding period's totals before the first report.
      view.awaiting={key:period.key,from:period.from,to:asOf};
    }
    return view;
  }
  async function sync(month,automatic=false){
    const now=clock();
    function record(db,result){
      // A manual refresh must never look like a successful scheduler run.
      const scheduled=automatic?{time:now,ok:result.ok}:db.attempts[month]?.scheduled;
      db.attempts[month]={time:now,...result,...(scheduled?{scheduled}:{})};
    }
    L.check(!checking||month===L.iso(now).slice(0,7),'Only the current month is available before launch.');
    const periods=L.reads(plan,month,now);
    try{
      const data=await Promise.all(periods.map(async p=>({
        p,metrics:await T.readDirect({campaignId:id,token:env.RAINBET_STATISTIC_TOKEN,from:p.from,to:p.to},transport)
      })));
      return await update(db=>{
        if(db.attempts[month]?.time>now)return false;
        const emptyKeys=data.filter(x=>x.metrics===T.NO_TOTALS).map(x=>x.p.key);
        // A missing set of previously reported totals cannot replace or
        // re-confirm a statement. Reject the month before any ledger writes.
        if(emptyKeys.some(key=>db.rows[key]))throw new T.ReportError('disappeared');
        for(const {p,metrics} of data){
          if(metrics!==T.NO_TOTALS)L.snapshot(db,p,p.to,metrics,source,now,automatic);
        }
        record(db,{ok:true,...(emptyKeys.length?{emptyKeys}:{})});
      });
    }catch(error){
      await update(db=>{
        if(db.attempts[month]?.time>now)return false;
        record(db,{ok:false,issue:T.issueCode(error)});
      });
      throw new RecordedFailure('Update unavailable. Last successful report retained.');
    }
  }
  async function syncDue(){
    const now=clock(), month=L.iso(now).slice(0,7);
    const db=await read();
    const due=(checking?[month]:[month,L.iso(L.bounds(month)[0]-1).slice(0,7)]).filter(m=>{
      const periods=L.plan(plan,m).filter(p=>Date.parse(p.from)<now);
      if(!periods.length)return false;
      // Fetch a final period immediately after close, then recheck closed
      // months on the previous six-hour cadence for statement corrections.
      const last=db.attempts[m];
      return !last?.ok || periods.some(p=>Date.parse(p.end)>last.time) ||
        now-last.time>=6*3600000;
    });
    const updates=await Promise.allSettled(due.map(m=>sync(m,true)));
    L.check(updates.every(u=>u.status==='fulfilled'),'Scheduled refresh failed.');
    return due;
  }
  async function account(action,entry){
    const {key,revision,amount,ref,replaces,verified}=entry;
    L.check(['settle','pay'].includes(action)&&typeof key==='string'&&
      /^20\d\d-\d\d-(trial|renewal)$/.test(key)&&verified===true,'Invalid entry.');
    const now=clock();
    return update(db=>{
      L.check(String(db.revision)===revision&&Object.hasOwn(db.rows,key),'Outdated form.');
      const row=db.rows[key];
      L.check(db.attempts[row.month]?.ok,'Refresh this month first.');
      if(action==='settle')L.statement(db,key,{amount,ref,replaces,verified},now);
      else L.payment(db,key,{amount,ref},now);
    });
  }
  return Object.freeze({read,sync,syncDue,partner,dashboard,account,config});
}
module.exports={createEngine,RecordedFailure};

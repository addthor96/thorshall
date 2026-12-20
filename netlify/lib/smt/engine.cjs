'use strict';
const L=require('./ledger.cjs');
const R=require('./report.cjs');
const T=require('./transport.cjs');
const C=require('./clicks.cjs');
const {settings}=require('./config.cjs');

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
      problem:Object.values(db.attempts).some(x=>!x.ok)});
  }
  // Reads of our redirect counters never trigger an upstream report request.
  // Keep the two cutoffs distinct when reports lag behind redirects.
  async function dashboard(db){
    const view=partner(db);
    if(plan.checking){
      view.rows=view.rows.filter(row=>row.from.slice(0,7)===view.asOf.slice(0,7));
      for(const row of view.rows){
        row.status='inactive';
        row.note='Pre-launch figures are excluded from the trial settlement.';
      }
      if(!view.rows.length)view.offline=true;
      return view;
    }
    const now=clock(), asOf=L.iso(now);
    const period=L.plan(plan,asOf.slice(0,7)).find(p=>p.from<asOf&&asOf<p.end);
    if(!period)return view;
    const row=view.rows.find(r=>r.key===period.key);
    if(row&&row.to>=asOf)return view;
    const count=await C.counts({store,config,from:period.from,to:asOf});
    if(row){
      if(count!=null&&(row.clicks==null||count>=row.clicks)){
        row.clicks=count;
        row.clicksTo=asOf;
      }
    }else{
      // The active period can start before either source has its first event.
      // Keep earlier reports accessible without showing them as today's totals.
      view.awaiting={key:period.key,from:period.from,to:asOf,clicks:count};
    }
    return view;
  }
  async function sync(month){
    const now=clock();
    L.check(!checking||month===L.iso(now).slice(0,7),'Only the current month is available before launch.');
    const periods=L.reads(plan,month,now);
    try{
      const data=await Promise.all(periods.map(async p=>{
        const [metrics,clicks]=await Promise.all([
          T.readDirect({campaignId:id,token:env.RAINBET_STATISTIC_TOKEN,from:p.from,to:p.to},transport),
          C.counts({store,config,from:p.from,to:p.to})
        ]);
        return {p,metrics,clicks};
      }));
      return await update(db=>{
        if(db.attempts[month]?.time>now)return false;
        for(const {p,metrics,clicks} of data){
          const previous=db.rows[p.key], last=previous?.history.at(-1);
          const savedCount=last?.to===p.to?previous?.extra?.clicks:null;
          L.snapshot(db,p,p.to,metrics,source,now);
          db.rows[p.key].extra={clicks:clicks??savedCount??null};
        }
        db.attempts[month]={time:now,ok:true};
      });
    }catch{
      await update(db=>{
        if(db.attempts[month]?.time>now)return false;
        db.attempts[month]={time:now,ok:false};
      });
      throw Error('Update unavailable. Last successful report retained.');
    }
  }
  async function syncDue(){
    const now=clock(), month=L.iso(now).slice(0,7);
    const due=(checking?[month]:[month,L.iso(L.bounds(month)[0]-1).slice(0,7)]).filter(m=>
      L.plan(plan,m).some(p=>Date.parse(p.from)<now));
    const updates=await Promise.allSettled(due.map(sync));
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
module.exports={createEngine};

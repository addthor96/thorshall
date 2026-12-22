'use strict';
// Campaign reporting uses signed USD at 1e-8 precision. Round once at final cents.
const UNIT=100000000n, DAY=86400000, iso=t=>new Date(t).toISOString();
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function check(ok,msg){ if(!ok)throw new Error(msg) }
function decimal(v,precision=8){
  check(typeof v==='number'||typeof v==='string','Expected a number.');
  let s=String(v).trim();
  if(typeof v==='number' && /e-/i.test(s)&& Number(v.toFixed(precision))===v)s=v.toFixed(precision);
  check(/^-?\d{1,11}(\.\d+)?$/.test(s) && (s.split('.')[1]||'').length<=precision,'Invalid precision or amount.');
  const [a,b='']=s.replace('-','').split('.');
  const raw=BigInt(a)*UNIT+BigInt(b.padEnd(8,'0'));
  return s[0]==='-'?-raw:raw;
}
function usd(n){const sign=n<0n?'-':'';n=n<0n?-n:n;return sign+String(n/UNIT)+'.'+String(n%UNIT).padStart(8,'0').replace(/0{1,6}$/,'')}
function money(c){return usd(c*1000000n)}
function cents(v){return decimal(v,2)/1000000n}
function round(a,b){return (a+b/2n)/b}
function count(n){
  if(n==null)return null;
  check(/^[0-9]+$/.test(String(n))&&Number.isSafeInteger(Number(n)),'Invalid count.');
  return Number(n)
}
function normalize(m){
  check(m&&typeof m==='object','Missing metrics.');
  const a={};
  for(const k of ['visits','registrations','ftd','depositors'])a[k]=count(m[k]);
  for(const k of ['wager','deposits','ggr','ngr','sbNgr'])a[k]=m[k]==null?null:usd(decimal(m[k]));
  check(['visits','registrations','wager','deposits'].every(k=>a[k]!=null),'Missing core metrics.');
  check(decimal(a.wager)>=0&&decimal(a.deposits)>=0,'Invalid activity.');
  return a
}
function monthStart(month){
  check(typeof month==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(month),'Use a valid calendar month.');
  return Date.parse(month+'-01T00:00:00.000Z')
}
function bounds(month){
  const start=monthStart(month),date=new Date(start);
  return [start,date.setUTCMonth(date.getUTCMonth()+1)]
}
function plan(c,month){
  const [a,b]=bounds(month);
  if(c.checking)return [{key:month+'-mtd',month,from:iso(a),end:iso(b),share:0}];
  check(/^20\d\d-\d\d-\d\d$/.test(c.start)&&Number.isFinite(Date.parse(c.start))&&iso(c.start).slice(0,10)===c.start,'Invalid trial start.');
  const start=Date.parse(c.start), cutoff=start+30*DAY;
  return [[Math.max(a,start),Math.min(b,cutoff),100,'trial'],[Math.max(a,cutoff),b,50,'renewal']]
   .filter(([from,to,,tag])=>from<to&&(tag==='trial'||c.continued===true))
   .map(([from,to,share,tag])=>({key:month+'-'+tag,month,from:iso(from),end:iso(to),share}))
}
function reads(c,month,now){
  const periods=plan(c,month).filter(p=>Date.parse(p.from)<now);
  check(periods.length,'No active period for this month. Check the start date and renewal.');
  return periods.map(p=>({...p,to:iso(Math.min(now,Date.parse(p.end)))}))
}
function snapshot(db,period,to,data,source,now,automatic=false){
  const {key,month,from,end,share}=period;
  const trusted=plan(db.config,month).find(p=>p.key===key);
  check(trusted&&trusted.from===from&&trusted.end===end&&trusted.share===share,'Period does not match this agreement.');
  check(iso(to)===to&&from<to&&to<=end&&Date.parse(to)<=now+60000,'Unexpected snapshot dates.');
  const vals=normalize(data);
  if(vals.depositors!=null&&vals.ftd!=null)check(vals.depositors>=vals.ftd,'Depositor count conflicts with first deposits.');
  const row=db.rows[key]??={...trusted,history:[],payments:[],revisions:[]};
  const last=row.history.at(-1);
  check(!last||to>=last.to,'Older snapshot rejected.');
  const unchanged=last&&to===last.to&&JSON.stringify(normalize(last.metrics))===JSON.stringify(vals);
  if(last?.source==='API'&&source!=='API'&&last.to===to){
    check(to!==end,'A closed API report cannot be replaced by another source.');
    check(unchanged,'A direct API report cannot be replaced by another source for the same interval.');
    return false // An identical import does not count as an API refresh.
  }
  if(unchanged&&last.source===source){
    row.checked=iso(now);return false
  }
  if(row.confirmed){
    check(to===last.to,'Settled period cannot change dates.');
    row.revisions.push(row.confirmed);delete row.confirmed;
  }
  row.checked=iso(now);
  const suspect=Object.values(vals).every(x=>x===0||x==='0.00'||x===null) && source!=='API';
  // Keep one rolling automatic point per six hours of an open period.
  // Never fold a manual snapshot, a month close or a correction into it.
  const rolling=automatic&&source==='API'&&to<end;
  const point={to,at:iso(now),metrics:vals,source,suspect,...(rolling?{rolling:true}:{})};
  const bucket=t=>Math.floor(Date.parse(t)/(6*3600000));
  if(rolling&&last?.rolling&&last.to<end&&bucket(last.to)===bucket(to)){
    row.history[row.history.length-1]=point;
  }else row.history.push(point);
  return true
}
// A trial can finish partway through a billing month. Older ledgers allowed
// settlement at the end of the trial itself. Keep those records for review.
function monthlyStatement(r){
  return r.confirmed && Date.parse(r.confirmed.at)>=bounds(r.month)[1] ? r.confirmed : null
}
function statement(db,key,entry,now){
  const r=db.rows[key],last=r?.history.at(-1);
  check(last && Date.parse(r.end)<=now && last.to===r.end,'Full closed-period data required.');
  check(now>=bounds(r.month)[1],'Wait for the UTC billing month to close before reconciling.');
  check(!last.suspect && (last.source==='API'||last.source==='Demo'),'Use an independently refreshed closed month before reconciling.');
  if(r.confirmed){
    check(entry.replaces===r.confirmed.ref,'Statement already confirmed. Select a correction to revise it.');
  }else check(!entry.replaces,'The previous statement is no longer active.');
  check(entry.verified===true,'Check the campaign period against the actual statement.');
  const gross=cents(entry.amount);
  check(gross>=0n,'Enter a non-negative settled commission.');
  const ref=reference(entry.ref);
  check(!Object.values(db.rows).some(x=>[...x.revisions,x.confirmed].some(y=>y?.ref===ref)),'Statement reference already recorded. Use a unique line or revision ID.');
  const partner=round(gross*BigInt(r.share),100n);
  if(r.confirmed)r.revisions.push(r.confirmed);
  r.confirmed={ref,amount:money(gross),partner:money(partner),retained:money(gross-partner),at:iso(now)}
}
function reference(raw){
  check(typeof raw==='string'&&/^[a-zA-Z0-9_-][a-zA-Z0-9._\/-]{1,63}$/.test(raw.trim()),'Use a short reference with letters, numbers, periods, dashes or slashes.');
  return raw.trim()
}
function balance(r){
  const confirmed=monthlyStatement(r);
  return confirmed?cents(confirmed.partner)-r.payments.reduce((a,p)=>a+cents(p.amount),0n):null
}
function payment(db,key,entry,now){
  const r=db.rows[key];check(r?.confirmed,'Reconcile commission first.');
  check(monthlyStatement(r)&&Date.parse(r.confirmed.at)<=now,'Verify a statement issued after the UTC billing month closed before recording payments.');
  const amount=cents(entry.amount), ref=reference(entry.ref);
  check(amount>0n&&amount<=balance(r),'Payment must be positive and cannot exceed the balance.');
  check(!Object.values(db.rows).some(x=>x.payments.some(y=>y.ref===ref)),'This payment reference is already recorded.');
  r.payments.push({amount:money(amount),ref,at:iso(now)})
}
function view(db,owner=false){
  const rows=Object.values(db.rows).map(r=>{
    const last=r.history.at(-1), remaining=balance(r),confirmed=monthlyStatement(r);
    return {key:r.key,from:r.from,end:r.end,month:r.month,share:r.share,checked:r.checked,
      history:r.history.map(h=>h.suspect?{...h,metrics:Object.fromEntries(Object.keys(h.metrics).map(k=>[k,null]))}:h),
      confirmed:!confirmed?null:owner?confirmed:{amount:confirmed.amount,partner:confirmed.partner,at:confirmed.at},
      ...(owner?{monthEnd:iso(bounds(r.month)[1])}:{}),
      remaining:remaining==null?null:money(remaining),revised:r.revisions.length,prior:owner?r.revisions:undefined,
      payments:r.payments.map(p=>owner?p:{amount:p.amount,at:p.at})}
  }).sort((a,b)=>b.from.localeCompare(a.from));
  return {config:db.config,rows,revision:db.revision,owner}
}
module.exports={decimal,usd,cents,bounds,plan,reads,snapshot,statement,payment,view,check,iso};

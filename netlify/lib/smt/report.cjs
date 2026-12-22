'use strict';
const L=require('./ledger.cjs');
const {TITLE}=require('./config.cjs');
const css=require('./style.cjs');
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const cash=v=>v==null?'—':usd.format(v);
const num=v=>v==null?'—':Number(v).toLocaleString('en-US');
const date=(v,opts={day:'numeric',month:'short'})=>new Date(v).toLocaleDateString('en-GB',{timeZone:'UTC',...opts});
const shortMonth=v=>date(v,{year:'numeric',month:'short'});
const formatTime=v=>String(v).slice(11,16);
const label=r=>shortMonth(r.from)+(r.key.endsWith('-trial')?' · Trial':r.key.endsWith('-renewal')?' · Renewal':'');
const sources={API:'Rainbet API',Demo:'Sample data'};
const getSource=s=>Object.hasOwn(sources,s)?sources[s]:'Unknown source';
const dollars=cents=>L.usd(cents*1000000n);

// This is the sole public projection. The browser has no rate calculation,
// owner records, account-wide NGR, original commission, or raw API payload.
function publicData(state){
  const {config,mode,now,problem}=state;
  const demo=mode==='Simulation';
  const rows=state.rows.map(r=>{
    const latest=r.history.at(-1),m=latest.metrics,complete=latest.to===r.end;
    const clock=Date.parse(now), cutoff=L.bounds(r.month)[1];
    const closed=clock>=cutoff;
    const stale=!demo&&!complete&&clock-Date.parse(latest.to)>36*3600*1000;
    // The trial can end before the billing month. A statement, not just a
    // calendar rollover, is required before earnings appear in a partner response.
    const verifiedPeriod=complete&&closed&&!latest.suspect&&
      (latest.source==='API'||(demo&&latest.source==='Demo'));
    const inWindow=item=>Date.parse(item.at)>=cutoff&&Date.parse(item.at)<=clock;
    const confirmed=verifiedPeriod&&r.confirmed&&inWindow(r.confirmed)?r.confirmed:null;
    const needsReview=!confirmed&&(r.revised>0||latest.suspect||!!r.confirmed);
    // A corrected report may reopen the balance. Retain already recorded
    // transfers for that period without carrying over a superseded award.
    const payments=verifiedPeriod&&(confirmed||r.revised>0)?
      r.payments.filter(p=>inWindow(p)||confirmed&&Date.parse(p.at)<=clock).map(({amount,at})=>({amount,at})):[];
    const paid=payments.reduce((v,p)=>v+L.cents(p.amount),0n);
    const balance=confirmed?L.cents(confirmed.partner)-paid:null;
    const status=confirmed?(balance<0n?'review':balance>0n?(paid?'partial':'confirmed'):paid?'paid':'closed')
      :needsReview?'review':'pending';
    let note='';
    if(status==='review')note=confirmed?'Recorded payments exceed the confirmed amount.':latest.suspect?'The report needs verification.':'Updated figures need a new statement.';
    else if(confirmed)note='Statement confirmed '+date(confirmed.at,{day:'numeric',month:'short',year:'numeric'})+'.';
    else if(!closed)note='Earnings appear after the monthly statement is confirmed.';
    else note=complete?'Waiting for the final campaign statement.':'Waiting for the complete month-end report.';
    return {
      key:r.key,from:r.from,to:latest.to,source:getSource(latest.source),complete,closed,stale,
      depositors:m.depositors??null,
      status,note,confirmed:confirmed?.partner??null,paid:confirmed||paid?dollars(paid):null,
      remaining:balance===null?null:dollars(balance),payments,
      snapshots:r.history.map(({to,source,metrics:a})=>({
        to,source:getSource(source),visits:a.visits,registrations:a.registrations,ftd:a.ftd,
        wager:a.wager,deposits:a.deposits,ggr:a.ggr,ngr:a.ngr,sbNgr:a.sbNgr
      }))
    }
  });
  return {owner:false,config:{id:config.id,name:config.name},demo,refreshFailed:Boolean(problem),asOf:now,rows}
}

const paths={
 lock:'M6 10h12v10H6z M8 10V7a4 4 0 0 1 8 0v3 M12 14v2',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2',
 wallet:'M20 8H5a2 2 0 0 1-.4-4L17 2v6 M3 6v12a2 2 0 0 0 2 2h15V8 M21 12h-5a2 2 0 0 0 0 4h5z',
 users:'M15 20v-1a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v1 M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4a3.5 3.5 0 0 1 0 7 M17 14c3 .3 5 2 5 6',
 visits:'M2 12S6 5 12 5s10 7 10 7-4 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 signup:'M2 20a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6 M13 7.5A4 4 0 1 1 5 7.5a4 4 0 1 1 8 0 M19 7v6 M16 10h6',
 ftd:'M3 14v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4 M12 3v12 M7 10l5 5 5-5',
 chart:'M4 19V9 M10 19V5 M16 19v-6 M22 19V3',
 coin:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M15 8h-4a2 2 0 0 0 0 4h2a2 2 0 1 1 0 4H9 M12 6v2 M12 16v2',
 trend:'M3 17l6-6 4 3 8-9 M14 5h7v7',
 casino:'M4 4h16v16H4z M8 8v.2 M16 8v.2 M12 12v.2 M8 16v.2 M16 16v.2',
 sports:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 3v4l5 4 4-1 M17 11l-2 5H9l-2-5 5-4 M7 11l-4-1 M9 16l-2 3 M15 16l2 3',
 history:'M3 11a9 9 0 1 1 3 8 M3 5v6h5 M12 7v5l4 2',
 arrow:'m6 9 6 6 6-6',
 calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2 M7 3v4 M17 3v4 M3 10h18'
};
function icon(name){return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='casino'?2.2:1.7}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`}
// Shared T1–T5 brand, embedded so offline copies make no external requests.
// The report's image policy requires an inline mark.
const brand=`<span class="logo-mark" aria-hidden="true"><svg aria-hidden="true" viewBox="0 0 128 128" fill="none" stroke="#f6b736" stroke-linejoin="round" stroke-linecap="round">
    <path d="M49 68 52 30l-5-12L64 2l17 16-5 12 3 38z" fill="#130f0e" stroke-width="3"/>
    <path d="m64 8 10 10-10 11-10-11z" fill="#db840f" stroke-width="2"/>
    <path d="m54 18 10-10v10h10l-10 11V18z" fill="#fff0a7" stroke="none"/>
    <path d="m53 39 21-6M52 51l23-7M51 62l25-7" stroke-width="6" stroke="#b36612"/>
    <path d="m53 37 21-6M52 49l23-7M51 60l25-7M51 27h26" stroke="#ffda6b" stroke-width="3"/>
    <path d="M2 98 14 67l24 7h10l5-11h22l5 11h10l24-7 12 31-8 10-18-2-18 4-18 14-18-14-18-4-18 2z" fill="#140f0e" stroke-width="4"/>
    <path d="m5 97 10-27 27 7 7-1m30 0 7 1 27-7 10 27M12 106q30-6 52 15 22-21 52-15" stroke="#ffde83" stroke-width="2.5"/>
    <path d="m28 77-16 12h10l-10 14 19-18H21zm72 0 16 12h-10l10 14-19-18h10z" fill="#ffca49" stroke-width="1"/>
    <path d="m64 69 21 21-21 22-21-22z" stroke="#130b03" stroke-width="11"/>
    <path d="m64 69 21 21-21 22-21-22z" stroke="#eda622" stroke-width="6"/>
    <path d="m64 79-16 17H31l11-13h7l23 22m-8-4 16-18h7l11 13H80L56 75" stroke="#110c06" stroke-width="9"/>
    <path d="m64 79-16 17H31l11-13h7l23 22m-8-4 16-18h7l11 13H80L56 75" stroke="#fbd26b" stroke-width="4.5"/>
    <path d="m47 86 17-17 9 9M54 102l10 10 12-12" stroke="#ffc544" stroke-width="5"/>
  </svg></span>THOR'S HALL`;
const ridge=`<svg class="ridge" aria-hidden="true" viewBox="0 0 246 165" fill="none" stroke="currentColor" stroke-width="1">
<circle cx="164" cy="79" r="45" opacity=".27"/><circle cx="164" cy="79" r="53" stroke-dasharray="1 6" opacity=".47"/>
<path d="M1 163 57 129 70 133 110 91 122 98 168 43 201 82 211 75 246 114 M12 165 67 139 77 142 110 91 111 130 168 43 140 123 188 98 168 43 212 120 246 96 M67 165 135 124 119 119 168 43 149 116 188 98 246 141M82 163 160 126 181 136 211 116 246 132" opacity=".5"/>
<path d="M168 43 170 101 177 112 208 134 246 116M168 43 152 88 164 80 165 96 171 85 185 93 183 74M115 163 158 141 190 149 228 137 246 145M28 164l49-18 7 2 26-57 9 23 M157 166l25-9 14 1 46-13" opacity=".6"/>
<path d="M112 42h10m-5-5v10 M208 27h6m-3-3v6 M75 82h6m-3-3v6 M164 8h5m-2.5-2.5v5"/></svg>`;

function chart(r){
  const h=r.snapshots,vals=h.flatMap(s=>[s.ngr,s.sbNgr]).filter(v=>v!=null).map(Number);
  if(!vals.length||h.length===1){
    const text=!h.length?'Trends appear after two reports':!vals.length?'No NGR reported for this period':
      r.complete||r.key.endsWith('-mtd')?'One report for this period':'Trends appear after two reports';
    return `<div class="nochart"><span>${icon('chart')}${text}</span></div>`;
  }
  const high=Math.max(0,...vals),low=Math.min(0,...vals);
  // Tick marks are rounded for display only. The ledger keeps its original precision.
  const approx=(high-low||3)/3,power=10**Math.floor(Math.log10(approx));
  const unit=power*([1,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*power>=approx)??10);
  let top=Math.ceil(high/unit),bottom=Math.floor(low/unit);
  if(top===bottom)top=3;
  const y=v=>+(10+119*(top-v/unit)/(top-bottom)).toFixed(2);
  const points=h.map(s=>Date.parse(s.to)),start=points[0],end=points.at(-1);
  const x=i=>+(5+528*(end===start?i/(h.length-1):(points[i]-start)/(end-start))).toFixed(2);
  const ticks=[];
  for(let j=bottom;j<=top;j++){
    const z=y(j*unit);
    const tick=(j*unit).toLocaleString('en-US',{notation:'compact',maximumSignificantDigits:3});
    ticks.push(`<line x1="5" x2="533" y1="${z}" y2="${z}" class="guide${j===0?' baseline':''}"/><text x="546" y="${z+4}">${tick}</text>`)
  }
  // Each product is drawn from its own provider column. Missing samples
  // break the line, so gaps, zeroes and negative values remain distinct.
  function series(field,title){
    const line=[],dots=[];
    let segment=[];
    function flush(){
      if(!segment.length)return;
      if(segment.length===1){
        const [u,v]=segment[0];
        dots.push('<circle class="end" cx="'+u+'" cy="'+v+'" r="3.4"/>');
      }else{
        const d='M'+segment.map(p=>p.join(',')).join(' L');
        line.push('<path d="'+d+'" class="line"/>')
      }
      segment=[]
    }
    h.forEach((s,i)=>{
      if(s[field]==null){flush();return}
      const u=x(i),v=y(Number(s[field])),last=i===h.length-1;
      segment.push([u,v]);
      const tip=esc(date(points[i]-1)+' · '+title+' '+cash(s[field]));
      if(last)dots.push(`<circle cx="${u}" cy="${v}" r="9" class="glow"/>`);
      dots.push(`<circle cx="${u}" cy="${v}" r="${last?4.8:3}" class="${last?'end':'point'}"><title>${tip}</title></circle>`)
    });flush();
    return `<g class="series ${field}">${line.join('')}${dots.join('')}</g>`
  }
  const labels=[];
  for(let i=0;i<=4;i++){
    const n=Math.round((h.length-1)*i/4);
    if(labels.includes(n))continue;
    labels.push(n);
  }
  let lastLabel=-100;
  for(const n of labels){
    if(n!==h.length-1&&(x(n)-lastLabel<80||533-x(n)<80))continue;
    const align=n===0?'start':n===h.length-1?'end':'middle';
    ticks.push(`<text x="${x(n)}" y="155" text-anchor="${align}">${date(points[n]-1)}</text>`);lastLabel=x(n);
  }
  return `<svg class="graph" viewBox="0 0 608 160" role="img" aria-label="Reported casino and sportsbook NGR in USD. Values are in report history.">
    ${ticks.join('')}${series('ngr','Casino')}${series('sbNgr','Sportsbook')}</svg>`
}
function metrics(list){
  return '<dl class="metrics">'+list.map(([mark,name,val])=>`<div><dt>${icon(mark)}${name}</dt><dd class="${val.startsWith('-')?'negative':''}">${esc(val)}</dd></div>`).join('')+'</dl>'
}
function moneyTable(r,management){
  const shown=r.confirmed;
  const checking=management&&r.key.endsWith('-mtd');
  const headline=shown!=null?cash(shown):checking||r.status==='inactive'?'Trial not started':'Pending settlement';
  const owed=r.remaining!=null&&L.cents(r.remaining)<0n;
  const caption=shown!=null?'Confirmed earnings':'Partner earnings';
  const state={inactive:'Pre-launch',confirmed:'Confirmed',paid:'Paid',pending:r.closed?'Month closed':'In progress',closed:'Settled',review:'In review',partial:'Partly paid'}[r.status];
  const paymentInfo=shown!=null||r.paid!=null?`
    <dl class="settlement">
      <div><dt>Paid to date</dt><dd>${cash(r.paid)}</dd></div>
      <div><dt>${owed?'Overpaid':'Balance due'}</dt><dd class="${owed?'negative':''}">${owed?cash(String(r.remaining).slice(1)):cash(r.remaining)}</dd></div>
    </dl>`:`<div class="awaiting">${icon('calendar')}Monthly statement<span>${date(r.from,{month:'long',year:'numeric'})}</span></div>`;
  return `<section class="panel earnings">
    ${ridge}<div class="interior"><div class="row"><h2>${icon('wallet')}${caption}</h2>${checking?'':`<span class="chip ${r.status}">${state}</span>`}</div>
    <div class="big${shown==null?' waiting':''}">${headline}</div>
    <p class="explain">${esc(r.note)}</p></div>
    ${checking?`<a class="awaiting trial-link" href="#trial">${icon('calendar')}Set trial dates ${icon('arrow')}</a>`:paymentInfo}</section>`
}
function reportHistory(r){
  if(r.checkedAt)return `<div class="history panel nohistory">${icon('clock')}Last checked<span>${date(r.checkedAt,{day:'numeric',month:'short',year:'numeric'})} · ${formatTime(r.checkedAt)} UTC</span></div>`;
  if(!r.snapshots.length)return `<div class="history panel nohistory">${icon('history')}Report history<span>No reports yet</span></div>`;
  const records=r.snapshots.slice().reverse().map(s=>{
    const close=Date.parse(s.to),atMidnight=s.to.endsWith('T00:00:00.000Z');
    return `<tr><td>${date(close-1)} <span>${atMidnight?'Close':formatTime(s.to)}</span></td><td>${esc(s.source)}</td><td>${num(s.visits)}</td><td>${num(s.registrations)}</td><td>${num(s.ftd)}</td>${[s.ggr,s.ngr,s.sbNgr].map(v=>`<td class="${Number(v)<0?'negative':''}">${cash(v)}</td>`).join('')}</tr>`
  });
  return `<details class="history panel" id="history-${esc(r.key)}"><summary>${icon('history')}Report history<span>${records.length} update${records.length===1?'':'s'}</span>${icon('arrow')}</summary>
    <div class="tablewrap" tabindex="0" aria-label="Snapshot totals"><table><thead><tr><th>Through (UTC)</th><th>Source</th><th>Visits</th><th>Registrations</th><th>FTDs</th><th>GGR</th><th>Casino NGR</th><th>Sportsbook NGR</th></tr></thead><tbody>${records.join('')}</tbody></table></div>
    <p>Figures are cumulative. Each six-hour window keeps the latest automatic reading. Manual and closing reports are kept separately.</p>
  </details>`
}
// A display row never enters the reporting ledger. Missing fields stay null
// until a source supplies a value, including an explicit numeric zero.
function emptyPeriod(data,period=data.awaiting){
  const at=data.asOf||L.iso(Date.now()), inactive=data.offline||period?.key?.endsWith('-mtd');
  return {key:period?.key||at.slice(0,7)+'-overview',from:period?.from||at,to:period?.to||at,
    depositors:null,snapshots:[],payments:[],checkedAt:period?.checkedAt,
    source:period?.checkedAt?'Rainbet API · No totals yet':data.offline?'Reporting inactive':'No API report yet',
    status:inactive?'inactive':'pending',closed:period&&Date.parse(at)>=L.bounds(period.from.slice(0,7))[1],
    note:inactive?'Pre-launch figures are excluded from the trial settlement.':'Earnings are confirmed after the monthly statement is reviewed.',
    confirmed:null,paid:null,remaining:null};
}
function renderPeriod(r,rows,config,demo,showCampaignId,management){
  const m=r.snapshots.at(-1)??{};
  const ago=Date.parse(r.to)-1;
  const dates=r.key.endsWith('-overview')?date(r.to,{day:'numeric',month:'short',year:'numeric'}):
    date(r.from)+' – '+date(ago,{day:'numeric',month:'short',year:'numeric'});
  const endTime=r.to.endsWith('T00:00:00.000Z')?'':', '+formatTime(r.to);
  const labelSource=r.source+(r.complete?' · Closed period':'');
  const tabs=[...rows].reverse().map(other=>`<a href="#p-${esc(other.key)}"${r.key===other.key?' aria-current="page"':''}>${esc(label(other))}</a>`);
  const periods=rows.length===1?`<div class="period-label">${icon('calendar')}${esc(label(r))}</div>`:
    rows.length>4?`<details class="months" id="nav-${esc(r.key)}"><summary>${icon('calendar')}${esc(label(r))}${icon('arrow')}</summary><nav aria-label="All periods">${tabs.reverse().join('')}</nav></details>`:`<nav class="tabs" aria-label="Report period">${tabs.join('')}</nav>`;
  const badge=demo?'<span>Sample campaign</span>':showCampaignId?'<span>Campaign '+esc(config.id)+'</span>':'';
  const heading=management?`<div class="period-tools">${periods}<div class="stamp">${icon('clock')}${dates}${endTime} UTC <i>·</i> ${esc(labelSource)}</div></div>`:
    `<div class="heading"><div><div class="identity"><h1>${esc(config.name)}</h1>${badge}</div>
      <div class="stamp">${icon('clock')}${dates}${endTime} UTC <i>·</i> ${esc(labelSource)}</div></div>${periods}</div>`;
  return `<article class="period" id="p-${esc(r.key)}">
    ${heading}
    ${r.stale?'<div class="alert">This is a partial report. Newer figures are unavailable.</div>':''}
    <div class="hero">${moneyTable(r,management)}
    <section class="panel trend">
      <div class="row"><h2>${icon('trend')}Net gaming revenue</h2><span class="unit">${r.snapshots.length&&r.confirmed==null?'Provisional · ':''}USD</span></div>
      <dl class="products">
        <div><dt class="ngr">Casino NGR</dt><dd class="${Number(m.ngr)<0?'negative':''}">${cash(m.ngr)}</dd></div>
        <div><dt class="sbNgr">Sportsbook NGR</dt><dd class="${Number(m.sbNgr)<0?'negative':''}">${cash(m.sbNgr)}</dd></div>
      </dl>
      ${chart(r)}
    </section></div>
    <section class="stripe activity"><h2>Player activity</h2>${metrics([
      ['visits','Tracked visits',num(m.visits)],
      ['signup','Registrations',num(m.registrations)],['ftd','First deposits',num(m.ftd)],
      ['users','Depositing players',num(r.depositors)]
    ])}</section>
    <section class="stripe volume"><h2>Revenue &amp; volume <small>USD</small></h2>${metrics([
      ['wallet','Deposits',cash(m.deposits)],['chart','Wagered',cash(m.wager)],['coin','Gross revenue (GGR)',cash(m.ggr)]
    ])}</section>
    ${r.payments.length?`<div class="paymentlog">${r.payments.map(p=>`<div>Payment recorded ${date(p.at,{day:'numeric',month:'short',year:'numeric'})} <strong>${cash(p.amount)}</strong></div>`).join('')}</div>`:''}
    ${reportHistory(r)}
    <footer><span>${demo?'Illustrative figures only. ':''}A dash means the figure is unavailable. Zero is a reported value.</span><span>All times in UTC</span></footer>
  </article>`
}
function renderPeriods(data,{showCampaignId=false,management=false}={}){
  const rows=[...data.rows,...(data.emptyPeriods||[]).map(p=>emptyPeriod(data,p))].sort((a,b)=>b.from.localeCompare(a.from));
  if(data.awaiting||!rows.length)rows.unshift(emptyPeriod(data));
  return [...rows].reverse().map(r=>renderPeriod(r,rows,data.config,data.demo,showCampaignId&&!management,management)).join('');
}
function render(data,{snapshot=false,showCampaignId=false,signOut=''}={}){
  const {demo,refreshFailed}=data;
  return `<header><div class="wrap bar"><div class="logo">${brand}</div>
    <div class="descriptor">${snapshot?'Campaign snapshot':TITLE}</div>
    <div class="access">${demo?'<span class="sample">Demo data</span>':''}${signOut&&!snapshot?`<div class="exit">${signOut}</div>`:''}</div>
  </div></header>
  <main class="wrap">${refreshFailed?`<div class="alert">${data.rows.length?'A report update failed. Check the dates on the saved figures.':'The latest report is unavailable. No figures have been verified yet.'}</div>`:''}
    ${renderPeriods(data,{showCampaignId:showCampaignId&&!snapshot})}
  </main>`
}
function prelaunch(now,campaign){
  return {...publicData({config:campaign,mode:'Offline',rows:[],now:L.iso(now)}),offline:true};
}
// Exports use only the partner projection. No live URLs, forms or credentials.
function snapshotPage(data,campaign){
  L.check(data.config?.id===campaign.id&&data.config.name===campaign.name&&!data.demo&&!data.owner&&
    (!data.offline||(!data.rows.length&&!data.awaiting))&&
    data.rows.every(r=>r.source==='Rainbet API'&&r.snapshots.length>0&&
      r.snapshots.every(s=>s.source==='Rainbet API')),'Invalid campaign snapshot.');
  const body=render(data,{snapshot:true});
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="robots" content="noindex,nofollow,noarchive"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>SoccerMatchToday · Thor’s Hall</title><style>${css}</style></head><body>${body}</body></html>\n`;
}
function standalone(data){
  L.check(data.demo&&data.rows.every(r=>r.snapshots.every(s=>s.source==='Sample data')),'Only sample data can be packaged as a preview.');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>SoccerMatchToday · Thor’s Hall · Sample report</title><style>${css}</style></head><body>${render(data)}</body></html>\n`
}
module.exports={publicData,render,standalone,esc,brand,prelaunch,snapshotPage,renderPeriods,icon,cash};

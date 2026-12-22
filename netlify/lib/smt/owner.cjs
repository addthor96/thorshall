'use strict';
// Rendered only after site.handle has verified the admin session.
const {ORIGIN,PATH,ADMIN}=require('./config.cjs');
const {renderPeriods,brand,icon,esc,cash}=require('./report.cjs');
const {issueText}=require('./transport.cjs');
const L=require('./ledger.cjs');
const day=86400000;
const date=v=>new Date(v).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const time=v=>date(v)+' · '+L.iso(v).slice(11,16)+' UTC';
const mark=path=>`<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const glyph={
  banner:mark('M3 4h18v16H3z M3 16l5-5 4 4 3-3 6 6 M16 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0'),
  monitor:mark('M2 4h20v13H2z M8 21h8 M12 17v4'),
  phone:mark('M6 2h12v20H6z M11 19h2'),
  back:mark('M20 12H4m7-7-7 7 7 7'),
  exit:mark('M10 4H4v16h6 M9 12h12m-5-5 5 5-5 5'),
  external:mark('M14 4h6v6m0-6L10 14M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4'),
  refresh:mark('M20 10a8.2 8.2 0 0 0-14-4L3 9m0-5v5h5M4 14a8.2 8.2 0 0 0 14 4l3-3m0 5v-5h-5'),
  overview:mark('M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'),
  statement:mark('M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h6'),
  pulse:mark('M2 12h5l3-8 4 16 3-8h5')
};
const tag=(text,good=false)=>`<span class="state${good?' good':''}">${esc(text)}</span>`;
const line=(title,content)=>`<div><dt>${title}</dt><dd>${content}</dd></div>`;
const card=(heading,content)=>`<section class="panel editor"><h2>${heading}</h2>${content}</section>`;

function accessPanel({cfg,version,form,now}){
  const active=Boolean(cfg.digest), pending=cfg.invite?.expires>now;
  const button=(action,text,kind='')=>`${form(action)}${version}<button class="${kind}">${text}</button></form>`;
  const invite=button('invite',pending?'Replace setup link':'Create setup link','primary');
  const cancel=pending?button('cancel-invite','Cancel link'):'';
  const issue=button('issue',active?'Rotate viewer password':'Create viewer password');
  const revoke=button('revoke','Revoke viewer access','danger');
  return card(`${icon('lock')}Partner access ${tag(active?'Active':pending?'Pending':'Off',active)}`,`
    <p>Let SoccerMatchToday choose a password for read-only access to this campaign.</p>
    ${pending?`<div class="address"><span>Setup link pending</span>Expires ${time(cfg.invite.expires)}
      <p>Replacing the link immediately cancels the previous one.</p></div>`:''}
    ${active?'<p>The current password works until the new one is set. Changing the password signs out all viewers.</p>':''}
    <div class="tools invite-tools">${invite}${cancel}</div>
    ${active||pending?`<details class="manage"><summary>Manage access ${icon('arrow')}</summary>
      <p>Generating a password or revoking access signs out all viewers and cancels any setup link.</p>
      <div class="tools">${issue}${active?revoke:''}</div></details>`:
      `<div class="manual-option"><p>Prefer to generate a password yourself?</p>${issue}</div>`}`)
  +card('Sharing the dashboard',`<ol>
    <li>Copy the setup link when it appears. It’s shown only once.</li>
    <li>Send it privately to SoccerMatchToday. It expires after 24 hours or when they save a password.</li>
    <li>They sign in at the address below. Sessions last four hours.</li></ol>
    <div class="address"><span>Regular sign-in</span><a href="${PATH}">${ORIGIN+PATH} ${glyph.external}</a></div>`);
}

function trialPanel({cfg,version,form,today,start,locked}){
  const end=start+30*day;
  return card(`${icon('calendar')}Trial dates &amp; renewal`,`
    <p>${locked?'The start date is locked because the trial has begun.':'The start date locks at midnight UTC on the first day. Leave it blank to stay in pre-launch.'}</p>
    ${form('settings')}${version}
      <label>Trial start (UTC)<input name="start" type="date" min="${locked?esc(cfg.start):today}" value="${esc(cfg.start)}" ${locked?'readonly':''}></label>
      <label class="tick"><input type="checkbox" name="renew" value="yes" ${cfg.renew?'checked':''}>Continue after 30 days at 50%</label>
      <button class="primary">Save settings</button></form>`)
  +card('Partner share',`<p>Shares apply to confirmed affiliate commission.</p>
    <dl class="facts">${line('First 30 days','100%')}${line('Last trial day',cfg.start?date(end-day):'Unscheduled')}
    ${line('Renewal',cfg.renew?'50% from '+date(end):'Off')}</dl>
    <p>These dates control reporting. SoccerMatchToday manages ad placement and geographic restrictions.</p>`);
}

function dataPanel({db,form,hidden,view,canSync,minMonth,maxMonth,failed,now}){
  const row=view.rows[0],empty=view.emptyPeriods?.[0];
  const noTotals=empty&&!view.awaiting&&(!row||empty.from>row.from);
  const last=noTotals||view.awaiting?null:row?.snapshots.at(-1);
  const auto=db?.attempts[maxMonth]?.scheduled;
  const running=canSync&&L.plan(db.config,maxMonth).some(p=>Date.parse(p.from)<now&&now<Date.parse(p.end));
  const delayed=running&&auto&&now-auto.time>15*60000;
  const schedule=running?'Every 5 minutes':'Period closed';
  const result=auto?time(auto.time)+(!auto.ok?' · Failed':delayed?' · Delayed':''):'Awaiting first check';
  const state=value=>noTotals?'No data':!last?'Unchecked':value==null?tag('Missing'):tag('Available',true);
  const issues=failed.map(([month,attempt])=>`<p><strong>${esc(month)} · ${time(attempt.time)}</strong><br>${esc(issueText(attempt.issue))}</p>`).join('');
  return card(`${glyph.pulse}Latest API report`,`
    ${issues}
    ${noTotals?`<p><strong>Rainbet API responded</strong> · ${time(empty.checkedAt)}</p>
      <p>No totals yet for this period. Figures will appear when Rainbet reports them.</p>`:
      `<p>${last?'Figures through '+time(row.to)+'. Zero counts as a reported value.':'No verified report available yet.'}</p>`}
    <dl class="facts">${canSync?line('Automatic refresh',schedule)+line('Last automatic check',result):''}
    ${line('Tracked visits',last?.visits==null?state(null):String(last.visits))}
    ${line('Casino NGR',state(last?.ngr))}${line('Sportsbook NGR',state(last?.sbNgr))}
    ${line('Depositing players',state(row?.depositors))}</dl>`)
  +card(`${glyph.refresh}Refresh a month`,!db?'<p>The reporting token is unavailable. Check the server configuration.</p>':
    !canSync?'<p>Reports will be available once the trial starts.</p>':`
    <p>${db.config.checking?'Only the current month is available before launch. These figures are excluded from settlement.':'Reports refresh automatically. Select a month to check it again.'}</p>
    ${form('sync')}${hidden('fromChecks','1')}<label>Report month (UTC)<input type="month" name="month" min="${minMonth}" max="${maxMonth}" value="${maxMonth}" ${minMonth===maxMonth?'readonly':''} required></label>
    <button class="primary">Refresh month</button></form>`);
}

function statementPanel({cfg,db,now,form,hidden}){
  if(!cfg.start||!db)return card(`${glyph.statement}Monthly statements &amp; payments`,
    !cfg.start?'<p>Statements appear here once the trial starts. Pre-launch figures are excluded.</p><a class="action" href="#trial">Set trial dates</a>':
    '<p>Reporting is unavailable. Check the connection before confirming a statement.</p>');
  const {rows}=L.view(db,true);
  const items=rows.map(r=>{
    const last=r.history.at(-1);
    const closed=now>=Date.parse(r.monthEnd)&&last.to===r.end&&db.attempts[r.month]?.ok;
    const shared=hidden('revision',db.revision)+hidden('key',r.key);
    const balance=r.confirmed?L.cents(r.remaining):null;
    const label=r.confirmed?(balance<0n?'Review balance':balance===0n?'Settled':'Payment due'):closed?'Ready to confirm':now<Date.parse(r.monthEnd)?'Month open':'Refresh needed';
    const inputs=title=>`<div class="input-pair"><label>${title} (USD)<input name="amount" inputmode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" required></label>
      <label>Unique reference<input name="ref" minlength="2" maxlength="64" required autocomplete="off"></label></div>`;
    const settle=`${form('settle')}${shared}${r.confirmed?hidden('replaces',r.confirmed.ref):''}${inputs('Final affiliate commission')}
      <label class="tick"><input type="checkbox" name="verified" value="yes" required>I checked this allocation against the final statement.</label>
      <button>${r.confirmed?'Correct statement':'Confirm statement'}</button></form>`;
    const pay=`${form('pay')}${shared}${inputs('Amount already sent')}
      <label class="tick"><input type="checkbox" name="verified" value="yes" required>I verified the completed transfer.</label>
      <button class="primary">Record payment</button></form>`;
    return `<details class="bill" data-period="${esc(r.key)}"><summary><span>${date(r.from)} – ${date(Date.parse(r.end)-1)}<small>${r.share===100?'Trial':'Renewal'} · ${r.share}% partner share</small></span>
        ${tag(label,balance===0n||label==='Ready to confirm')}${icon('arrow')}</summary>
      <div class="bill-body"><p>Last checked ${time(r.checked)}</p>
      ${last.metrics.depositors===null?'<p>Confirm the missing depositing player count before sharing.</p>':''}
      ${r.confirmed?`<dl class="facts">${line('Statement',esc(r.confirmed.ref))}${line('Commission',cash(r.confirmed.amount))}
        ${line('Partner share',cash(r.confirmed.partner))}${line('Balance',cash(r.remaining))}</dl>`:''}
      ${r.payments.map(p=>`<p>Recorded payment · ${esc(p.ref)} · ${cash(p.amount)}</p>`).join('')}
      ${!closed?(now<Date.parse(r.monthEnd)?`<p>Confirm after the billing month closes on ${date(r.monthEnd)} UTC and the full report is available.</p>`:
        '<p><a href="#checks">Refresh this month</a> to get a complete report before confirming.</p>'):
        !r.confirmed?settle:`${balance>0n?pay:''}<details class="manage"><summary>Correct this statement ${icon('arrow')}</summary>${settle}</details>`}
      </div></details>`;
  });
  return card(`${glyph.statement}Monthly statements &amp; payments`,`
    <p>Allocate the confirmed commission separately for each period. Recording a payment here never transfers funds.</p>
    ${items.join('')||'<p>No trial reports yet.</p>'}`);
}

function bannerPanel(banner,hidden){
  if(banner?.unavailable)return card('Banner preview','<p>Could not load the saved artwork. Please reload this page.</p>');
  const fields=`<form class="artwork-form" action="${ADMIN}" method="post" enctype="multipart/form-data">
    ${hidden('action','banner')}${hidden('version',banner?.version||0)}
    <label>Campaign link<input type="url" name="destination" autocomplete="off" required></label>
    <div class="input-pair">
      <label>Desktop · 728 × 90<input type="file" name="desktop" accept="image/png,image/webp" required></label>
      <label>Mobile · 320 × 100<input type="file" name="mobile" accept="image/png,image/webp" required></label>
    </div>
    <p>Use PNG or standard lossy WebP at 1× or 2× size, up to 256 KB per image.</p>
    <button class="primary">${banner?'Replace private preview':'Save private preview'}</button>
  </form>`;
  if(!banner)return card(`${glyph.banner}Banner preview ${tag('Admin only')}`,
    '<p>Save both images and the direct Rainbet campaign link here for private testing.</p>'+fields);
  const sample=(key,title,w,h)=>`<figure class="panel ad-proof">
    <figcaption>${glyph[key==='desktop'?'monitor':'phone']}${title}<span>${w} × ${h}</span></figcaption>
    <div class="ad-stage"><a href="${esc(banner.url)}" target="_blank" rel="sponsored nofollow noopener" referrerpolicy="origin"
       aria-label="Open the ${key} Rainbet campaign in a new tab">
      <img width="${w}" height="${h}" src="${banner[key]}" alt="Rainbet football betting. View odds. 18+. Gamble responsibly. Affiliate ad by Thor’s Hall.">
    </a></div>
  </figure>`;
  return `<div class="proof-intro"><h2>Banner preview ${tag('Admin only')}</h2>
    <p>Each image opens the live campaign in a new tab. Rainbet may count a test click as a visit.</p></div>
    ${sample('desktop','Desktop',728,90)}${sample('mobile','Mobile',320,100)}
    <div class="proof-bottom"><a class="check-link" href="#checks">${glyph.pulse}Check tracked visits ${icon('arrow')}</a>
    <details class="panel editor change-art"><summary>Replace banner ${icon('arrow')}</summary>${fields}</details></div>`;
}

function renderOwner({cfg,view,db,now,form,hidden,banner}){
  const today=L.iso(now).slice(0,10),start=Date.parse(cfg.start);
  const locked=Boolean(cfg.start&&cfg.start<=today);
  const ended=locked&&now>=start+30*day;
  const status=!cfg.start?'Pre-launch':!locked?'Scheduled':!ended?'Trial active':cfg.renew?'Renewed':'Trial ended';
  const minMonth=cfg.start?cfg.start.slice(0,7):today.slice(0,7);
  const maxMonth=ended&&!cfg.renew?L.iso(start+30*day-1).slice(0,7):today.slice(0,7);
  const canSync=db&&L.plan(db.config,maxMonth).some(p=>Date.parse(p.from)<now);
  const failed=Object.entries(db?.attempts||{}).filter(([m,a])=>!a.ok&&(cfg.start||m===maxMonth)).sort((a,b)=>b[1].time-a[1].time);
  const alert=!db?'Reporting token unavailable. Check the server configuration.':
    failed.length?'Could not refresh '+failed.map(([m])=>esc(m)).join(', ')+'. The last saved figures are shown when available.':'';
  const ctx={cfg,view,db,now,form,hidden,today,start,locked,canSync,minMonth,maxMonth,failed,version:hidden('version',cfg.version)};
  const links=[['overview',glyph.overview,'Overview'],['access',icon('lock'),'Partner access','Access'],['trial',icon('calendar'),'Trial &amp; renewal','Trial'],
    ['statements',glyph.statement,'Statements'],['checks',glyph.pulse,'Data checks','Checks'],['banner',glyph.banner,'Banner']];
  const content=(key,html)=>`<section class="pane" id="${key}" tabindex="-1" aria-labelledby="jump-${key}">${html}</section>`;
  return `<header><div class="wrap bar"><div class="logo">${brand}</div><span class="descriptor">T7 · Campaign admin</span>
    <nav class="access" aria-label="Admin navigation"><a href="${ADMIN.slice(0,-5)}">${glyph.back}Admin</a>
      <a href="/.netlify/functions/stats-session?logout=1">${glyph.exit}Sign out</a></nav></div></header>
    <main class="wrap workspace">
      <div class="campaign"><div class="name"><h1>${esc(view.config.name)}</h1>${tag(status,locked&&(!ended||cfg.renew))}</div>
        <div class="tools"><a class="action" href="${PATH}">${glyph.external}Partner view</a>
        ${view.rows.length?form('snapshot')+`<button title="Download partner snapshot" aria-label="Download partner snapshot">${icon('ftd')}Export</button></form>`:''}
        ${canSync?form('sync')+hidden('month',maxMonth)+`<button class="primary" title="Refresh ${maxMonth}">${glyph.refresh}${maxMonth===minMonth?'Refresh':'Refresh latest'}</button></form>`:''}</div>
      </div>
      <nav class="sections" aria-label="Campaign sections">${links.map(([id,symbol,name,short])=>`<a href="#${id}" id="jump-${id}" aria-label="${name}">${symbol}${short?`<span class="wide">${name}</span><span class="small">${short}</span>`:name}</a>`).join('')}</nav>
      ${alert?`<div class="alert" role="alert">${alert} <a href="#checks">Data checks</a></div>`:''}
      ${content('overview',renderPeriods(view,{management:true}))}
      ${content('access',accessPanel(ctx))}
      ${content('trial',trialPanel(ctx))}
      ${content('statements',statementPanel(ctx))}
      ${content('checks',dataPanel(ctx))}
      ${content('banner',bannerPanel(banner,hidden))}
    </main>`;
}
module.exports={renderOwner};

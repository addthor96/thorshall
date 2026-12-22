'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {pages, render, homeIdentity} = require('../netlify/lib/render-hall.cjs');
const {standings, renderRewards, renderStandings} = require('../netlify/lib/hall-rewards.cjs');
const read = name => fs.readFileSync(path.join(__dirname,'..',name), 'utf8');
test('hunt and vault artwork load by default, while the old art and shoreline trial are opt-in',()=>{
  const styles=read('assets/hall-preview.css');
  assert.doesNotMatch(styles,/#hunt-view\s*>\s*h1|--archive-height|\.viewer-shell/);
  assert.match(read('hunt-view.js'),/<h1 class="sr-only">Hunt archive<\/h1>/);
  for(const [page, selector, art] of [
    ['leaderboard.html','#hall-ranking','hall-vault.jpg'],
    ['bonus-hunt.html','.hunt-gallery-page','hall-trail.jpg']
  ]){
    assert.match(read(page),/<link rel="stylesheet" href="\/assets\/hall-preview\.css\?v=/);
    const start=styles.indexOf('html:not([data-hall-preview="0"]) '+selector+'::before {');
    assert.ok(start>=0,page);
    assert.ok(styles.slice(start,styles.indexOf('}',start)).includes('/img/'+art),art);
    assert.ok(fs.statSync(path.join(__dirname,'..','img',art)).size>0);
  }
  assert.doesNotMatch(read('index.html'),/hall-preview\.css/);
  for (const page of ['index.html','leaderboard.html','bonus-hunt.html']) {
    const flag = read(page).match(/<script>([^<]*dataset\.hallPreview[^<]*)<\/script>/)?.[1];
    assert.ok(flag,page);
    for(const search of ['', '?preview=0', '?preview=1','?preview=other','?twitch=connected']) {
      const dataset={};
      vm.runInNewContext(flag,{URLSearchParams,location:{search},document:{documentElement:{dataset}}});
      const on = search==='?preview=1';
      const classic=page!=='index.html' && search==='?preview=0';
      assert.equal(dataset.hallPreview,on?'1':classic?'0':undefined);
      const paths=['/','/leaderboard','/bonus-hunt','/contact','/.netlify/functions/hunt-twitch?action=login'];
      const links=paths.map(href=>({href,getAttribute(){return this.href}}));
      const stub={addEventListener(){},querySelectorAll(sel){return sel.includes('#th-links')?links:[]},
        setAttribute(){},querySelector(){return {...stub}}};
      vm.runInNewContext(read('assets/hall-nav.js'),{location:new URL('https://thorshall.gg/'+search),
        document:{...stub,documentElement:{dataset},hidden:true,getElementById:id=>id==='th-head'?stub:null},
        window:{...stub},history:{replaceState(){}},URL,URLSearchParams});
      assert.deepEqual(links.map(l=>l.href),paths.map((p,i)=>on&&i<3?p+'?preview=1':p));
    }
  }
});
test('bonus hunts start Twitch confirmation before predictions clear the callback marker',()=>{
  const page=read('bonus-hunt.html');
  const scripts=Array.from(page.matchAll(/<script\b[^>]*\bsrc="\/([^"?]+)[^"]*"[^>]*>/g));
  const location=new URL('https://thorshall.gg/bonus-hunt?twitch=connected#hunt=last_2');
  const history={replaceState(_state,_title,url){location.href=new URL(url,location).href;}};
  const nodes=new Map();
  const node={
    addEventListener(){},querySelectorAll(){return [];},
    setAttribute(name,value){this[name]=value;},
    querySelector(selector){
      if(!nodes.has(selector))nodes.set(selector,{...node});
      return nodes.get(selector);
    }
  };
  // Keep network polling paused while the two real startup scripts share one URL.
  const context=vm.createContext({URL,URLSearchParams,location,history,
    document:{...node,hidden:true,getElementById:id=>id==='th-head'?node:null},
    window:{...node,history}});
  for(const [tag,file] of scripts){
    if(!['assets/hall-nav.js','hunt-predictions.js'].includes(file))continue;
    assert.match(tag,/\bdefer\b/);
    assert.doesNotMatch(tag,/\basync\b/);
    vm.runInContext(read(file),context,{filename:file});
  }
  assert.equal(node.querySelector('#th-login')['aria-busy'],'true');
  assert.equal(location.href,'https://thorshall.gg/bonus-hunt#hunt=last_2');
});
test('the live sitemap advertises exactly the public canonical pages and their share previews',()=>{
  const origin='https://thorshall.gg';
  assert.ok(read('robots.txt').includes('Sitemap: '+origin+'/sitemap.xml'));
  const urls=Array.from(read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g),m=>m[1]);
  const paths=['/','/info','/contact','/privacy','/affiliate-disclosure'];
  assert.deepEqual(urls.sort(),paths.map(p=>origin+p).sort());
  const routes=read('_redirects').split(/\r?\n/).map(s=>s.trim());
  for(const p of paths){
    const file=p==='/'?'index.html':p.slice(1)+'.html';
    const html=read(file);
    assert.ok(routes.includes('/'+file+' '+p+' 301!'),file);
    assert.deepEqual(html.match(/<h1\b/gi)?.length,1,file);
    assert.match(html,/<meta name="robots" content="index,follow/);
    assert.ok(html.includes('rel="canonical" href="'+origin+p+'"'));
    assert.ok(html.includes('property="og:url" content="'+origin+p+'"'));
    assert.ok(html.includes('property="og:image" content="'+origin+'/img/hall-hammer.png"'));
    for(const m of html.matchAll(/(?:href|src)="(\/[^"?#]*)[^"]*"/g)){
      const target=m[1].slice(1);
      if(!target||target.startsWith('.netlify/functions/'))continue;
      assert.ok([target,target+'.html'].some(f=>fs.existsSync(path.join(__dirname,'..',f))),file+' '+target);
    }
  }
  for(const file of ['404','contact-thanks','leaderboard','bonus-hunt']){
    assert.match(read(file+'.html'),/<meta\b[^>]*content="noindex/);
  }
});
test('both homepage links redirect once with the right attribution even if the tracker fails',async()=>{
  const script=read('join.html').split('<script>').at(-1).split('</script>')[0];
  for(const src of ['home-title','home-cta']){
    const link=read('index.html').match(new RegExp('href="(/join\\?src='+src+'&amp;campaign=thorshall)"'))[1];
    const submitted=[],redirects=[],timers=[];
    const button={addEventListener(_,fn){this.press=fn}};
    const location={search:new URL(link.replace('&amp;','&'),'https://thorshall.gg').search,replace:url=>redirects.push(url)};
    vm.runInNewContext(script,{URLSearchParams,location,
      document:{getElementById:id=>id==='continueButton'?button:{}},
      fetch:async(url,options)=>{submitted.push(new URLSearchParams(options.body));throw Error('offline')},
      setTimeout:fn=>timers.push(fn),clearTimeout(){}});
    await Promise.all([button.press({preventDefault(){}}),timers[0]()]);
    assert.equal(submitted.length,1);
    assert.equal(submitted[0].get('source'),src);
    assert.equal(submitted[0].get('campaign'),'thorshall');
    assert.deepEqual(redirects,[button.href]);
    assert.equal(new URL(button.href).href,'https://rainbet.com/?r=thorshall');
  }
});
test('partnership branding is reversible and explicitly selected at build time',()=>{
  const a=homeIdentity(read('index.html'),false);
  const b=homeIdentity(a,true);
  assert.match(b,/aria-label="Thor × Rainbet"/);
  assert.equal(homeIdentity(b,false),a);
  assert.ok(!a.includes('class="th-duo"'));
});
test('partner title and Join Rainbet track distinct sources under the same campaign',()=>{
  const home=homeIdentity(read('index.html'),true);
  const heading=home.match(/<h1\b[^>]*id="hall-title"[^>]*>[^]*?<\/h1>/)?.[0]||'';
  const titleHref=heading.match(/<a\b[^>]*href="([^"]+)"/)?.[1];
  const primary=home.match(/<a\b[^>]*class="[^"]*\bth-primary\b[^"]*"[^>]*>[^]*?<\/a>/)?.[0]||'';
  assert.equal(titleHref,'/join?src=home-title&amp;campaign=thorshall');
  assert.match(primary,/Join Rainbet/i);
  assert.equal(primary.match(/href="([^"]+)"/)?.[1],'/join?src=home-cta&amp;campaign=thorshall');
  assert.match(read('join.html'),/thorshall:\s*['"]https:\/\/rainbet\.com\/?\?r=thorshall['"]/);
});
test('home keeps the fjord, a short giveaway label and the Twitch link below rewards',()=>{
  const home=read('index.html');
  assert.match(home,/Total given away/i);
  assert.doesNotMatch(home,/Partnership preview|Given away to the community|Community rewards/i);
  assert.ok(home.includes('/img/thors-hall-fjord.webp'));
  assert.doesNotMatch(home.split('<!--hall:footer-->')[0], /th-affiliate|18\+|Affiliate link/i);
  assert.match(home, /class="th-landscape" aria-hidden="true"/);
  assert.match(read('assets/hall-home.css'), /prefers-reduced-motion:no-preference/);
  assert.ok(home.includes('<!--rewards-->'));
  assert.ok(home.indexOf('Watch on Twitch')>home.indexOf('<!--rewards-->'));
});
test('the compact Twitch profile requires a Rainbet username and ID',()=>{
  const js = read('assets/hall-profile.js');
  assert.match(js,/Twitch &middot; <bdi>.*?<\/bdi> &middot; Rainbet/);
  assert.match(js,/textContent = '@' \+ result\.login/);
  for (const field of ['rainbetName','rainbetId']) {
    assert.match(js,new RegExp('<input name="'+field+'"[^>]* required'));
  }
  assert.doesNotMatch(js,/\(optional\)|ready to make predictions|hp-privacy|Only you and the Hall admin/);
  assert.doesNotMatch(read('privacy.html'),/Rainbet ID is optional/);
});
test('public pages have the current accessible shared header and footer', () => {
  for(const page of pages) {
    const s = read(page+'.html');
    assert.equal(s,render(s,page),page+' needs node netlify/lib/render-hall.cjs');
    for(const id of ['th-head','th-foot','th-links','th-channel','th-login','th-account','th-user-name','th-user-id','th-admin','th-logout','th-social']) {
      assert.equal(s.split('id="'+id+'"').length,2,page+' '+id);
    }
    assert.equal(s.split('/assets/hall-nav.js').length,2);
    assert.equal(s.split('/assets/hall-nav.css').length,2);
    assert.match(s, /<a href="\/contact"/);
    assert.doesNotMatch(s, /href="\/(creators|managers)"/);
    assert.ok(s.includes("/assets/hall-profile.js"));
    assert.match(s,/<a id="th-channel" data-status="unknown"/);
    assert.doesNotMatch(s,/id="th-toggle"/);
    const nav=s.split('id="th-links"')[1].split('</nav>')[0];
    assert.deepEqual([...nav.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),['/','/leaderboard','/bonus-hunt','/contact']);
    const login=s.split('id="th-login"')[1].split('</a>')[0];
    assert.match(login,/<svg .*?aria-hidden="true".*?<\/svg><span>(Sign in with Twitch|Skrá inn með Twitch)<\/span>/);
    const social=s.split('id="th-social">')[1].split('</nav>')[0];
    for (const label of ['Twitch','YouTube','Instagram']) assert.ok(social.includes('aria-label="'+label+'"'));
  }
});
test('partner pages, overlays, redirects, game canvases and dashboards stay independent', () => {
  for(const p of pages) assert.doesNotMatch(p, /^(t\d+|.*-stats\d+|partners|sharma|arshan|ayush|piyush|radhika|mithra|techsslaash|ecessorios-business|tilraun.*|.*dashboard.*|admin|train|training|card|join|bonus-hunt-overlay)$/i);
  assert.doesNotMatch(read('bonus-hunt-overlay.html'),/hall-nav/);
});
test('forms and prediction and guide entry points remain present', () => {
  for(const [p,id] of [['contact','site-contact']]){
    const form=read(p+'.html').match(/<form\b[^>]+>/i)?.[0]||'';
    assert.ok(form.includes('name="'+id+'"') && form.includes('data-netlify="true"'),p);
  }
  assert.match(read('bonus-hunt.html'),/hunt-predictions\.js/);
  const html=read('info.html');
  for(const key of ['deposit','withdraw']) assert.ok(html.includes('data-wallet-video="'+key+'"'));
  assert.doesNotMatch(html,/guideGrid|hall-guides\.js|href="\/(rainbet-|best-|guide")/);
  assert.match(read('contact.html'),/Creator or manager partnership/);
  for(const p of ['creators','managers','work-with-us'])assert.ok(read('_redirects').includes('/'+p+' /contact 302!'));
  assert.doesNotMatch(read('sitemap.xml'),/\.gg\/(best-|rainbet-|guide|top-|creators|managers|test|leaderboard)/);
  assert.ok(!fs.existsSync(path.join(__dirname,'../about.html')));
  assert.ok(read('_redirects').includes('/about / 301!'));
  assert.doesNotMatch(read('_redirects'),/^\/info\s+\/info\b/m);
  assert.ok(read('sitemap.xml').includes('/info</loc>'));
  const home=read('index.html');
  assert.doesNotMatch(home,/guideGrid|id="about"|data-wallet-video|\.mp4|data-rainbet-stat/);
  assert.ok(home.includes('id="hall-total"'));
  assert.doesNotMatch(home,/id="(?:daily|vip)-details"/);
  assert.match(home,/href="\/info"/);
});
test('the lowercase calculator link resolves to the exact case of the published file',()=>{
  const files=fs.readdirSync(path.join(__dirname,'..'));
  const routes=read('_redirects').split(/\r?\n/).map(line=>line.trim().split(/\s+/));
  const route=routes.find(([from])=>from==='/calculator');
  assert.deepEqual(route,['/calculator','/Calculator.html','200']);
  assert.ok(files.includes(route[1].slice(1)));
});
test('minimal navigation and footer stay consistent on every public page',()=>{
  for(const page of pages){
    const s=read(page+'.html');
    const top=s.split('id="th-links"')[1].split('</nav>')[0];
    assert.doesNotMatch(top,/\/about|\/info|#guides|#about|>Guides</i);
    assert.match(top,/href="\/leaderboard"/);
    assert.ok(top.includes(page==='is'?'>Bónusveiðar</a>':'>Bonus Hunts</a>'));
    const foot=s.split('id="th-foot"')[1].split('</footer>')[0];
    assert.equal(foot.match(/<a href=/g)?.length,5);
    assert.equal(foot.split('https://www.gamblingtherapy.org/').length,2);
    assert.match(foot,/<a href="https:\/\/www\.gamblingtherapy\.org\/" target="_blank" rel="noopener noreferrer"/);
    assert.ok(!s.split('<!--hall:footer-->')[0].includes('www.gamblingtherapy.org/'));
    assert.equal(foot.match(/class="th-age"/g)?.length,1);
    const notice=foot.split('class="th-support">')[1].split('</div>')[0].replace(/<[^>]+>/g,'');
    assert.equal(notice,page==='is' ? 'Spilaðu á ábyrgan hátt +18 Aðstoð í boði hjá Gambling Therapy'
      : 'Gamble Responsibly +18 Support available at Gambling Therapy');
    assert.match(foot,/href="\/affiliate-disclosure"/);
    assert.ok(foot.includes(page==='is'?'>Um samstarfstengla</a>':'>Affiliate Disclosure</a>'));
    assert.doesNotMatch(foot,/commission|\/privacy|\/about|\/info/i);
  }
});
test('home and leaderboard use the same prize pool with no preview data in public HTML',()=>{
  const rows=Array.from({length:10},(_,i)=>({alias:'Example'+i,wager:10000-i,award:1000+i}));
  assert.equal(standings(rows).pool,10045);
  for(const renderContent of [renderRewards,renderStandings]){
    assert.match(renderContent({rows}),/\$100\.45/);
    assert.throws(()=>renderContent({rows:rows.slice(0,9)}));
    for(const patch of [{wager:-10},{award:0.5},{alias:'<input>'},{wager:10005}]){
      assert.throws(()=>renderContent({rows:rows.map((row,i)=>i===1?{...row,...patch}:row)}));
    }
  }
  assert.ok(read('index.html').includes(renderRewards()));
  assert.ok(read('leaderboard.html').includes(renderStandings()));
  assert.throws(()=>renderRewards({vip:-100}));
});
test('Live giveaway and optional VIP details are static, and the vertical top five link to the full ten',()=>{
  const rows=Array.from({length:10},(_,i)=>({alias:'Player'+i,wager:5000000-10000*i,award:7500}));
  const rewards=renderRewards({daily:10000,vip:2000000,rows,preview:true});
  const daily=rewards.match(/<section class="reward-daily">[\s\S]*?<\/section>/)?.[0]||'';
  assert.match(daily,/reward-chest\.webp/);
  assert.equal(daily.replace(/<[^>]+>/g,'').trim(),'Live Giveaways');
  assert.doesNotMatch(rewards,/data-value="daily"|vip-picker|data-choice/);
  for(const output of [renderRewards(),read('index.html'),read('leaderboard.html')]) {
    assert.match(output, /\bTBA\b/);
    assert.doesNotMatch(output, /\bVIP\b|Daily Giveaways|prize pool|View top 10|data-value="pool"|countdown/i);
  }
  assert.match(read('index.html'),/Live Giveaways<\/h2>/);
  for (const output of [rewards]) {
    assert.match(output,/<h2><span id="vip-name">VIP<\/span><\/h2>/);
    assert.doesNotMatch(output,/Thor[’']s Circle|Oathbound|Ring Bearers/i);
  }
  assert.doesNotMatch(renderRewards(),/data-value="vip"|vip-qualify|<progress/);
  assert.match(rewards,/reward-arm-ring\.webp/);
  assert.equal(rewards.match(/class="reward-vip"/g)?.length,1);
  assert.match(rewards,/\$20,000\b/);
  assert.match(rewards,/weighted wager/i);
  assert.doesNotMatch(rewards,/<dialog\b|Sample amounts|Community rewards/i);
  for(const [control] of rewards.matchAll(/<(a|button)\b[^>]*>[^]*?<\/\1>/gi)){
    assert.doesNotMatch(control,/Daily giveaways|\bVIP\b/i);
  }
  assert.match(rewards,/<a\b(?=[^>]*\breward-pool\b)[^>]*href="\/leaderboard"/);
  const leaders=rewards.match(/<table\b[^>]*\bleaders-list\b[^>]*>[^]*?<\/table>/)?.[0]||'';
  assert.equal(leaders.match(/<th scope="col">/g)?.length,4);
  assert.equal(leaders.match(/<th scope="row">/g)?.length,5);
  const full=renderStandings({rows});
  assert.doesNotMatch(full,/Back to the Hall|>USD<|board-bottom/i);
  assert.match(full,/Total prize pool<\/span><strong data-value="pool">\$750<\/strong>/);
  assert.ok(render(read('index.html'),'index',{daily:10000,vip:2000000,rows}).includes(rewards));
  assert.ok(render(read('leaderboard.html'),'leaderboard',{rows}).includes(full));
  for(const [rank,row] of rows.entries()){
    assert.equal(leaders.includes(row.alias),rank<5,row.alias);
    assert.ok(full.includes(row.alias),row.alias);
  }
});
test('the same crawlable hammer is used across the site and in structured data',()=>{
  for (const p of pages) {
    const html=read(p+'.html');
    assert.ok(html.includes('href="/favicon-96x96.png"'),p);
    assert.ok(html.includes('src="/img/hall-hammer.png"'),p);
    assert.ok(html.includes('srcset="/favicon-96x96.png 96w, /android-chrome-192x192.png 192w" sizes="54px"'),p);
    assert.doesNotMatch(html,/img\/logo\.webp/);
    assert.ok(html.includes('id="th-admin" hidden'));
  }
  const schema=JSON.parse(read('index.html').split('type="application/ld+json">')[1].split('</script>')[0]);
  assert.equal(schema['@graph'].find(item=>item['@type']==='Organization').logo,'https://thorshall.gg/img/hall-hammer.png');
});

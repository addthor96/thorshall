'use strict';
// Only public display data goes into this renderer. Keep sample amounts and
// sample standings in the offline preview builder, outside the public site.
const money = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:2});
const format = cents => money.format(cents/100);
const valid = n => Number.isSafeInteger(n) && n >= 0 && n <= 50000000000000;
const arrow = '<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>';
const icon = (asset) => '<img src="/img/reward-'+asset+'.webp" width="540" height="540" alt="">';

function standings(rows) {
  if (rows == null) return {pool:null,entries:[]};
  if (!Array.isArray(rows) || rows.length!==10) throw Error('Top ten requires ten places');
  let pool=0, last=Infinity;
  const entries=rows.map(({alias,wager,award},i)=>{
    if (typeof alias!=='string' || !/^[a-zA-Z0-9_*•-]{1,18}$/.test(alias) ||
        !valid(wager) || !valid(award) || wager>last) throw Error('Invalid public standings');
    last=wager;
    pool+=award;
    return {rank:i+1,alias,wager,award};
  });
  if (!valid(pool)) throw Error('Invalid prize pool');
  return {pool,entries};
}
function medal(rank) {
  // Two engraved laurel sprigs flank the rank. The number also works without colour.
  const sprig='<path d="M21 45C9 41 4 29 9 14" fill="none" stroke="currentColor" stroke-width="1.3"/>'+
    '<path fill="currentColor" d="M8 19q-1-8 6-12 1 7-6 12M7 26Q.5 22 2 15q6 3 5 11m1 1q0-8 7-10-1 7-7 10M9 34q-7-2-8-9 7 2 8 9m1 0q-2-7 4-11 2 7-4 11m4 6Q6 41 3 34q7 0 11 6m1 0q-6-6-1-12 4 4 1 12m7 5q-8 4-13-1 6-3 13 1m0-1q-7-4-5-10 6 2 5 10"/>';
  return '<span class="place" aria-hidden="true"><svg viewBox="0 0 56 50" width="56" height="50">'+sprig+
    '<g transform="translate(56 0) scale(-1 1)">'+sprig+'</g><path d="M28 2l3 4-3 4-3-4zm0 39 3 4-3 4-3-4z" fill="currentColor"/></svg>'+rank+'</span>';
}

function rankingTable(entries,compact=false){
  const leaders=(compact?entries.slice(0,5):entries).map(({rank,alias,wager,award})=>
    '<tr><td><span class="sr">'+rank+'</span>'+medal(rank)+'</td><th scope="row">'+alias+'</th>'+
    '<td>'+format(wager)+'</td><td>'+format(award)+'</td></tr>').join('\n');
  const caption=compact?'Top five players by weighted wager in US dollars':'Top ten by weighted wager, amounts in US dollars';
  return '<table class="'+(compact?'leaders-list':'ranking')+'"><caption class="sr">'+caption+'</caption>'+
    '<thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Weighted wager</th><th scope="col">Prize</th></tr></thead>'+
    '<tbody>'+leaders+'</tbody></table>';
}

function renderRewards({vip=null,rows=null}={}){
  if(vip!=null&&(!valid(vip)||!vip)) throw Error('Invalid reward amount');
  const {pool,entries}=standings(rows);
  if (!entries.length) return '<div class="th-inner launch-strip">'+
    '<section>'+icon('chest')+'<h2>Live Giveaways</h2></section>'+
    '<a href="/leaderboard">'+icon('trophy')+'<h2>Leaderboard</h2><span class="launch-tag">TBA</span></a></div>';
  const access=vip?'<p class="vip-qualify"><strong data-value="vip">'+format(vip)+'</strong> in weighted wagers</p>':'';
  const perks=vip?'Exclusive rewards and members-only giveaways.':'Exclusive rewards and private giveaways. Details coming soon.';
  return '<div class="th-inner rewards">'+
    '<div class="benefits">'+
    '<section class="reward-daily"><div class="relic">'+icon('chest')+'<i aria-hidden="true"></i></div>'+
    '<div><h2>Live Giveaways</h2></div></section>'+
    (vip?'<section class="reward-vip"><div class="relic arm-ring">'+icon('arm-ring')+'</div><div class="vip-copy">'+
    '<div class="vip-head"><h2><span id="vip-name">VIP</span></h2></div>'+
    access+'<p class="vip-perks">'+perks+'</p></div></section>':'')+
    '</div>'+
    '<section class="leaders" aria-labelledby="leaders-title">'+
    '<div class="leaders-head">'+icon('trophy')+'<div><h2 id="leaders-title">Leaderboard</h2>'+
    (pool!=null?'<span class="pool"><strong data-value="pool">'+format(pool)+'</strong> prize pool</span>':'')+'</div>'+
    '<a class="reward-pool" href="/leaderboard">View top 10 '+arrow+'</a></div>'+
    (entries.length?rankingTable(entries,true):'<div class="empty-leaders">The top five will appear here when the leaderboard opens.</div>')+
    '</section></div>';
}
function renderStandings({rows=null,preview=false}={}) {
  const {entries,pool}=standings(rows);
  if (!entries.length) return '<div class="th-inner board-launch">'+icon('trophy')+'<h1 class="gilded">Leaderboard</h1><div class="th-eyebrow"><span></span>TBA<span></span></div><p>There’s no active leaderboard right now.</p></div>';
  const table=rankingTable(entries);
  return '<div class="board-shell th-inner"><div class="board-heading"><div>'+
    '<div class="th-eyebrow"><span></span>Top 10<span></span></div><h1 class="gilded">Leaderboard</h1>'+
    (preview?'<p>Preview standings</p>':'')+
    '</div><div class="board-pool">'+icon('trophy')+'<div><span>Total prize pool</span><strong data-value="pool">'+(pool==null?'—':format(pool))+'</strong></div></div></div>'+
    table+'</div>';
}
module.exports={renderRewards,renderStandings,standings};

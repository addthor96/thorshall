'use strict';
// Re-render the static site chrome with node netlify/lib/render-hall.cjs.
// Only explicitly listed public documents are edited. Private templates,
// partner landing pages, stream overlays, games and redirects stay separate.
const fs = require('node:fs');
const path = require('node:path');
const {renderRewards,renderStandings}=require('./hall-rewards.cjs');
const pages = [
  "404",
  "Calculator",
  "affiliate-disclosure",
  "bonus-hunt",
  "contact-thanks",
  "contact",
  "index",
  "info",
  "leaderboard",
  "is",
  "privacy",
  "sports",
];
const twitch = 'https://www.twitch.tv/4ddthor';
const icons = {
  Twitch:'<path fill="currentColor" fill-rule="evenodd" d="M5 2 2 6v14h5v3l4-3h4l6-6V2zm1.5 1.8H19V13l-3 3h-4l-3 3v-3H6.5zM11 7h1.7v5H11zm4.2 0h1.7v5h-1.7z"/>',
  YouTube:'<path fill="currentColor" fill-rule="evenodd" d="M23 7.3a3.5 3.5 0 0 0-2.4-2.5C18.4 4.2 12 4.2 12 4.2s-6.4 0-8.6.6A3.5 3.5 0 0 0 1 7.3C.5 9.2.5 12 .5 12s0 2.8.5 4.7a3.5 3.5 0 0 0 2.4 2.5c2.2.6 8.6.6 8.6.6s6.4 0 8.6-.6a3.5 3.5 0 0 0 2.4-2.5c.5-1.9.5-4.7.5-4.7s0-2.8-.5-4.7ZM10 8.5v7l6-3.5z"/>',
  Instagram:'<g fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/></g><circle cx="17.5" cy="6.8" r="1.2" fill="currentColor"/>',
  chevron:'<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  user:'<g fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-8 16-8 16 0"/></g>'
};
const svg = key => '<svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24">'+icons[key]+'</svg>';
const social = [
  ['Twitch', twitch],
  ['YouTube','https://www.youtube.com/@AddThor'],
  ['Instagram','https://www.instagram.com/addthor/']
];

function header(page) {
  const is = page === 'is';
  const label = (a,b) => is ? b : a;
  const link = (url, name, highlight=false) => '<a href="'+url+'"'+
    (url===(page==='index'?'/':'/'+page.toLowerCase())?' aria-current="page"':'')+
    (highlight?' class="th-here"':'')+'>'+name+'</a>';
  const loginPage = ['leaderboard','info','contact','privacy','affiliate-disclosure','bonus-hunt'].includes(page)?'/'+page:'/';
  const logIn = '/.netlify/functions/hunt-twitch?action=login&amp;return='+encodeURIComponent(loginPage);
  const primary = [
    link('/',label('Home','Heim')),
    link('/leaderboard',label('Leaderboard','Stigatafla')),
    link('/bonus-hunt',label('Bonus hunts','Bónusveiðar')),
    link('/contact',label('Contact','Samband'),page==='contact-thanks')
  ];
  return '<header id="th-head" lang="'+(is?'is':'en')+'"><div class="th-bar">'+
    '<a class="th-brand" href="/" aria-label="Thor’s Hall"><img src="/img/hall-hammer.png" srcset="/favicon-96x96.png 96w, /android-chrome-192x192.png 192w" sizes="54px" width="54" height="54" alt=""><span>THOR’S HALL</span></a>'+
    '<nav id="th-links" aria-label="'+label('Main navigation','Aðalvalmynd')+'">'+primary.join('')+'</nav>'+
    '<div class="th-right">'+
    '<a id="th-channel" data-status="unknown" href="'+twitch+'" target="_blank" rel="noopener noreferrer" title="4ddthor · Twitch"><i aria-hidden="true"></i><span>Twitch</span></a>'+
    '<a class="th-auth" href="'+logIn+'" id="th-login" title="'+label('Sign in with Twitch','Skrá inn með Twitch')+'">'+svg('Twitch')+'<span>'+label('Sign in with Twitch','Skrá inn með Twitch')+'</span></a>'+
    '<details id="th-account" hidden><summary>'+svg('user')+'<span></span>'+svg('chevron')+'</summary><div class="th-list">'+
    '<span id="th-user-name"></span><span id="th-user-id" hidden></span>'+
    link('/bonus-hunt',label('My predictions','Spárnar mínar'))+'<button type="button" id="th-logout">'+label('Sign out','Skrá út')+'</button><small role="status"></small></div></details>'+
    '<button type="button" id="th-admin"'+(page==='admin'?'':' hidden')+'>'+label('Admin','Umsjón')+'</button>'+
    '<span id="th-owner-notice" class="th-owner-notice" hidden role="status"></span>'+
    '</div></div></header>';
}

function footer(page) {
  const is = page==='is';
  const lang = (a,b)=>is?b:a;
  const socials = social.map(([name,url])=>'<a href="'+url+'" target="_blank" rel="noopener noreferrer" aria-label="'+name+'" title="'+name+'">'+svg(name)+'</a>').join('');
  return '<footer id="th-foot"><div class="th-foot-in"><div class="th-foot-top">'+
    '<nav aria-label="'+lang('Socials','Samfélagsmiðlar')+'" id="th-social">'+socials+'</nav>'+
    '<div class="th-notices"><div class="th-support"><span class="th-responsible">'+
      lang('Gamble Responsibly','Spilaðu á ábyrgan hátt')+' <span class="th-age">+18</span></span> '+
      '<a href="https://www.gamblingtherapy.org/" target="_blank" rel="noopener noreferrer">'+
      lang('support available at Gambling Therapy','aðstoð í boði hjá Gambling Therapy')+
      '<svg width="14" height="14" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3h7v7M21 3 10 14M10 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5"/></svg></a></div>'+
      '<a href="/affiliate-disclosure">'+
      lang('Affiliate disclosure','Um samstarfstengla')+'</a></div></div></div></footer>';
}

// Co-brand links to the existing affiliate campaign. Never switch branding based
// on a URL or a browser preference on the public site.
function homeIdentity(html, partnership=false) {
  // Tint the original mark in the browser. Keep its raised lettering and transparent edges.
  const tint = '<svg class="brand-filter" aria-hidden="true" width="0" height="0"><defs><filter id="hall-gold" color-interpolation-filters="sRGB">'+
    '<feColorMatrix type="saturate" values="0"/><feComponentTransfer>'+
    '<feFuncR type="table" tableValues="0.04 0.13 0.35 0.74 1"/>'+
    '<feFuncG type="table" tableValues="0.03 0.08 0.21 0.52 0.888"/>'+
    '<feFuncB type="table" tableValues="0.02 0.04 0.09 0.25 0.618"/>'+
    '</feComponentTransfer></filter></defs></svg>';
  const title = partnership
    ? '<h1 id="hall-title" class="th-duo"><a href="/join?src=home-title&amp;campaign=thorshall" aria-label="Thor × Rainbet" target="_blank" rel="sponsored nofollow noopener noreferrer">'+
      '<span class="th-gold">THOR</span><span class="th-cross" aria-hidden="true">×</span>'+
      '<span class="th-rainbet">'+tint+'<img src="/img/rainbet-logo.png" width="495" height="223" alt="Rainbet"></span></a></h1>'
    : '<h1 id="hall-title"><span class="th-gold">THOR’S HALL</span></h1>';
  return html.replace(/<h1 id="hall-title"[^>]*>[\s\S]*?<\/h1>/,()=>title);
}
function render(html,page,figures) {
  // Both pages use the same verified public rows. An ordinary navigation rebuild
  // without figures leaves the last published rewards intact.
  if (figures && (page==='index'||page==='leaderboard')) {
    const [slot,format]=page==='index'?['rewards',renderRewards]:['standings',renderStandings];
    const start='<!--'+slot+'-->', end='<!--/'+slot+'-->';
    if(html.split(start).length!==2 || html.split(end).length!==2 || html.indexOf(start)>html.indexOf(end))
      throw Error('Missing or ambiguous '+slot+' in '+page);
    html=html.slice(0,html.indexOf(start)+start.length)+format(figures)+html.slice(html.indexOf(end));
  }
  for(const [id,make] of [['header',header],['footer',footer]]){
    const start='<!--hall:'+id+'-->', end='<!--/hall:'+id+'-->';
    if(html.split(start).length!==2 || html.split(end).length!==2 || html.indexOf(start)>html.indexOf(end))
      throw new Error('Missing or ambiguous '+id+' in '+page);
    html=html.slice(0,html.indexOf(start)+start.length)+'\n'+make(page)+'\n'+html.slice(html.indexOf(end));
  }
  return html;
}
if(require.main===module) {
  const root = path.resolve(__dirname,'../..');
  const brand=process.argv[2];
  if(brand && !['--independent','--rainbet-partnership'].includes(brand)) throw Error('Unknown home branding option');
  // Optional second argument is a local JSON file. Only pass public aliases
  // and approved USD cent amounts, e.g. {vip:2000000, rows:null}.
  const figures=process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3],'utf8')):null;
  const updated = pages.map(page=>{
    const p=path.join(root,page+'.html'),before=fs.readFileSync(p,'utf8');
    const input=page==='index' && brand ? homeIdentity(before,brand==='--rainbet-partnership') : before;
    return [p,before,render(input,page,figures)];
  });
  for(const [p,a,b] of updated) if(a!==b) fs.writeFileSync(p,b);
  console.log('Rendered '+pages.length+' public pages.');
}
module.exports={pages,render,svg,homeIdentity,header};

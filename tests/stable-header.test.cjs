'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=fs.readFileSync('assets/hall-nav.js','utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const owner={login:'4ddthor',id:'1234'};

function openTab(storage=new Map(),search="",pathname="/",hash="") {
  class Node {
    constructor(){this.dataset={};this.events={};this.hidden=false;this.classList={add(){},toggle(){},contains(){return false}}}
    querySelector(q){return elements[q]??=new Node()}
    querySelectorAll(q){return q==='details'?[account]:[]}
    addEventListener(type,fn){this.events[type]=fn}
    setAttribute(k,v){this[k]=v}
    removeAttribute(k){delete this[k]}
    focus(){doc.activeElement=this}
  }
  const elements={}, bar=new Node(), win=new Node(), doc=new Node();
  const el=q=>bar.querySelector(q);
  const admin=el('#th-admin'), account=el('#th-account'), login=el('#th-login');
  admin.hidden=account.hidden=true;
  doc.getElementById=id=>id==='th-head'?bar:null;
  doc.body=new Node();
  win.matchMedia=()=>new Node();
  const pending=[],events=[];
  doc.dispatchEvent = event => events.push(event.type);
  const location={protocol:'https:',pathname,search,hash,assign:p=>{location.dest=p}};
  const sessionStorage={getItem:key=>storage.get(key),setItem:(key,val)=>storage.set(key,val),removeItem:key=>storage.delete(key)};
  const fetch=(url,options)=>new Promise(resolve=>{
    if(url.endsWith('/hall-live'))return resolve({ok:true,json:()=>({status:'offline'})});
    pending.push({url,options,resolve});
  });
  async function reply(part,data){
    const req=pending.shift();
    assert.ok(req && req.url.includes(part),'request '+part);
    req.resolve({ok:data!=null,json:()=>data});await tick();
  }
  function switchTab(hidden){doc.hidden=hidden;doc.events.visibilitychange()}
  vm.runInNewContext(script,{window:win,document:doc,location,history:{replaceState(){}},sessionStorage,fetch,Event,AbortController,setTimeout(){},clearTimeout(){}});
  return {admin,account,login,el,reply,pending,location,switchTab,events,doc,win,leave:()=>win.events.pagehide()};
}

test('Escape closes the account menu and returns focus to its icon',()=>{
  const tab=openTab();
  tab.account.open=true;
  tab.doc.events.keydown({key:'Escape'});
  assert.equal(tab.account.open,false);
  assert.equal(tab.doc.activeElement,tab.el('summary'));
});

test('phone account menu shows the full Twitch name and clears it at logout',async()=>{
  const tab=openTab(),login='a'.repeat(25);
  await tab.reply('action=session',{ok:true,configured:true,user:{id:'421',login}});
  assert.equal(tab.el('#th-user-name').textContent,login);
  assert.equal(tab.el('summary span').textContent,login);
  tab.el('#th-logout').events.click();
  await tab.reply('action=logout',{ok:true});
  assert.equal(tab.el('#th-user-name').textContent,'');
  assert.equal(tab.login.hidden,false);
});

test('Twitch login follows the selected hunt and ignores unrecognised fragments',()=>{
  const tab=openTab(new Map(),'','/bonus-hunt','#hunt=last_2');
  const target=()=>new URL(tab.login.href,'https://thorshall.test').searchParams.get('return');
  assert.equal(target(),'/bonus-hunt#hunt=last_2');
  tab.location.hash='#hunt=current-3';tab.win.events.hashchange();
  assert.equal(target(),'/bonus-hunt#hunt=current-3');
  tab.location.hash='#hunt=current-3&extra=private';tab.win.events.hashchange();
  assert.equal(target(),'/bonus-hunt');
});

test('only a confirmed ID change or logout clears open member details',async()=>{
  const tab=openTab(),respond=user=>tab.reply('action=session',{ok:true,configured:true,user});
  await respond({login:'viewer',id:'1'});
  for(const user of [{login:'viewer',id:'1'},null,{login:'renamed',id:'1'}]){
    tab.switchTab(true);tab.switchTab(false);
    if(!user)await tab.reply('action=session',null);
    else await respond(user);
  }
  assert.deepEqual(tab.events,[]);
  tab.switchTab(true);tab.switchTab(false);
  await respond({login:'renamed',id:'2'});
  assert.deepEqual(tab.events,['hall:viewer-change']);
  tab.el('#th-logout').events.click();
  await tab.reply('action=logout',{ok:true});
  assert.deepEqual(tab.events,['hall:viewer-change','hall:viewer-change']);
});

test('owner stays visible across revalidation, a transient outage and same-tab page changes',async()=>{
  const storage=new Map(),a=openTab(storage);
  assert.equal(a.admin.hidden,true);
  await a.reply('action=session',{ok:true,configured:true,user:owner});
  assert.equal(a.admin.hidden,true);
  await a.reply('hall-owner',{owner:true});
  assert.equal(a.admin.hidden,false);
  a.switchTab(true);a.switchTab(false);
  assert.equal(a.admin.hidden,false);
  await a.reply('action=session',null);
  assert.equal(a.admin.hidden,false);
  a.leave();
  assert.doesNotMatch(JSON.stringify([...storage.values()]),/\/r\/|1234|token|cookie/);
  const b=openTab(storage);
  assert.equal(storage.size,0);
  assert.equal(b.el('summary span').textContent,owner.login);
  assert.equal(b.admin.hidden,false);
  await b.reply('action=session',{ok:true,configured:true,user:owner});
  assert.equal(b.admin.hidden,false);
  await b.reply('hall-owner',{owner:false});
  assert.equal(b.admin.hidden,true);
});

test('member names replace login in place and another account loses the previous button',async()=>{
  const storage=new Map(),a=openTab(storage);
  await a.reply('action=session',{ok:true,configured:true,user:null});
  await a.reply('hall-owner',{owner:false,admin:true});
  a.leave();
  const b=openTab(storage);
  assert.equal(b.admin.hidden,false);
  const login='a'.repeat(25);
  await b.reply('action=session',{ok:true,configured:true,user:{id:'42',login}});
  assert.equal(b.admin.hidden,true);assert.equal(b.account.hidden,false);
  assert.equal(b.el('summary span').textContent,login);assert.equal(b.login.hidden,true);
  assert.equal(b.pending.length,0);
  b.el('#th-logout').events.click();
  await b.reply('action=logout',{ok:true});
  assert.equal(b.account.hidden,true);assert.equal(b.login.hidden,false);
  b.leave();assert.equal(storage.size,0);
});

test('a carried button still requires a successful same-origin owner grant',async()=>{
  const storage=new Map(),a=openTab(storage);
  await a.reply('action=session',{ok:true,configured:true,user:owner});
  await a.reply('hall-owner',{owner:true});a.leave();
  const b=openTab(storage);
  b.admin.events.click();
  await b.reply('action=session',{ok:true,configured:true,user:owner});
  assert.equal(b.pending[0].options.method,'POST');
  await b.reply('hall-owner',{ok:false});
  assert.equal(b.location.dest,undefined);
  assert.equal(b.el('#th-owner-notice').hidden,false);
});

test('return from Twitch waits for the site session, displays the actual username and signs out',async()=>{
  const a=openTab(new Map(),'?twitch=connected');
  assert.equal(a.login['aria-busy'],'true');
  assert.equal(a.account.hidden,true);
  await a.reply('action=session',{ok:true,configured:true,user:{login:'anotherviewer',id:'8571'}});
  assert.equal(a.login.hidden,true);
  assert.equal(a.account.hidden,false);
  assert.equal(a.el('summary span').textContent,'anotherviewer');
  assert.equal(a.admin.hidden,true);
  assert.equal(a.pending.length,0);
  a.el('#th-logout').events.click();
  await a.reply('action=logout',{ok:true});
  assert.equal(a.login.hidden,false);
  assert.equal(a.el('span').textContent,'Sign in with Twitch');
  assert.equal(a.account.hidden,true);
});

test('a failed callback stays visible after the owner check and cannot impersonate an account',async()=>{
  const a=openTab(new Map(),'?twitch=failed');
  await a.reply('action=session',{ok:true,configured:true,user:null});
  await a.reply('hall-owner',{owner:false});
  assert.equal(a.el('#th-owner-notice').hidden,false);
  assert.match(a.el('#th-owner-notice').textContent,/sign-in failed/);
  assert.equal(a.account.hidden,true);
  assert.equal(a.admin.hidden,true);
});

test('password-only access never fabricates a Twitch session or username',async()=>{
  const a=openTab();
  await a.reply('action=session',{ok:true,configured:true,user:null});
  await a.reply('hall-owner',{owner:false,admin:true});
  assert.equal(a.account.hidden,true);
  assert.equal(a.admin.hidden,false);
  assert.match(a.admin.title,/password/);
});

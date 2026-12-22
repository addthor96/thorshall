'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Core=require('../hunt-shared');
const Windows=require('../netlify/lib/hunt-prediction-windows');
const html=fs.readFileSync(require.resolve('../netlify/views/hunts-admin.html'),'utf8');
const source=fs.readFileSync(require.resolve('../hunt-admin.js'),'utf8');
const clone=value=>structuredClone(value);
function initial(rows=[],status='collecting'){return{schema:2,activeId:'hunt-a',hunts:[{id:'hunt-a',title:'Test hunt',date:'2026-11-16',currency:'USD',start:1000,balance:0,status,rows}],settings:{public:true}};}
function bonus(id,slot,payout=null){return{id,slot,provider:'',bet:10,payout};}
async function start({data=initial(),mutate,profiles,seedStorage=[],confirm=()=>true}={}){
  const nodes=new Map(),events=new Map(),timers=new Map(),storage=new Map(seedStorage),retired=new Set(data.hunts.filter(h=>h.status==='complete').map(h=>h.id));let timerId=0,version=1,server=clone(data),writes=0,closed={};
  const windows=()=>Object.fromEntries(server.hunts.map(h=>[h.id,{closedAt:closed[h.id]||null,reopenable:server.activeId===h.id&&h.status==='opening'&&!retired.has(h.id),accepting:server.settings.public&&server.activeId===h.id&&Windows.running(h)&&!closed[h.id]}]));
  const document={activeElement:null,getElementById:id=>{if(!nodes.has(id))throw new Error('Missing DOM element '+id);return nodes.get(id);},createElement:()=>({click(){}})};
  class Element{
    constructor(id,attrs){this.id=id;this.value='';this.textContent='';this.innerHTML='';this.hidden=/\bhidden\b/.test(attrs);this.disabled=/\bdisabled\b/.test(attrs);this.dataset={};this.style={};this.attributes={};this.listeners={};this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),toggle:(x,on)=>{if(on===undefined)on=!this.classes.has(x);if(on)this.classes.add(x);else this.classes.delete(x);return on;},contains:x=>this.classes.has(x)};}
    addEventListener(name,fn){this.listeners[name]=fn;}
    append(child){(this.children||=[]).push(child);}
    replaceChildren(...children){this.children=children;}
    showModal(){this.open=true;}
    close(){this.open=false;this.fire('close');}
    setAttribute(key,value){this.attributes[key]=String(value);}
    focus(){if(!this.disabled)document.activeElement=this;}
    select(){this.selectionStart=0;this.selectionEnd=this.value.length;}
    scrollIntoView(options){this.scrolledIntoView=options;}
    click(){return this.fire('click');}
    fire(type,target=this){return this.listeners[type]?.({target,preventDefault(){}});}
  }
  document.createElement=tag=>new Element(tag,'');
  for(const [,attrs,id]of html.matchAll(/<[a-z0-9]+([^>]*\bid="([^"]+)"[^>]*)>/g))nodes.set(id,new Element(id,attrs));
  const calls=[],confirmations=[];
  const context={document,window:{HuntCore:Core,addEventListener:(name,fn)=>events.set(name,fn)},location:{origin:'https://thorshall.test'},sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)||null,removeItem:k=>storage.delete(k)},localStorage:{getItem:()=>null},navigator:{clipboard:{writeText:async()=>{}}},AbortSignal,URL,Blob,Date,Intl,confirm:message=>{confirmations.push(message);return confirm(message);},setTimeout:fn=>{timers.set(++timerId,fn);return timerId;},clearTimeout:id=>timers.delete(id),
    fetch:async(url,options={})=>{
      const body=options.body?JSON.parse(options.body):undefined;calls.push({url,method:options.method,body:clone(body)});
      if(url.startsWith('/.netlify/functions/hall-profile?'))return profiles(url,options);
      if(options.method==='GET')return{ok:true,status:200,json:async()=>({ok:true,state:clone(server),revision:'v'+version,streamToken:'x'.repeat(43),predictionWindows:windows()})};
      writes++;let result=mutate?await mutate(body,writes,options):null;if(result instanceof Error)throw result;
      if(result?.status)return{ok:false,status:result.status,json:async()=>({ok:false,error:result.error||'Save failed',...(result.errorCode?{errorCode:result.errorCode}:{})})};
      assert.equal(body.revision,'v'+version,'writes must use the latest saved revision');version++;
      const next=options.method==='PUT'?clone(body.state):clone(server);
      if(body.action==='start-opening')next.hunts.find(h=>h.id===body.huntId).status='opening';
      if(body.action==='back-to-hunting')next.hunts.find(h=>h.id===body.huntId).status='collecting';
      closed=Windows.closePredictionWindows({state:server,predictionClosedAt:closed},next,new Date('2026-11-19T15:00:00.000Z'),body.action==='start-opening'?body.huntId:null);
      if(body.action==='back-to-hunting')delete closed[body.huntId];server=next;for(const h of server.hunts)if(h.status==='complete')retired.add(h.id);
      if(result?.afterCommitError)throw result.afterCommitError;
      return{ok:true,status:200,json:async()=>({ok:true,state:clone(server),revision:'v'+version,predictionWindows:windows(),...(body.action==='rotate-token'?{streamToken:'y'.repeat(43)}:{})})};
    }};
  vm.runInNewContext(source,context);
  const settle=async()=>{for(let i=0;i<12;i++)await new Promise(resolve=>setImmediate(resolve));};await settle();
  const target=(key,value)=>({closest:selector=>selector==='[data-'+key+']'?{dataset:{[key.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]:value}}:null});
  return{nodes,events,calls,confirmations,storage,settle,activeElement:()=>document.activeElement,saved:()=>clone(server),windows:()=>clone(windows()),field:(id,value)=>{nodes.get(id).value=String(value);return nodes.get(id).fire('input');},fire:(id,type='click',t)=>nodes.get(id).fire(type,t),target};
}

test('private entries load only on request, remain outside hunt data, and clear on close',async()=>{
  const entries=[
    {username:'player',amountMinor:1205,rainbetName:'<img src=x>',rainbetId:'123456'},
    {username:'legacy',amountMinor:0,rainbetName:'',rainbetId:''}
  ];
  const app=await start({profiles:async(url,opts)=>{
    assert.equal(url,'/.netlify/functions/hall-profile?hunt=hunt-a');
    assert.equal(opts.credentials,'same-origin');
    assert.equal(opts.headers['X-Thorshall-Request'],'hall-profile');
    assert.equal(opts.cache,'no-store');
    return {ok:true,json:async()=>({ok:true,currency:'USD',entries})};
  }});
  assert.equal(app.calls.length,1);
  await app.fire('viewPredictions');
  const rows=app.nodes.get('entryRows');
  assert.equal(rows.children.length,2);
  assert.equal(rows.children[0].children[1].textContent,'<img src=x>');
  assert.equal(rows.children[0].children[1].innerHTML,'');
  assert.equal(rows.children[0].children[3].textContent,'$12.05');
  assert.equal(rows.children[1].children[1].textContent,'—');
  assert.equal(rows.children[1].children[3].textContent,'$0.00');
  app.field('entrySearch','12345');assert.equal(rows.children.length,1);
  app.field('entrySearch','LEGACY');assert.equal(rows.children[0].children[0].textContent,'legacy');
  app.fire('closePredictionsDialog');
  assert.equal(rows.children.length,0);assert.equal(app.nodes.get('entrySearch').value,'');
  assert.equal(app.calls.every(c=>c.method==='GET'),true);
  app.field('huntTitle','Edited hunt');
  assert.doesNotMatch(JSON.stringify([...app.storage]),/rainbetId|123456|legacy/);
  await app.fire('saveNow');assert.doesNotMatch(JSON.stringify(app.saved()),/rainbetId|123456|legacy/);
});

test('private entries distinguish empty results, permission errors and stale requests',async()=>{
  let release,attempt=0;
  const app=await start({profiles:async()=>{
    attempt++;
    if(attempt===1) return new Promise(resolve=>{release=resolve;});
    if(attempt===2) return {ok:true,json:async()=>({ok:true,currency:'USD',entries:[]})};
    return {ok:false,status:403};
  }});
  const pending=app.fire('viewPredictions');
  app.fire('closePredictionsDialog');
  await app.fire('viewPredictions');
  release({ok:true,json:async()=>({ok:true,currency:'USD',entries:[{username:'stale',amountMinor:0}]})});
  await pending;
  assert.equal(app.nodes.get('entryCount').textContent,'No predictions yet.');
  assert.equal(app.nodes.get('entryRows').children.length,0);
  await app.fire('refreshPredictions');
  assert.match(app.nodes.get('entryCount').textContent,/Sign in as admin/);
  assert.equal(app.nodes.get('predictionTable').hidden,true);
  app.events.get('pagehide')();
  assert.equal(app.nodes.get('manager').hidden,true);
  assert.equal(app.nodes.get('overlayUrl').value,'');
  assert.equal(app.nodes.get('predictionDialog').open,false);
});

test('quick collection adds a valid named bonus, keeps the bet and focuses the next slot',async()=>{
  const app=await start();app.field('newSlotName','<img src=x>');app.field('newSlotBet','10');app.fire('slotEntryForm','submit');
  assert.equal(app.nodes.get('newSlotName').value,'');assert.equal(app.nodes.get('newSlotBet').value,'10');assert.equal(app.nodes.get('collectionCount').textContent,'1 collected');assert.match(app.nodes.get('collectedBonuses').innerHTML,/&lt;img src=x&gt;/);assert.doesNotMatch(app.nodes.get('collectedBonuses').innerHTML,/<img/);
  assert.equal(app.activeElement(),app.nodes.get('newSlotName'));
  await app.fire('saveNow');await app.settle();const row=app.saved().hunts[0].rows[0];assert.equal(row.slot,'<img src=x>');assert.equal(row.bet,10);assert.equal(row.payout,null);
  app.field('newSlotName','');app.field('newSlotBet','0');app.fire('slotEntryForm','submit');assert.equal(app.nodes.get('entryError').hidden,false);assert.equal(app.nodes.get('collectionCount').textContent,'1 collected');
});

test('opening waits for pending collection autosave and keeps all entered slots',async()=>{
  let release;const gate=new Promise(resolve=>release=resolve);const app=await start({mutate:async(body,count)=>{if(count===1)await gate;}});
  app.field('newSlotName','First slot');app.field('newSlotBet','10');app.fire('slotEntryForm','submit');app.fire('saveNow');await app.settle();
  app.fire('startOpening');await app.settle();assert.equal(app.nodes.get('collectionPhase').hidden,false);assert.equal(app.nodes.get('startOpening').disabled,true);
  release();await app.settle();assert.equal(app.nodes.get('openingPhase').hidden,false);assert.equal(app.nodes.get('collectionPhase').hidden,true);assert.equal(app.nodes.get('huntSetup').hidden,true);assert.equal(app.saved().hunts[0].status,'opening');assert.equal(app.saved().hunts[0].rows.length,1);
  const writes=app.calls.filter(c=>c.method!=='GET');assert.deepEqual(writes.map(c=>c.method),['PUT','POST']);assert.equal(writes[0].body.state.hunts[0].status,'collecting');assert.deepEqual(writes[1].body,{action:'start-opening',huntId:'hunt-a',revision:'v2'});assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');
});

test('blank payout cannot advance, while zero saves and advances to the next bonus',async()=>{
  const app=await start({data:initial([bonus('a','First'),bonus('b','Second')],'opening')});
  assert.equal(app.nodes.get('payoutSlotName').textContent,'First');app.field('payoutAmount','');app.fire('payoutForm','submit');await app.settle();assert.equal(app.nodes.get('payoutError').hidden,false);assert.equal(app.calls.filter(c=>c.method==='PUT').length,0);
  app.field('payoutAmount','0');app.fire('payoutForm','submit');await app.settle();assert.equal(app.saved().hunts[0].rows[0].payout,0);assert.equal(app.nodes.get('payoutSlotName').textContent,'Second');assert.equal(app.nodes.get('openingProgressText').textContent,'1 of 2 opened');assert.equal(app.nodes.get('finishHunt').disabled,true);
});

test('finish is available only after every payout saves and preserves completed results',async()=>{
  const app=await start({data:initial([bonus('a','Only')],'opening')});app.fire('finishHunt');await app.settle();assert.equal(app.saved().hunts[0].status,'opening');
  app.field('payoutAmount','250');app.fire('payoutForm','submit');await app.settle();assert.equal(app.nodes.get('allOpened').hidden,false);assert.equal(app.nodes.get('finishHunt').disabled,false);app.fire('finishHunt');await app.settle();assert.equal(app.saved().hunts[0].status,'complete');assert.equal(app.saved().hunts[0].rows[0].payout,250);assert.equal(app.nodes.get('completedPhase').hidden,false);assert.match(app.nodes.get('completedSummary').textContent,/250\.00 end balance/);
});

test('failed payout save stays on that bonus; retry saves the same amount before advancing',async()=>{
  const app=await start({data:initial([bonus('a','First'),bonus('b','Second')],'opening'),mutate:async(body,count)=>count===1?new Error('Offline'):null});
  app.field('payoutAmount','0');app.fire('payoutForm','submit');await app.settle();assert.equal(app.nodes.get('payoutSlotName').textContent,'First');assert.equal(app.nodes.get('payoutAmount').value,'0');assert.equal(app.nodes.get('payoutAmount').disabled,true);assert.equal(app.nodes.get('retrySave').classList.contains('hidden'),false);assert.equal(app.saved().hunts[0].rows[0].payout,null);
  app.fire('retrySave');await app.settle();assert.equal(app.nodes.get('payoutSlotName').textContent,'Second');assert.equal(app.saved().hunts[0].rows[0].payout,0);const writes=app.calls.filter(c=>c.method==='PUT');assert.deepEqual(writes[0].body,writes[1].body);
});

test('revision conflicts preserve the payout draft and block a second write or advance',async()=>{
  const app=await start({data:initial([bonus('a','First'),bonus('b','Second')],'opening'),mutate:async()=>({status:409})});
  app.field('payoutAmount','99');app.fire('payoutForm','submit');await app.settle();assert.equal(app.nodes.get('payoutSlotName').textContent,'First');assert.equal(app.nodes.get('reloadRemote').classList.contains('hidden'),false);assert.equal(app.storage.has('thorshall_hunt_admin_draft_v2'),true);app.fire('savePayout');app.fire('payoutForm','submit');await app.settle();assert.equal(app.calls.filter(c=>c.method==='PUT').length,1);
});

test('token rotation and guided actions cannot issue concurrent revision writes',async()=>{
  let release;const gate=new Promise(resolve=>release=resolve);const app=await start({data:initial([bonus('a','First')],'opening'),mutate:async(body,count,options)=>{if(options.method==='POST')await gate;}});
  app.fire('rotateToken');await app.settle();assert.equal(app.nodes.get('payoutAmount').disabled,true);assert.equal(app.nodes.get('importData').disabled,true);
  app.field('payoutAmount','100');app.fire('payoutForm','submit');await app.settle();assert.equal(app.calls.filter(c=>c.method==='PUT').length,0);release();await app.settle();assert.equal(app.nodes.get('payoutAmount').disabled,false);app.fire('payoutForm','submit');await app.settle();assert.equal(app.saved().hunts[0].rows[0].payout,100);assert.equal(app.calls.filter(c=>c.method==='PUT')[0].body.revision,'v2');
});

test('Rename focuses and selects the name, and renaming saves in every hunt phase',async()=>{
  for(const phase of ['collecting','opening','complete']){
    const app=await start({data:initial([bonus('a','Only slot',phase==='complete'?0:null)],phase)});
    assert.equal(app.nodes.get('renameHunt').disabled,false);app.fire('renameHunt');
    const title=app.nodes.get('huntTitle');assert.equal(app.activeElement(),title);assert.equal(title.selectionStart,0);assert.equal(title.selectionEnd,'Test hunt'.length);assert.equal(title.scrolledIntoView.block,'center');assert.equal(app.calls.filter(call=>call.method!=='GET').length,0);
    app.field('huntTitle','Renamed '+phase);await app.fire('saveNow');await app.settle();
    assert.equal(app.saved().hunts[0].title,'Renamed '+phase);assert.equal(app.saved().hunts[0].status,phase);assert.equal(app.saved().hunts[0].rows[0].payout,phase==='complete'?0:null);assert.match(app.nodes.get('huntSelect').innerHTML,new RegExp('Renamed '+phase));assert.equal(app.nodes.get('renameHunt').disabled,false);
  }
});

test('Rename stays blocked during an unsaved payout and session or revision errors',async()=>{
  const pending=await start({data:initial([bonus('a','Only slot')],'opening'),mutate:async()=>new Error('Offline')});
  pending.field('payoutAmount','0');pending.fire('payoutForm','submit');await pending.settle();assert.equal(pending.nodes.get('renameHunt').disabled,true);pending.fire('renameHunt');assert.notEqual(pending.activeElement(),pending.nodes.get('huntTitle'));assert.equal(pending.nodes.get('huntTitle').selectionStart,undefined);assert.equal(pending.saved().hunts[0].rows[0].payout,null);
  for(const status of [401,409]){
    const app=await start({mutate:async()=>({status})});app.field('huntTitle','Unsaved title');await app.fire('saveNow');await app.settle();assert.equal(app.nodes.get('renameHunt').disabled,true);app.fire('renameHunt');assert.notEqual(app.activeElement(),app.nodes.get('huntTitle'));assert.equal(app.nodes.get('huntTitle').selectionStart,undefined);assert.equal(app.saved().hunts[0].title,'Test hunt');assert.equal(app.nodes.get('errorNotice').classList.contains('hidden'),false);
  }
});

test('start opening closes predictions after pending edits save without changing bonuses or overlay data',async()=>{
  const data=initial([bonus('a','First',100),bonus('b','Second')]),app=await start({data});
  assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions open');assert.equal(app.nodes.has('closePredictions'),false);assert.equal(app.nodes.has('editCollection'),false);
  app.field('huntTitle','Renamed live hunt');await app.fire('startOpening');await app.settle();
  const writes=app.calls.filter(c=>c.method!=='GET');assert.deepEqual(writes.map(c=>c.method),['PUT','POST']);
  assert.deepEqual(writes[1].body,{action:'start-opening',huntId:'hunt-a',revision:'v2'});
  assert.equal(app.saved().hunts[0].title,'Renamed live hunt');assert.equal(app.saved().hunts[0].status,'opening');assert.deepEqual(app.saved().hunts[0].rows,data.hunts[0].rows);
  assert.equal(app.nodes.get('startOpening').hidden,true);assert.equal(app.nodes.get('backToHunting').hidden,false);assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');
  assert.equal(app.nodes.get('overlayUrl').value.includes('x'.repeat(43)),true);
  await app.fire('startOpening');await app.settle();assert.equal(app.calls.filter(c=>c.method==='POST').length,1);
});

test('start opening locks other actions during its write and closes only the selected saved hunt',async()=>{
  let release;const gate=new Promise(resolve=>release=resolve),data=initial([bonus('a','First')]);data.hunts.push({...clone(data.hunts[0]),id:'hunt-b',title:'Other hunt'});data.activeId='hunt-b';
  const app=await start({data,mutate:async(body)=>{if(body.action==='start-opening')await gate;}});
  app.fire('startOpening');await app.settle();assert.equal(app.nodes.get('huntSelect').disabled,true);assert.equal(app.nodes.get('rotateToken').disabled,true);assert.equal(app.nodes.get('newHunt').disabled,true);assert.equal(app.nodes.get('backToHunting').disabled,true);assert.equal(app.saved().hunts[1].status,'collecting');assert.equal(app.nodes.get('collectionPhase').hidden,false);
  app.fire('rotateToken');app.fire('newHunt');await app.settle();assert.equal(app.calls.filter(c=>c.method==='POST').length,1);
  release();await app.settle();assert.equal(app.windows()['hunt-b'].closedAt,'2026-11-19T15:00:00.000Z');assert.equal(app.windows()['hunt-a'].closedAt,null);
  assert.equal(app.nodes.get('newHunt').disabled,false);
});

test('back to hunting reopens predictions atomically and preserves previously saved payouts',async()=>{
  const data=initial([bonus('a','First',100),bonus('b','Second')]),app=await start({data});
  await app.fire('startOpening');await app.settle();assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');
  app.field('huntTitle','Continuing the hunt');await app.fire('backToHunting');await app.settle();
  const writes=app.calls.filter(c=>c.method!=='GET');assert.deepEqual(writes.map(c=>c.method),['POST','PUT','POST']);assert.equal(writes[1].body.state.hunts[0].status,'opening');assert.deepEqual(writes[2].body,{action:'back-to-hunting',huntId:'hunt-a',revision:'v3'});
  assert.equal(app.saved().hunts[0].status,'collecting');assert.equal(app.saved().hunts[0].title,'Continuing the hunt');assert.deepEqual(app.saved().hunts[0].rows,data.hunts[0].rows);assert.equal(app.nodes.get('collectionPhase').hidden,false);assert.equal(app.nodes.get('startOpening').hidden,false);assert.equal(app.nodes.get('backToHunting').hidden,true);assert.equal(app.nodes.get('startOpening').textContent,'Continue opening bonuses');assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions open');assert.equal(app.activeElement(),app.nodes.get('newSlotName'));
});

test('a legacy opening hunt shows closed predictions before its first metadata save',async()=>{
  const app=await start({data:initial([bonus('a','First',100),bonus('b','Second')],'opening')});
  assert.equal(app.windows()['hunt-a'].closedAt,null);assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');assert.equal(app.nodes.get('predictionStatus').dataset.state,'closed');assert.equal(app.nodes.get('backToHunting').hidden,false);assert.equal(app.calls.filter(c=>c.method!=='GET').length,0);
  await app.fire('backToHunting');await app.settle();assert.equal(app.saved().hunts[0].status,'collecting');assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions open');assert.equal(app.saved().hunts[0].rows[0].payout,100);
});

test('a lost, failed or conflicting phase response never claims success and requires recovery',async()=>{
  for(const failure of [new Error('Offline'),{status:409},{status:401}]){
    const app=await start({data:initial([bonus('a','First')]),mutate:async body=>body.action==='start-opening'?failure:null});
    await app.fire('startOpening');await app.settle();assert.equal(app.windows()['hunt-a'].closedAt,null);assert.equal(app.nodes.get('startOpening').disabled,true);assert.equal(app.saved().hunts[0].status,'collecting');assert.equal(app.nodes.get('collectionPhase').hidden,false);assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions open');
    assert.equal(app.nodes.get('errorNotice').classList.contains('hidden'),false);assert.doesNotMatch(app.nodes.get('toast').textContent,/Predictions closed/);
    assert.equal(app.nodes.get(failure.status===401?'loginAgain':'reloadRemote').classList.contains('hidden'),false);
    await app.fire('startOpening');await app.fire('backToHunting');await app.fire('saveNow');await app.settle();assert.equal(app.calls.filter(c=>c.method!=='GET').length,1);
  }
});

test('failed return to hunting leaves closed predictions and payouts until the saved version is reloaded',async()=>{
  const app=await start({data:initial([bonus('a','First',100),bonus('b','Second')]),mutate:async body=>body.action==='back-to-hunting'?new Error('Lost response'):null});
  await app.fire('startOpening');await app.settle();await app.fire('backToHunting');await app.settle();
  assert.equal(app.saved().hunts[0].status,'opening');assert.equal(app.nodes.get('openingPhase').hidden,false);assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');assert.equal(app.nodes.get('backToHunting').disabled,true);assert.equal(app.nodes.get('startOpening').hidden,true);assert.equal(app.saved().hunts[0].rows[0].payout,100);assert.doesNotMatch(app.nodes.get('toast').textContent,/Back to hunting/);
  await app.fire('reloadRemote');await app.settle();assert.equal(app.nodes.get('backToHunting').disabled,false);assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');
});

test('reviewing and correcting completed payouts preserves completion and only correction writes state',async()=>{
  const app=await start({data:initial([bonus('a','Only',100)],'opening')});await app.fire('finishHunt');await app.settle();assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');assert.equal(app.nodes.get('backToHunting').hidden,true);
  await app.fire('backToHunting');await app.settle();assert.equal(app.calls.filter(c=>c.method==='POST').length,0);
  const beforeReview=clone(app.saved()),writesBeforeReview=app.calls.filter(c=>c.method!=='GET').length;
  await app.fire('reviewHunt');await app.settle();assert.deepEqual(app.saved(),beforeReview);assert.equal(app.saved().hunts[0].status,'complete');assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');assert.equal(app.calls.filter(c=>c.method!=='GET').length,writesBeforeReview);assert.equal(app.nodes.get('openingPhase').hidden,false);assert.equal(app.nodes.get('completedPhase').hidden,true);assert.equal(app.nodes.get('finishHunt').textContent,'Done reviewing');assert.equal(app.nodes.get('payoutAmount').value,100);
  assert.equal(app.nodes.get('backToHunting').hidden,true);assert.equal(app.nodes.get('backToHunting').disabled,true);await app.fire('backToHunting');await app.settle();assert.equal(app.calls.filter(c=>c.method==='POST').length,0);
  app.field('payoutAmount','125');await app.fire('payoutForm','submit');await app.settle();assert.equal(app.saved().hunts[0].status,'complete');assert.equal(app.saved().hunts[0].rows[0].payout,125);assert.equal(app.calls.filter(c=>c.method!=='GET').length,writesBeforeReview+1);assert.equal(app.calls.at(-1).body.state.hunts[0].status,'complete');assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');
  await app.fire('finishHunt');await app.settle();assert.equal(app.nodes.get('completedPhase').hidden,false);assert.equal(app.nodes.get('openingPhase').hidden,true);assert.match(app.nodes.get('completedSummary').textContent,/125\.00 end balance/);assert.equal(app.calls.filter(c=>c.method!=='GET').length,writesBeforeReview+1);assert.equal(app.activeElement(),app.nodes.get('reviewHunt'));
});

test('failed completed payout correction keeps review and its draft without unfinishing the saved hunt',async()=>{
  const app=await start({data:initial([bonus('a','Only',100)],'complete'),mutate:async(body,count)=>count===1?new Error('Offline'):null});
  await app.fire('reviewHunt');app.field('payoutAmount','140');await app.fire('payoutForm','submit');await app.settle();assert.equal(app.saved().hunts[0].status,'complete');assert.equal(app.saved().hunts[0].rows[0].payout,100);assert.equal(app.nodes.get('openingPhase').hidden,false);assert.equal(app.nodes.get('payoutAmount').value,'140');assert.equal(app.nodes.get('finishHunt').disabled,true);
  await app.fire('retrySave');await app.settle();assert.equal(app.saved().hunts[0].status,'complete');assert.equal(app.saved().hunts[0].rows[0].payout,140);assert.equal(app.nodes.get('finishHunt').textContent,'Done reviewing');assert.equal(app.nodes.get('finishHunt').disabled,false);assert.equal(app.nodes.get('predictionStatus').textContent,'Predictions closed');
});

test('recovering an autosaved draft preserves its original public or private visibility',async()=>{
  for(const visible of [true,false]){
    const data=initial([bonus('a','Only')]),draft=clone(data);draft.settings.public=visible;draft.hunts[0].title='Recovered title';
    const app=await start({data,seedStorage:[['thorshall_hunt_admin_draft_v2',JSON.stringify({state:draft,revision:'v0'})]]});await app.fire('restoreDraft');await app.fire('saveNow');await app.settle();
    assert.equal(app.saved().settings.public,visible);assert.equal(app.saved().hunts[0].title,'Recovered title');assert.equal(app.nodes.get('visibilityBadge').textContent,visible?'Public':'Private');assert.equal(app.calls.filter(c=>c.method==='PUT')[0].body.revision,'v1');
  }
});

test('importing a backup still starts private even when its exported visibility was public',async()=>{
  const app=await start(),backup=initial([bonus('a','Imported')]);backup.hunts[0].title='Imported hunt';app.nodes.get('importFile').files=[{size:1000,text:async()=>JSON.stringify({schema:2,state:backup})}];
  await app.fire('importFile','change');await app.fire('saveNow');await app.settle();assert.equal(app.saved().settings.public,false);assert.equal(app.saved().hunts[0].title,'Imported hunt');assert.equal(app.nodes.get('visibilityBadge').textContent,'Private');
});

test('cancelling a switch away from an unfinished hunt keeps selection, edits, rows and revision untouched',async()=>{
  const data=initial([bonus('a','Live')]);data.hunts.push({...clone(data.hunts[0]),id:'finished-b',title:'Past hunt',status:'complete'});const app=await start({data,confirm:()=>false});
  app.field('newSlotName','Unsubmitted bonus');app.nodes.get('huntSelect').value='finished-b';await app.fire('huntSelect','change');await app.settle();assert.equal(app.nodes.get('huntSelect').value,'hunt-a');assert.equal(app.nodes.get('newSlotName').value,'Unsubmitted bonus');assert.deepEqual(app.saved(),data);assert.equal(app.calls.filter(c=>c.method!=='GET').length,0);assert.equal(app.nodes.get('collectionPhase').hidden,false);assert.equal(app.nodes.get('saveNow').disabled,true);assert.match(app.confirmations[0],/predictions will close permanently/);
  await app.fire('startOpening');await app.settle();assert.deepEqual(app.calls.filter(c=>c.method!=='GET').map(c=>c.body),[{action:'start-opening',huntId:'hunt-a',revision:'v1'}]);
});

test('confirmed library switch saves the chosen active hunt and needs no warning when leaving a completed hunt',async()=>{
  const data=initial([bonus('a','Live')]);data.hunts.push({...clone(data.hunts[0]),id:'finished-b',title:'Past hunt',status:'complete'});const app=await start({data});
  app.nodes.get('huntSelect').value='finished-b';await app.fire('huntSelect','change');await app.fire('saveNow');await app.settle();assert.equal(app.confirmations.length,1);assert.equal(app.saved().activeId,'finished-b');assert.equal(app.nodes.get('completedPhase').hidden,false);
  app.nodes.get('huntSelect').value='hunt-a';await app.fire('huntSelect','change');await app.fire('saveNow');await app.settle();assert.equal(app.confirmations.length,1);assert.equal(app.saved().activeId,'hunt-a');
});

test('a server currency lock explains the existing prediction currency and recovers without claiming another tab saved',async()=>{
  const message='This hunt already has prediction records in USD. Keep that currency, or create a new hunt for EUR.';
  const app=await start({data:initial([bonus('a','Live')]),mutate:async body=>body.state?.hunts[0].currency==='EUR'?{status:409,errorCode:'currency_locked',error:message}:null});
  app.field('huntCurrency','EUR');await app.fire('saveNow');await app.settle();assert.equal(app.saved().hunts[0].currency,'USD');assert.equal(app.nodes.get('errorText').textContent,message+' Load the latest saved version to discard this unsaved currency change.');assert.doesNotMatch(app.nodes.get('errorText').textContent,/Another tab/);assert.equal(app.nodes.get('saveStatus').textContent,'Currency change not saved');assert.equal(app.nodes.get('reloadRemote').classList.contains('hidden'),false);assert.equal(app.nodes.get('huntCurrency').disabled,true);assert.equal(app.storage.has('thorshall_hunt_admin_draft_v2'),true);
  await app.fire('reloadRemote');await app.settle();assert.equal(app.nodes.get('huntCurrency').value,'USD');assert.equal(app.nodes.get('huntCurrency').disabled,false);assert.equal(app.nodes.get('errorNotice').classList.contains('hidden'),true);assert.equal(app.calls.filter(c=>c.method==='PUT').length,1);
});

test('reloading after a lost committed phase response adopts the saved phase and prediction status',async()=>{
  for(const action of ['start-opening','back-to-hunting']){
    let lost=false;const app=await start({data:initial([bonus('a','First',100),bonus('b','Second')]),mutate:async body=>{if(body.action===action&&!lost){lost=true;return{afterCommitError:new Error('Response lost')};}}});
    await app.fire('startOpening');await app.settle();
    if(action==='back-to-hunting'){await app.fire('backToHunting');await app.settle();}
    const opening=action==='start-opening';assert.equal(app.saved().hunts[0].status,opening?'opening':'collecting');assert.equal(app.nodes.get(opening?'collectionPhase':'openingPhase').hidden,false);assert.equal(app.nodes.get(opening?'startOpening':'backToHunting').disabled,true);assert.equal(app.nodes.get('reloadRemote').classList.contains('hidden'),false);
    await app.fire('reloadRemote');await app.settle();assert.equal(app.nodes.get(opening?'openingPhase':'collectionPhase').hidden,false);assert.equal(app.nodes.get('predictionStatus').textContent,opening?'Predictions closed':'Predictions open');assert.equal(app.saved().hunts[0].rows[0].payout,100);assert.equal(app.nodes.get(opening?'backToHunting':'startOpening').disabled,false);
  }
});

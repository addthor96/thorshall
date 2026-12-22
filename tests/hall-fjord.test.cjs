'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..','assets',file),'utf8');
const animation=read('hall-fjord.js');
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('a failed giveaway refresh shows a status in place, and a reported zero is a real amount',async()=>{
  let refresh, data;
  const output={textContent:'—',classList:{toggle(){}},
    replaceChildren(...spans){this.textContent=spans.map(s=>s.textContent).join('');}};
  const status={hidden:true}, counter={toggleAttribute(name,on){this[name]=on;}};
  const elements={'hall-total':output,'total-status':status,giveaways:counter};
  vm.runInNewContext(read('hall-home.js'),{
    document:{getElementById:id=>elements[id],createElement:()=>({}),addEventListener(){}},
    window:{addEventListener(){}},location:{search:'?motion=off',hash:''},URLSearchParams,
    AbortController,setTimeout(fn,ms){if(ms===60000)refresh=fn;},clearTimeout(){},
    async fetch(){if(!data)throw Error('Offline');return {ok:true,json:async()=>data};}
  });
  await settle();
  const check=amount=>{
    assert.equal(output.textContent,amount);
    assert.equal(status.hidden,amount!=='—');
    assert.equal(counter['data-unavailable'],amount==='—');
  };
  check('—');
  data={available:true,currency:'USD',totalMinor:0};
  await refresh();check('$0.00');
  data=null;
  await refresh();check('—');
  data={available:true,currency:'USD',totalMinor:203300};
  await refresh();check('$2,033.00');
  const css=read('hall-home.css');
  assert.doesNotMatch(css,/\.th-counter\[data-unavailable\]\s*\{[^}]*visibility:\s*hidden/);
  for(const id of ['hall-total','total-status'])assert.match(css,new RegExp('#'+id+'\\s*\\{[^}]*grid-area:2/1'));
});

async function giveawayCounter({totalMinor=203347,random=.25,reduced=false,search=''}={}) {
  const frames=new Map(), events={};
  let clock=100, sequence=0, poll;
  const output={
    children:['—'], classList:{toggle(){}}, attributes:{},
    setAttribute(name,value){this.attributes[name]=value;},
    removeAttribute(name){delete this.attributes[name];},
    replaceChildren(...children){this.children=children;},
    get textContent(){return this.children.map(child=>child.textContent ?? child).join('');},
    set textContent(value){this.children=[value];}
  };
  const nodes={'hall-total':output,'total-status':{hidden:true},giveaways:{toggleAttribute(){}}};
  const document={
    hidden:false,getElementById:id=>nodes[id],querySelector:()=>null,createElement:()=>({setAttribute(){}}),
    addEventListener(type,fn){events[type]=fn;}
  };
  const preference={
    matches:reduced,
    addEventListener(type,fn){events[type]=fn;},
    removeEventListener(type,fn){if(events[type]===fn)delete events[type];}
  };
  const window={
    addEventListener(){},matchMedia:()=>preference,performance:{now:()=>clock},
    requestAnimationFrame(fn){frames.set(++sequence,fn);return sequence;},
    cancelAnimationFrame(id){frames.delete(id);}
  };
  vm.runInNewContext(read('hall-home.js'),{
    window,...window,document,location:{search,hash:''},URLSearchParams,navigator:{},AbortController,
    Math:Object.assign(Object.create(Math),{random:()=>random}),
    setTimeout(fn,ms){if(ms===60000)poll=fn;},clearTimeout(){},
    async fetch(){return {ok:true,json:async()=>({available:true,currency:'USD',totalMinor})};}
  });
  await settle();
  return {
    frames,output,
    tick(ms){
      clock+=ms;
      for(const [id,fn] of [...frames])if(frames.delete(id))fn(clock);
    },
    poll(next=totalMinor){totalMinor=next;return poll();},
    reduce(){preference.matches=true;events.change?.(preference);},
    visibility(hidden){document.hidden=hidden;events.visibilitychange();}
  };
}

test('the first giveaway total counts up from a random lower value, settles to exact cents and stays put on refresh',async()=>{
  const starts=[];
  for(const random of [.1,.9]) {
    const counter=await giveawayCounter({random});
    const cents=()=>{
      const value=counter.output.textContent;
      assert.match(value,/^\$[\d,]+\.\d\d$/);
      return Number(value.replace(/[$,.]/g,''));
    };
    counter.tick(0);
    const start=cents();
    starts.push(start);
    assert.ok(start>=0 && start<203347);
    let last=start, intermediate=false;
    for(let time=0;time<2200;time+=50){
      counter.tick(50);
      const current=cents();
      assert.ok(current>=last && current<=203347);
      if(current>start && current<203347)intermediate=true;
      last=current;
    }
    assert.ok(intermediate);
    assert.equal(counter.output.textContent,'$2,033.47');
    assert.equal(counter.frames.size,0);
    await counter.poll();
    assert.equal(counter.output.textContent,'$2,033.47');
    assert.equal(counter.frames.size,0);
  }
  assert.notEqual(starts[0],starts[1]);
});

test('motion preferences and a verified zero show the final giveaway total immediately',async()=>{
  for(const options of [{reduced:true},{search:'?motion=off'},{totalMinor:0}]) {
    const counter=await giveawayCounter(options);
    assert.equal(counter.frames.size,0);
    assert.equal(counter.output.textContent,options.totalMinor===0?'$0.00':'$2,033.47');
  }
});

test('a single cent never rounds up to a dollar, and a motion change settles an active count immediately',async()=>{
  const penny=await giveawayCounter({totalMinor:1,random:.99});
  penny.tick(0);
  assert.match(penny.output.textContent,/^\$0\.0[01]$/);
  penny.tick(2200);
  assert.equal(penny.output.textContent,'$0.01');
  assert.equal(penny.frames.size,0);

  const counter=await giveawayCounter();
  counter.tick(0);
  counter.tick(100);
  assert.equal(counter.output.attributes['aria-busy'],'true');
  assert.notEqual(counter.output.textContent,'$2,033.47');
  counter.reduce();
  assert.equal(counter.output.textContent,'$2,033.47');
  assert.equal(counter.frames.size,0);
  assert.notEqual(counter.output.attributes['aria-busy'],'true');
});

test('an invalid giveaway amount never generates a fake total or consumes the first verified animation',async()=>{
  const counter=await giveawayCounter({totalMinor:-1});
  assert.equal(counter.output.textContent,'—');
  assert.equal(counter.frames.size,0);
  await counter.poll(203347);
  assert.ok(counter.frames.size>0);
  counter.tick(0);
  counter.tick(2200);
  assert.equal(counter.output.textContent,'$2,033.47');
  assert.equal(counter.frames.size,0);
});

test('hiding the tab finishes the giveaway count and returning does not replay it',async()=>{
  const counter=await giveawayCounter();
  counter.tick(0);
  counter.tick(100);
  assert.ok(counter.frames.size>0);
  assert.notEqual(counter.output.textContent,'$2,033.47');
  counter.visibility(true);
  assert.equal(counter.frames.size,0);
  assert.equal(counter.output.textContent,'$2,033.47');
  counter.visibility(false);
  await settle();
  assert.equal(counter.frames.size,0);
  assert.equal(counter.output.textContent,'$2,033.47');
});

test('loading waits for page load and idle time and respects motion preferences',async()=>{
  for(const option of ['default','off','mist','reduced','saver']) {
    let idle, load, change, finish, imported=0, started=0, mist=false;
    const reduced={matches:option==='reduced',addEventListener(key,cb,options){
      assert.equal(key,'change');assert.equal(options.once,true);change=cb;
    }};
    const main={setAttribute(){mist=true;}};
    const doc={getElementById:()=>main,querySelector:()=>({}),addEventListener(){}};
    const win={matchMedia(){},ResizeObserver(){},IntersectionObserver(){},
      addEventListener(key,cb){if(key==='load')load=cb;},requestIdleCallback(cb){idle=cb;}};
    vm.runInNewContext(read('hall-home.js').replace(/import\([^)]+\)/,'loadAnimation()'),{
      document:doc,window:win,URLSearchParams,location:{search:'?motion='+option,hash:''},
      navigator:{connection:{saveData:option==='saver'}},matchMedia:()=>reduced,
      AbortController,setTimeout(){},clearTimeout(){},fetch:()=>new Promise(()=>{}),
      loadAnimation:()=>{imported++;return new Promise(resolve=>{finish=()=>resolve({start(){started++;}});});}
    });
    assert.equal(mist,option!=='off');
    assert.equal(idle,undefined);
    load?.();
    assert.equal(imported,0);
    idle?.();
    assert.equal(imported,option==='default'?1:0);
    if (option==='reduced') {
      assert.equal(idle,undefined);
      reduced.matches=false;change();
      assert.equal(imported,0);
      reduced.matches=true;idle(); // Changed again while waiting for an idle slot.
      assert.equal(imported,0);
      reduced.matches=false;change();idle();
      assert.equal(imported,1);
      reduced.matches=true;finish();await settle(); // Changed while the module loaded.
      assert.equal(started,0);
      reduced.matches=false;change();idle();finish();await settle();
      assert.equal(started,1);
    }
  }
});

for (const preview of [false,true]) test('fjord effects realign, pause and resume '+(preview?'with shore wash':'without changing the live shoreline'),()=>{
  const events={}, frames=new Map();
  let serial=0, view, resize, width=1440, height=648, position='64% 27%', paints=0;
  const waterDraws=new Map();
  const target={addEventListener(key,fn){events[key]=fn;},removeEventListener(key){delete events[key];}};
  const photo={...target,naturalWidth:2023,naturalHeight:777,getBoundingClientRect:()=>({width,height})};
  const scene={querySelector:s=>s==='picture img'?photo:scene.root,append:child=>{scene.root=child;}};
  const gradient={addColorStop(){}};
  const makePixels=(w,h)=>({data:new Uint8ClampedArray(w*h*4)});
  const doc={...target,documentElement:{dataset:preview?{hallPreview:'1'}:{}},createElement:()=>({
    style:{},children:[],append(child){this.children.push(child);},replaceChildren(){this.children=[];},
    animate(keys,options){
      this.motion={keys,options,playState:'running',
        play(){this.playState='running';},pause(){this.playState='paused';},cancel(){this.playState='idle';}};
      return this.motion;
    },
    getContext(){return {canvas:this,createImageData:makePixels,getImageData:(x,y,w,h)=>makePixels(w,h),
      createRadialGradient:()=>gradient,createLinearGradient:()=>gradient,putImageData(){paints++;},
      drawImage(){
        if (['fjord-skylight','fjord-firelight'].includes(this.canvas.className)) {
          waterDraws.set(this.canvas,(waterDraws.get(this.canvas)||0)+1);
        }
      },clearRect(){},fillRect(){},beginPath(){},closePath(){},lineTo(){},clip(){},translate(){},scale(){}};}
  })};
  const start=vm.runInNewContext(animation.replace('export function start','function start')+'\nstart;',{
    document:doc,getComputedStyle:()=>({objectPosition:position}),performance:{now:()=>0},
    IntersectionObserver:class{constructor(cb){view=cb;} observe(){}},
    ResizeObserver:class{constructor(cb){resize=cb;} observe(){}},
    requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial;},cancelAnimationFrame:id=>frames.delete(id)
  });
  const step=t=>{const [id,cb]=frames.entries().next().value;frames.delete(id);cb(t);};
  const reduced={...target,matches:false};
  start(scene,reduced);
  assert.equal(frames.size,0);
  view([{isIntersecting:true}]);
  const root=scene.root;
  function checkWash(count,left,top,right,bottom) {
    const wash=root.children.find(n=>n.className==='fjord-wash');
    assert.equal(root.children.length,preview?8:7);
    assert.equal(Boolean(wash),preview);
    if(!preview)return [];
    assert.equal(wash.children.length,count);
    for (const strip of wash.children) {
      const x=Number(strip.style.cssText.match(/left:([\d.]+)px/)[1]);
      const y=Number(strip.style.cssText.match(/top:([\d.]+)px/)[1]);
      assert.ok(x>=left && y>=top && x+strip.width<=right && y+strip.height<=bottom);
      const {keys,options}=strip.motion;
      assert.equal(options.iterations,Infinity);
      assert.equal(keys[0].opacity,0);
      assert.equal(keys.at(-1).opacity,0);
      assert.ok(keys.some(frame=>frame.transform==='translate3d(0px,0px,0)' && frame.opacity>.8));
      assert.ok(keys.every(frame=>/^translate3d/.test(frame.transform)));
    }
    return wash.children.map(strip=>strip.motion);
  }
  function checkWater(w,h) {
    const water=root.children.find(n=>n.className==='fjord-ripples');
    assert.match(water.style.cssText,/clip-path:polygon/);
    const lights=water.children.filter(c=>c.className==='fjord-firelight');
    const sky=water.children.filter(c=>c.className==='fjord-skylight');
    assert.equal(lights.length,w===1086?5:3);
    assert.ok(sky.length>4);
    for (const patch of water.children) {
      const {keys,options}=patch.motion;
      assert.ok(waterDraws.get(patch)>0);
      assert.ok(patch.width<=256 && patch.height<h,'each ripple is local');
      assert.equal(options.iterations,Infinity);
      assert.ok(options.duration>=5500 && options.duration<=8000);
      assert.ok(options.delay<=0 && options.delay>=-options.duration);
      assert.deepEqual(keys[0],keys.at(-1),'each ripple returns to the same position and light level');
      const phone=w===1086, screenScale=phone?375/w:.75;
      const samples=keys.map(frame=>{
        assert.ok(frame.opacity>0 && frame.opacity<1);
        const parts=frame.transform.match(/^translate3d\(([^,]+)px,([^,]+)px,0\) scaleX\(([^)]+)\)$/);
        assert.ok(parts);
        const [,dx,dy,scale]=parts.map(Number);
        const edge=Math.abs(dx)+Math.abs(scale-1)*patch.width/2;
        assert.ok(edge*screenScale<9,'crests stay near their anchor');
        return [dx*screenScale,dy*screenScale];
      });
      const travel=axis=>{
        const points=samples.map(point=>point[axis]);
        return Math.max(...points)-Math.min(...points);
      };
      assert.ok(travel(1)>2.5 && travel(1)<4.5,'crests lift visibly at normal zoom');
      if (patch.className==='fjord-skylight') {
        assert.ok(travel(0)>5 && travel(0)<8,'short, visible ripples in open water');
      } else {
        assert.ok(travel(0)<3,'reflections stay beneath the lights');
      }
      const stepSeconds=options.duration/1000/(samples.length-1);
      for (let i=1;i<samples.length;i++) {
        const [x,y]=samples[i], [prevX,prevY]=samples[i-1];
        assert.ok(Math.hypot(x-prevX,y-prevY)/stepSeconds<4.5,'no sudden or rapid drift');
      }
    }
    return water.children.map(sheet=>sheet.motion);
  }
  const desktop=[...checkWash(5,850,642,1186,700),...checkWater(1180,192)];
  const desktopDraws=new Map(waterDraws);
  assert.equal(root.children.filter(n=>n.className==='fjord-flame').length,4);
  assert.equal(root.children.filter(n=>n.className==='fjord-banner').length,2);
  assert.equal(root.children.filter(n=>n.className==='fjord-ripples').length,1);
  assert.ok(Math.abs(parseFloat(root.style.left)-(width-2023*height/777)*.64)<.001);
  step(10);step(26);step(44);
  assert.equal(paints,12);
  width=1366;resize();events.load();
  assert.deepEqual(waterDraws,desktopDraws,'desktop water stays cached during fire frames and resizing');
  width=375;height=500;position='50% 50%';
  photo.naturalWidth=1086;photo.naturalHeight=1448;resize();events.load();
  assert.ok(desktop.every(wave=>wave.playState==='idle'));
  const portrait=[...checkWash(7,500,850,1086,955),...checkWater(1086,330)];
  assert.ok(Math.abs(parseFloat(root.style.left))<.001);
  assert.equal(frames.size,1);
  step(75);
  assert.equal(paints,18);
  const water=root.children.find(n=>n.className==='fjord-ripples');
  const initialDraws=new Map(waterDraws);
  for(const w of [320,390,430,640]){
    width=w;height=w*4/3;resize();
    step(w*2);step(w*2+8);step(w*2+34);
    assert.equal(root.children.find(n=>n.className==='fjord-ripples'),water);
    assert.equal(frames.size,1);
  }
  assert.ok(paints>18);
  for(const change of [value=>{doc.hidden=value;events.visibilitychange();},
    value=>{reduced.matches=value;events.change();},value=>view([{isIntersecting:!value}])]){
    change(true);assert.equal(frames.size,0);assert.equal(root.hidden,true);
    assert.ok(portrait.every(wave=>wave.playState==='paused'));
    change(false);assert.equal(frames.size,1);assert.equal(root.hidden,false);
    assert.ok(portrait.every(wave=>wave.playState==='running'));
  }
  step(5000);
  assert.deepEqual(waterDraws,initialDraws,'mobile water must not repaint with the fire loop');
  photo.naturalWidth=2023;photo.naturalHeight=777;events.load();
  assert.ok(portrait.every(wave=>wave.playState==='idle'));
  checkWash(5,850,642,1186,700);
  const returning=checkWater(1180,192);
  photo.naturalWidth=400;events.load();
  assert.equal(frames.size,0);
  assert.equal(root.hidden,true);
  assert.ok(returning.every(wave=>wave.playState==='paused'));
});

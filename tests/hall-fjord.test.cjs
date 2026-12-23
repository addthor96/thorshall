'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..','assets',file),'utf8');
const animation=read('hall-fjord.js');
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('the breeze sways each split hem smoothly while the seam and scenery stay put',()=>{
  let original,frame;
  const pixels=(w,h)=>({data:new Uint8ClampedArray(w*h*4)});
  const document={createElement:()=>({
    style:{},getContext(){return {
      canvas:this,createImageData:pixels,
      drawImage(photo,left,top,w,h){
        // Paint a solid green silhouette on striped red scenery, independently
        // of the renderer's scanlines, so motion and ghost edges are measurable.
        original=pixels(w,h);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const px=x+left+.5,py=y+top+.5;
          let inside=false, [ax,ay]=photo.outline.at(-1);
          for(const [bx,by] of photo.outline){
            if((ay>py)!==(by>py) && px<ax+(py-ay)*(bx-ax)/(by-ay))inside=!inside;
            ax=bx;ay=by;
          }
          const p=4*(y*w+x);
          original.data[p]=inside?0:150+(x%3)*50;
          original.data[p+1]=inside?200:0;
          original.data[p+3]=255;
        }
      },
      getImageData(){return original;},
      putImageData(image){frame=image.data;}
    };}
  })};
  const {banner,desktop,portrait}=vm.runInNewContext(
    animation.replace('export function start','function start')+'\n({banner,desktop,portrait})',{document,Math});
  for(const layout of [desktop,portrait])layout.flags.forEach((outline,index)=>{
    let canvas;
    const photo={outline,naturalWidth:layout.width};
    const draw=banner({append(el){canvas=el;}},photo,outline,index);
    const {width:w,height:h}=canvas;
    const green=(p)=>original.data[p+1]+(frame[p+1]-original.data[p+1])*frame[p+3]/255;
    const travel=[],body=[],spacing=[],length=[];
    const range=values=>Math.max(...values)-Math.min(...values);
    const crossing=(row,x)=>x+1-(green(4*(row+x))+green(4*(row+x-1)))/200;
    const pole=outline.at(-1)[0]+1-(Math.min(...outline.map(p=>p[0]))-10);
    // Each artwork has a clear gap between two or more tails at this row.
    const row=Math.floor(h*.78)*w;
    let expected=0;
    for(let x=1;x<w;x++){
      const p=4*(row+x);
      if(original.data[p+1]&&!original.data[p-3])expected++;
    }
    assert.ok(expected>=2);
    for(let n=0;n<=120;n++){
      const t=n/30;
      draw(t,.65+.34*Math.sin(t*1.68)+.19*Math.sin(t*3.07));
      let runs=0,soft=0,inCloth=false;
      for(let x=0;x<w;x++){
        assert.equal(frame[x*4+3],0,'the top seam must stay fixed');
        const p=4*(row+x),value=green(p);
        if(value>100&&!inCloth)runs++;
        if(value>8&&value<165)soft++;
        if(value>165&&green(p-4)>165&&green(p+4)>165)assert.equal(frame[p],0,'scenery leaked into the fabric');
        inCloth=value>100;
      }
      assert.equal(runs,expected,'a tail disappeared or left a ghost');
      assert.ok(soft<=2*expected,'at most one antialiased pixel per edge');
      // Track both tips separately, plus the cloth around the embroidery.
      let x=0;
      while(x<w && green(4*(row+x))<100)x++;
      const pos=crossing(row,x);
      if(n)assert.ok(Math.abs(pos-travel.at(-1))<.8,'a frame jumped');
      travel.push(pos);
      while(x<w && green(4*(row+x))>=100)x++;
      while(x<w && green(4*(row+x))<100)x++;
      spacing.push(crossing(row,x)-pos);
      const mid=Math.floor(h*.36)*w;
      x=0;
      while(x<w && green(4*(mid+x))<100)x++;
      body.push(crossing(mid,x));
      let last=h-1;
      for(;last>=h-6;last--){
        let visible=false;
        for(let col=0;col<w;col++)if(green(4*(last*w+col))>50){visible=true;break;}
        if(visible)break;
      }
      length.push(last);
      for(let y=0;y<h;y++)assert.equal(frame[4*(y*w+pole)+3],0,'the pole stays still');
      if(n%30===0)for(let y=0;y<h;y++){
        let lo=0,hi=w-1;
        while(lo<w&&!original.data[4*(y*w+lo)+1])lo++;
        while(hi>=0&&!original.data[4*(y*w+hi)+1])hi--;
        if(hi<lo)continue;
        for(let col=0;col<w;col++)if(col<lo-9||col>hi+9)
          assert.equal(frame[4*(y*w+col)+3],0,'background outside the sweep changed');
      }
    }
    const sweep=range(travel);
    assert.ok(sweep>=6 && sweep<=13,'the breeze should gently move the silhouette');
    assert.ok(range(body)>3.5 && range(body)<8,'the upper cloth should flex gently');
    assert.ok(range(spacing)>1.5,'the free ends must not move in lockstep');
    assert.ok(range(length)>=2 && range(length)<=4,'the trailing tip lifts and settles');
  });
});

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

test('the three wave fields advance separately and the photo is uploaded only on layout changes',()=>{
  const uploads=[], phases=new Map(), frames=[], crops=[];
  const noop=()=>{}, make=()=>({});
  const gl={
    createProgram:make,createShader:make,createBuffer:make,createTexture:make,
    getProgramParameter:()=>true,getAttribLocation:()=>0,getUniformLocation:(_,name)=>name,
    isContextLost:()=>false,getError:()=>0,NO_ERROR:0,TEXTURE0:0,
    texImage2D(...args){uploads.push(args.at(-1));},
    uniform2f(name,x,y){phases.set(name,[x,y]);},
    drawArrays(){frames.push(new Map(phases));}
  };
  for(const name of ['shaderSource','compileShader','attachShader','deleteShader','linkProgram','useProgram',
    'bindBuffer','bufferData','enableVertexAttribArray','vertexAttribPointer','activeTexture','bindTexture',
    'texParameteri','uniform1i','uniform1f','viewport'])gl[name]=noop;
  const photo={}, root={append(canvas){this.canvas=canvas;}};
  const document={createElement(){return {style:{},getContext(type){
    if(type==='webgl')return gl;
    return {canvas:this,scale:noop,beginPath:noop,lineTo:noop,closePath:noop,clip:noop,stroke:noop,
      drawImage(image,...args){assert.equal(image,photo);crops.push(args.slice(0,4));}};
  }}}};
  const {waterRenderer,desktop,portrait}=vm.runInNewContext(
    animation.replace('export function start','function start')+'\n({waterRenderer,desktop,portrait})',{document});
  const mount=waterRenderer(), draw=mount(root,portrait,photo), canvas=root.canvas;
  for(const t of [0,1/60,2/60])draw(t);
  assert.equal(uploads.length,2);
  assert.equal(frames.length,3);
  assert.equal(frames[0].size,3);
  for(const field of frames[0].keys()){
    assert.notDeepEqual(frames[0].get(field),frames[1].get(field));
    assert.notDeepEqual(frames[1].get(field),frames[2].get(field));
  }
  const drift=[...frames[1].values()].map(([,y])=>y);
  assert.equal(new Set(drift).size,3);
  assert.ok(Math.min(...drift)<0 && Math.max(...drift)>0);
  mount(root,desktop,photo)(4);
  assert.equal(root.canvas,canvas);
  assert.equal(uploads.length,3);
  assert.deepEqual(crops,[[0,740,1086,330],[0,585,1180,192]]);
});

for (const preview of [false,true]) test('fjord effects realign, pause and resume '+(preview?'with shore wash':'without changing the live shoreline'),()=>{
  const events={}, frames=new Map();
  let serial=0, view, resize, width=1440, height=648, position='64% 27%';
  let clock=0,cost=0,firePaints=0,bannerPaints=0;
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
    getContext(type){
      if(type!=='2d')return null;
      return {canvas:this,createImageData:makePixels,getImageData:(x,y,w,h)=>{
        const frame=makePixels(w,h);
        for(let i=3;i<frame.data.length;i+=4)frame.data[i]=255;
        return frame;
      },
      createRadialGradient:()=>gradient,createLinearGradient:()=>gradient,putImageData(frame){
        if (this.canvas.className==='fjord-banner') {bannerPaints++;return;}
        if (this.canvas.className!=='fjord-ripples') {firePaints++;return;}
        const draws=waterDraws.get(this.canvas)||[];
        draws.push(frame.data.slice());
        waterDraws.set(this.canvas,draws);
      },drawImage(){},stroke(){},clearRect(){},fillRect(){},beginPath(){},closePath(){},lineTo(){},clip(){},translate(){},scale(){}};}
  })};
  const start=vm.runInNewContext(animation.replace('export function start','function start')+'\nstart;',{
    document:doc,getComputedStyle:()=>({objectPosition:position}),performance:{now:()=>clock+=cost},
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
  function checkWater(w,h,density) {
    const water=root.children.find(n=>n.className==='fjord-ripples');
    assert.equal(water.width,Math.round(w*density));
    assert.equal(water.height,Math.round(h*density));
    assert.equal(water.children.length,0);
    return water;
  }
  const desktop=checkWash(5,850,642,1186,700);
  const wide=checkWater(1180,192,.44);
  assert.equal(root.children.filter(n=>n.className==='fjord-flame').length,4);
  assert.equal(root.children.filter(n=>n.className==='fjord-banner').length,2);
  assert.equal(root.children.filter(n=>n.className==='fjord-ripples').length,1);
  assert.ok(Math.abs(parseFloat(root.style.left)-(width-2023*height/777)*.64)<.001);
  step(10);step(26);
  assert.equal(firePaints,4);
  assert.equal(bannerPaints,4,'only banners draw on the intermediate frame');
  assert.equal(waterDraws.get(wide).length,1);
  step(44);
  const draws=waterDraws.get(wide);
  assert.equal(draws.length,2);
  assert.notDeepEqual(draws[0],draws[1]);
  assert.equal(firePaints,8);
  assert.equal(bannerPaints,6);
  width=1366;resize();events.load();
  assert.equal(checkWater(1180,192,.44),wide);
  width=375;height=500;position='50% 50%';
  photo.naturalWidth=1086;photo.naturalHeight=1448;resize();events.load();
  assert.ok(desktop.every(wave=>wave.playState==='idle'));
  const portrait=checkWash(7,500,850,1086,955);
  const water=checkWater(1086,330,.34);
  assert.ok(Math.abs(parseFloat(root.style.left))<.001);
  assert.equal(frames.size,1);
  cost=40;
  step(75);step(91);
  cost=0;
  assert.equal(firePaints,12);
  assert.equal(bannerPaints,8,'skip extra frames under load');
  const mobileDraws=waterDraws.get(water);
  assert.equal(mobileDraws.length,1);
  for(const w of [320,390,430,640]){
    width=w;height=w*4/3;resize();
    step(w*2);step(w*2+8);step(w*2+34);
    assert.equal(root.children.find(n=>n.className==='fjord-ripples'),water);
    assert.equal(frames.size,1);
  }
  assert.ok(firePaints>12 && bannerPaints>8);
  for(const change of [value=>{doc.hidden=value;events.visibilitychange();},
    value=>{reduced.matches=value;events.change();},value=>view([{isIntersecting:!value}])]){
    change(true);assert.equal(frames.size,0);assert.equal(root.hidden,true);
    assert.ok(portrait.every(wave=>wave.playState==='paused'));
    change(false);assert.equal(frames.size,1);assert.equal(root.hidden,false);
    assert.ok(portrait.every(wave=>wave.playState==='running'));
  }
  step(5000);
  assert.equal(mobileDraws.length,10);
  assert.notDeepEqual(mobileDraws[0],mobileDraws.at(-1));
  assert.equal(draws.length,2,'old canvas stays stopped after a layout switch');
  photo.naturalWidth=2023;photo.naturalHeight=777;events.load();
  assert.ok(portrait.every(wave=>wave.playState==='idle'));
  checkWash(5,850,642,1186,700);
  const returning=checkWater(1180,192,.44);
  photo.naturalWidth=400;events.load();
  assert.equal(frames.size,0);
  assert.equal(root.hidden,true);
  assert.equal(waterDraws.has(returning),false);
});

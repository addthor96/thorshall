// A few small surfaces over the existing photograph. Coordinates are in the
// original WebP pixels. The different portrait composition has its own anchors.
const desktop = {
  width:2023, height:777,
  fires:[[1436,441,.81],[1655,440,.83],[1392,535,1],[1762,536,1]],
  flags:[
    [[282,1252,1295],[325,1250,1293],[355,1245,1290],[380,1231,1281],
     [400,1211,1260],[425,1194,1227],[441,1194,1206]],
    [[237,1881,1943],[320,1879,1943],[368,1872,1938],[396,1860,1930],
     [425,1849,1910],[449,1854,1904],[480,1872,1882]]
  ],
  water:[0,585,1180,192],
  shore:[[0,599],[760,586],[928,585],[900,615],[854,649],[960,670],[1178,693],[1134,777],[0,777]],
  // Short spans along the foot of each ledge: left x/y, right x/y.
  ledges:[[858,652,921,655],[930,667,996,671],[986,671,1058,673],
          [1059,680,1128,684],[1122,684,1185,685]],
  reflections:[[853,648],[1036,675],[1123,688]]
};
const portrait = {
  width:1086, height:1448,
  fires:[[671,644,.57],[826,642,.60],[643,706,.72],[900,706,.72]],
  flags:[
    [[531,546,575],[575,544,575],[600,534,570],[620,519,553],
     [635,505,530],[648,506,515]],
    [[505,984,1029],[565,982,1029],[605,975,1025],[625,970,1013],
     [645,965,1004],[675,981,988]]
  ],
  water:[0,740,1086,330],
  shore:[[0,747],[345,740],[298,793],[473,826],[453,861],[650,890],[1086,941],[1086,1070],[0,1070]],
  ledges:[[503,861,601,872],[591,871,677,879],[674,881,741,886],
          [733,889,794,895],[792,898,898,906],[883,905,962,913],[959,917,1085,932]],
  reflections:[[297,770],[415,820],[466,844],[641,897],[903,935]]
};
const { sin, cos, PI, min, max } = Math;
const clamp = x => min(1, max(0, x));
const smooth = x => { x = clamp(x); return x*x*(3-2*x); };
function surface(w,h,read = false) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const ctx = el.getContext('2d', {willReadFrequently:read});
  if (!ctx) throw new Error('Canvas unavailable');
  return ctx;
}
function layer(root, name, x, y, w, h, density = 1) {
  const ctx = surface(Math.round(w*density), Math.round(h*density));
  const el = ctx.canvas;
  el.className = 'fjord-' + name;
  el.style.cssText = 'position:absolute;left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px';
  root.append(el);
  return ctx;
}

// Smooth, tileable value noise. Two scales rise through each fire at different
// speeds. Heat falls off with height and the wind bends the cooler tips first.
const noiseGrid = Float32Array.from({length:4096}, () => Math.random() - .5);
function noise(x,y) {
  const i = Math.floor(x), j = Math.floor(y), a = smooth(x-i), b = smooth(y-j);
  const x0 = i & 63, x1 = (i+1) & 63, y0 = (j & 63)*64, y1 = ((j+1) & 63)*64;
  return (noiseGrid[y0+x0]*(1-a) + noiseGrid[y0+x1]*a)*(1-b) +
         (noiseGrid[y1+x0]*(1-a) + noiseGrid[y1+x1]*a)*b;
}
function brazier(root, [x,y,size], index) {
  const ctx = layer(root,'flame',x-64*size,y-90*size,128*size,112*size);
  ctx.scale(ctx.canvas.width/128,ctx.canvas.height/112);
  const plume = surface(48,48);
  const heat = plume.createImageData(48,48), pixels = heat.data;
  const halo = ctx.createRadialGradient(64,80,1,64,80,58);
  halo.addColorStop(0,'rgba(255,184,63,.6)');
  halo.addColorStop(.48,'rgba(255,112,15,.24)');
  halo.addColorStop(1,'rgba(255,85,6,0)');
  return (time,wind) => {
    const t = time + index*17.67;
    const pulse = .82 + noise(9,t*3.9)*.37 + noise(4,t*8.8)*.21;
    ctx.clearRect(0,0,128,112);
    ctx.globalAlpha = clamp(pulse*.93);
    ctx.fillStyle = halo;
    ctx.fillRect(0,0,128,112);
    ctx.globalAlpha = 1;
    for (let row=0;row<48;row++) {
      const h = (47-row)/47, rise = h*3.6-t*5.1;
      const sway = h*(noise(5,rise)*.56 - wind*.22);
      const core = clamp(1-h*3.5);
      for (let col=0;col<48;col++) {
        const u = (col-23.5)/23.5-sway;
        const eddy = noise(u*4.4+17,rise)*.79 + noise(u*9.1+5,rise*1.95)*.41;
        const temp = pulse - h*1.14 - Math.abs(u)*1.28 + eddy + core*.23;
        const p = (row*48+col)*4;
        pixels[p] = 255;
        pixels[p+1] = 83 + temp*302;
        pixels[p+2] = (temp-.33)*345;
        pixels[p+3] = smooth((temp+.1)*2.45)*239*clamp((1-h)*6)*clamp((1-Math.abs(u))*5);
      }
    }
    plume.putImageData(heat,0,0);
    ctx.drawImage(plume.canvas,34,33,60,57);
    // Stagger a handful of pinprick embers. No new particles are allocated.
    ctx.fillStyle = '#ffca67';
    for (let k=0;k<5;k++) {
      const age = (t*(.53+k*.079)+k*.372)%1;
      ctx.globalAlpha = .78*sin(age*PI)**2;
      ctx.fillRect(64+sin(k*41)*14+sin(t*6+k)*2-age*wind*13,80-age*(48+6*k),1.25,2);
    }
  };
}

// The crossbar stays fixed. A travelling fold in the hanging fabric changes
// its depth, projected width and lighting, with most motion at the split hem.
function banner(root, photo, outline, index) {
  const left = min(...outline.map(p=>p[1]))-12, top = outline[0][0];
  const w = max(...outline.map(p=>p[2]))-left+4, h = outline.at(-1)[0]-top+6;
  const ctx = layer(root,'banner',left,top,w,h);
  const texture = surface(w,h,true);
  texture.drawImage(photo,left,top,w,h,0,0,w,h);
  const src = texture.getImageData(0,0,w,h).data;
  const frame = ctx.createImageData(w,h), dst = frame.data;
  const rows = [];
  let segment = 1;
  for (let y=0;y<h;y++) {
    while (segment < outline.length-1 && top+y>outline[segment][0]) segment++;
    const a=outline[segment-1], b=outline[segment], f=clamp((top+y-a[0])/(b[0]-a[0]));
    const lo=a[1]+(b[1]-a[1])*f-left, hi=a[2]+(b[2]-a[2])*f-left;
    const start=max(0,Math.floor(lo)-11), end=min(w-1,Math.ceil(hi)+10);
    const v=y/h, weight=smooth(v*.96)*(.26+.74*v);
    rows.push({start,end,lo,hi,v,weight});
    for (let x=start;x<end;x++) {
      dst[(y*w+x)*4+3]=255*smooth((x-start)/7)*smooth((end-x)/6)*smooth((h-y)/7)*smooth(y/8);
    }
  }
  return (time,wind) => {
    const phase = time*2.38 + index*1.36 + wind*.6;
    for (let y=0;y<h;y++) {
      const {start,end,lo,hi,v,weight}=rows[y];
      const wave = phase-v*7.4;
      const lift = sin(wave)+.36*sin(wave*1.91+.7);
      const drift = weight*h*.028*(wind*.42+lift*.83);
      const fold = cos(wave-.54);
      const row=y*w;
      for (let x=start;x<end;x++) {
        const u=clamp((x-lo)/(hi-lo));
        const curve=4*u*(1-u);
        const offset=drift*(1-.24*u)+weight*fold*curve*1.8;
        const sx=min(w-1.01,max(0,x+offset)), ix=Math.floor(sx), i=(row+ix)*4, frac=sx-ix;
        const light=1+weight*(.22*fold*(1-2*u)+.085*lift*curve);
        const p=(row+x)*4;
        for(let c=0;c<3;c++) dst[p+c]=(src[i+c]+frac*(src[i+c+4]-src[i+c]))*light;
      }
    }
    ctx.putImageData(frame,0,0);
  };
}

// A tapered crest with a pale shoulder and a shaded underside. A single
// hairline disappears when the portrait image shrinks to phone width.
function crest(warm) {
  const brush=surface(144,20);
  function taper(rgb) {
    const light=brush.createLinearGradient(0,0,144,0);
    for (const [at,alpha] of [[0,0],[.29,.68],[.52,1],[.72,.65],[1,0]]) {
      light.addColorStop(at,'rgba('+rgb+','+alpha+')');
    }
    return light;
  }
  const light=taper(warm?'255,206,129':'174,220,248');
  const shade=taper('0,10,22');
  for (let u=0;u<144;u++) {
    const v=8+1.25*sin(u*.051)+noise(u*.055,5)*2;
    brush.fillStyle=shade;
    brush.globalAlpha=.7;
    brush.fillRect(u,v+2,1,5);
    brush.fillStyle=light;
    brush.globalAlpha=.17;
    brush.fillRect(u,v-4,1,8);
    brush.globalAlpha=.65+noise(u*.085,2)*.65;
    brush.fillRect(u,v-2,1,4);
  }
  return brush.canvas;
}

// The photograph is scaled to roughly a third of its width on a phone.
// Compensate in image coordinates so the crests still travel a few visible
// pixels. Local waves rise and settle without scrolling or resetting a sheet.
function rippleMotion(canvas,phone,warm,phase) {
  const width=phone?9:4.5, height=phone?4.6:2.4;
  const duration=5600+Math.random()*1900;
  const keys=Array.from({length:33},(_,i)=>{
    const angle=2*PI*(i%32)/32;
    const swell=sin(angle);
    const dx=width*(warm ? .36 : 1)*swell;
    const dy=height*cos(angle+.38);
    return {
      transform:'translate3d('+dx+'px,'+dy+'px,0) scaleX('+(1+.052*swell)+')',
      opacity:.57-.37*cos(angle)
    };
  });
  return canvas.animate(keys,{duration,delay:-phase*duration,iterations:Infinity,easing:'linear'});
}

function waterLayers(root,layout) {
  const water=document.createElement('div');
  if (typeof water.animate!=='function') return [];
  const [x,y,w,h]=layout.water, phone=layout===portrait;
  water.className='fjord-ripples';
  const shore=layout.shore.map(([u,v])=>(u-x)+'px '+(v-y)+'px').join(',');
  water.style.cssText='position:absolute;left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px;clip-path:polygon('+shore+')';
  root.append(water);
  const blue=crest(false), gold=crest(true), motions=[];

  // Overlap independently timed crests across the open water. The dark
  // areas behind the giveaway amount and along the bank stay quiet.
  const cols=phone?4:7, rows=4;
  const cellWidth=(phone?660:w)/cols, cellHeight=(phone?218:h)/rows;
  for (let row=0;row<rows;row++) {
    for (let col=0;col<cols;col++) {
      const cx=(col+.5)*cellWidth, cy=(row+.5)*cellHeight;
      if (phone && cx>345 && cy<(cx-345)*.28+42) continue;
      if (!phone && cx>854 && cy<64) continue;
      const open=phone && col<2;
      const count=open?2:1, phase=Math.random();
      for (let group=0;group<count;group++) {
        const ctx=layer(water,'skylight',cx-128,cy-40,256,80);
        const strokes=open?4:5;
        for (let i=0;i<strokes;i++) {
          const u=128+(Math.random()-.5)*130;
          const v=40+((i+Math.random())/strokes-.5)*cellHeight;
          const depth=.85+.45*(cy+v-40)/h;
          const width=46+Math.random()*76;
          const height=(phone?22:14)*depth;
          ctx.globalAlpha=(open ? .68 : .44)+.21*Math.random();
          ctx.drawImage(blue,u-width/2,v-height*.4,width,height);
        }
        motions.push(rippleMotion(ctx.canvas,phone,false,(phase+group/count)%1));
      }
    }
  }
  for (const [anchor,start] of layout.reflections) {
    const top=start-y, count=phone?10:7;
    const ctx=layer(water,'firelight',anchor-36,top,72,h-top);
    for (let i=0;i<count;i++) {
      const u=36+Math.random()*24-12, v=(i+Math.random())/count*(h-top);
      const width=14+Math.random()*28, height=phone?21:15;
      ctx.globalAlpha=.72+.25*Math.random();
      ctx.drawImage(gold,u-width/2,v-height*.4,width,height);
    }
    motions.push(rippleMotion(ctx.canvas,phone,true,Math.random()));
  }
  return motions;
}

// A small swell runs diagonally into each rock, breaks, then drains back.
// Paint the ragged crest once. Only the compositor moves these narrow strips.
function shoreWash(root, layout) {
  if (document.documentElement?.dataset?.hallPreview!=='1') return [];
  const bank=document.createElement('div');
  if (typeof bank.animate!=='function') return [];
  bank.className='fjord-wash';
  bank.style.cssText='position:absolute;left:0;top:0';
  root.append(bank);
  const size=layout===portrait ? 1.7 : 1;
  return layout.ledges.map(([x,y,end,bottom],i)=>{
    const w=end-x, h=Math.ceil(bottom-y+16*size);
    const ctx=layer(bank,'foam',x,y-5*size,w,h);
    for(let u=0;u<w;u++){
      const f=u/w, edge=sin(PI*f);
      const surfaceY=5*size+(bottom-y)*f+size*(1.4*noise(u*.08,i)+.6*sin(u*.33));
      const foam=clamp(.55+noise(u*.18,i+13)*1.25);
      ctx.fillStyle='#89bed8';
      ctx.globalAlpha=.26*edge;
      ctx.fillRect(u,surfaceY,1,4*size);
      ctx.fillStyle='#dcf4ff';
      ctx.globalAlpha=edge*(.26+.74*foam);
      ctx.fillRect(u,surfaceY-foam*size,1,(1+1.65*foam)*size);
      // Broken secondary glints below the crest.
      ctx.globalAlpha=edge*foam*.58;
      ctx.fillRect(u,surfaceY+(5+noise(u*.12,23)*3)*size,1,1.1*size);
    }
    const at=(offset,dx,dy,opacity)=>({offset,opacity,
      transform:'translate3d('+(dx*size)+'px,'+(dy*size)+'px,0)'});
    const duration=4800+sin(i*2.7)*480;
    return ctx.canvas.animate([
      at(0,-20,10,0),at(.22,-7,3,.32),at(.34,0,0,.95),
      at(.40,1,-.7,.65),at(.54,-2,1,.28),at(.75,-9,6,0),at(1,-9,6,0)
    ],{duration,delay:i*435-duration*1.39,iterations:Infinity});
  });
}

export function start(scene,reduced) {
  const photo=scene.querySelector('picture img');
  if (!photo || reduced.matches || scene.querySelector('.fjord-motion')) return;
  const root=document.createElement('div');
  root.className='fjord-motion';
  root.style.cssText='position:absolute;pointer-events:none;transform-origin:0 0;opacity:0;transition:opacity .65s';
  scene.append(root);
  let current, elements=[], motions=[], visible=false, id=0, last=0, next=0, elapsed=0, averageCost=2;
  function position() {
    const layout = photo.naturalWidth===desktop.width ? desktop : portrait;
    if (photo.naturalWidth!==layout.width || photo.naturalHeight!==layout.height) {
      root.hidden=true;
      return;
    }
    const {width,height}=photo.getBoundingClientRect();
    const [ox,oy]=getComputedStyle(photo).objectPosition.split(' ').map(parseFloat);
    const scale=max(width/layout.width,height/layout.height);
    root.style.left=(width-layout.width*scale)*ox/100+'px';
    root.style.top=(height-layout.height*scale)*oy/100+'px';
    root.style.transform='scale('+scale+')';
    root.hidden=false;
    if (layout===current) return;
    for (const wave of motions) wave.cancel();
    root.replaceChildren();
    elements=[
      ...layout.fires.map((p,i)=>brazier(root,p,i)),
      ...layout.flags.map((p,i)=>banner(root,photo,p,i))
    ];
    motions=[...waterLayers(root,layout),...shoreWash(root,layout)];
    current=layout;
  }
  function update() {
    cancelAnimationFrame(id);
    last=next=0;
    root.hidden=!visible || reduced.matches || document.hidden;
    if (!root.hidden) {
      try { position(); } catch { dispose(); return; }
    }
    for (const wave of motions) {
      if (root.hidden) wave.pause();
      else if (wave.playState==='paused') wave.play();
    }
    if (!root.hidden) id=requestAnimationFrame(tick);
  }
  function tick(now) {
    // Limit fire and flag redraws independently of the water animation.
    const fps=averageCost>10 ? 15 : averageCost>5 ? 20 : 30;
    if (!last || now>=next-1) {
      // Keep the cadence across uneven display frames. Skip missed draws
      // instead of trying to catch up after a stall.
      const period=1000/fps;
      next=(!last || now-next>=period ? now : next)+period;
      const start=performance.now();
      elapsed+=last ? min(.09,(now-last)/1000) : 0;
      last=now;
      const wind=.65+.34*sin(elapsed*1.68)+.19*sin(elapsed*3.07);
      try { for(const draw of elements) draw(elapsed,wind); }
      catch { dispose(); return; }
      if (root.style.opacity!=='1') root.style.opacity='1';
      averageCost=.92*averageCost+.08*min(40,performance.now()-start);
    }
    id=requestAnimationFrame(tick);
  }
  const resize=new ResizeObserver(update);
  const view=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;update();});
  function dispose() {
    cancelAnimationFrame(id);
    for (const wave of motions) wave.cancel();
    view.disconnect();
    resize.disconnect();
    reduced.removeEventListener('change',update);
    document.removeEventListener('visibilitychange',update);
    photo.removeEventListener('load',update);
    root.remove();
  }
  reduced.addEventListener('change',update);
  document.addEventListener('visibilitychange',update);
  photo.addEventListener('load',update);
  resize.observe(scene);
  view.observe(scene);
}

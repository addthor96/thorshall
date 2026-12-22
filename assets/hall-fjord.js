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
  reflections:[853,1036,1123]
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
  water:[0,740,1086,400],
  shore:[[0,747],[345,740],[298,793],[473,826],[453,861],[650,890],[1086,941],[1086,1140],[0,1140]],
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

// Irregular broken crests catch cool skylight and warm light from the hall.
// Cache their fine detail once, then move them up and right into the bank.
function crest(warm) {
  const ctx=surface(144,12);
  const light=ctx.createLinearGradient(0,0,144,0);
  const color=warm?'255,206,129':'174,220,248';
  light.addColorStop(0,'rgba('+color+',0)');
  light.addColorStop(.52,'rgba('+color+',.96)');
  light.addColorStop(1,'rgba('+color+',0)');
  ctx.fillStyle=light;
  for(let x=0;x<144;x++) {
    const y=5+1.5*sin(x*.051)+noise(x*.08,5)*1.8;
    ctx.globalAlpha=.76+noise(x*.24,2)*.48;
    ctx.fillRect(x,y,1,2.1);
    ctx.globalAlpha=.29;
    ctx.fillRect(x,y+3,1,1.5);
  }
  return ctx.canvas;
}
function waves(root) {
  const layout=desktop;
  const [x,y,w,h]=layout.water;
  const ctx=layer(root,'ripples',x,y,w,h,.72);
  ctx.scale(ctx.canvas.width/w,ctx.canvas.height/h);
  ctx.translate(-x,-y);
  ctx.beginPath();
  layout.shore.forEach(([px,py])=>ctx.lineTo(px,py));
  ctx.closePath();
  ctx.clip();
  const blue=crest(false), gold=crest(true);
  const ripples=[];
  for (let k=0;k<142;k++) {
    const warm=k%4===0, n=Math.random();
    const px=warm ? layout.reflections[(k/4)%layout.reflections.length] + Math.random()*24-12 : Math.random()*w;
    let py=y+Math.random()*h;
    if(warm) py=y+38+Math.random()*(h-70);
    ripples.push({px,py,warm,offset:n,span:(warm?26:96)*(.45+Math.random()*1.25),
      duration:2.9+Math.random()*3.7,depth:.62+(py-y)/h});
  }
  return time=>{
    ctx.clearRect(x,y,w,h);
    for(const d of ripples) {
      const age=(time/d.duration+d.offset)%1;
      const bell=sin(age*PI), width=d.span*(.5+bell*.6);
      const cx=d.px+(age-.5)*(d.warm?17:85);
      const cy=d.py-age*22*d.depth+1.25*sin(cx*.062+time);
      ctx.globalAlpha=bell*bell*(d.warm ? .94 : .69)*clamp((cy-y)/19)*clamp((y+h-cy)/34);
      ctx.drawImage(d.warm?gold:blue,cx-width*.5,cy,width,12*d.depth);
    }
  };
}

// On phones, paint the surface only once. Two overlapping wave fields for
// each light source let the compositor move the water between fire frames.
function portraitWaves(root) {
  const [x,y,w,h]=portrait.water;
  const water=document.createElement('div');
  water.className='fjord-ripples';
  const shore=portrait.shore.map(([u,v])=>(u-x)+'px '+(v-y)+'px').join(',');
  water.style.cssText='position:absolute;left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px;clip-path:polygon('+shore+')';
  root.append(water);
  for (const warm of [false,true]) {
    const brush=surface(144,16);
    const light=brush.createLinearGradient(0,0,144,0);
    const rgb=warm?'255,207,132':'148,202,232';
    light.addColorStop(0,'rgba('+rgb+',0)');
    light.addColorStop(.48,'rgba('+rgb+',1)');
    light.addColorStop(1,'rgba('+rgb+',0)');
    // Give each crest a soft edge and a shadow on its forward slope.
    for (let u=0;u<144;u++) {
      const v=5+noise(u*.032,11)*3;
      brush.fillStyle='rgba(0,12,27,.6)';
      brush.fillRect(u,v+3,1,5);
      brush.fillStyle=light;
      brush.globalAlpha=.22;
      brush.fillRect(u,v-2,1,6);
      brush.globalAlpha=.7+noise(u*.10,3)*.44;
      brush.fillRect(u,v,1,2.4);
      brush.globalAlpha=1;
    }
    for (let phase=0;phase<2;phase++) {
      const ctx=layer(water,warm?'firelight':'skylight',0,0,w,h);
      for (let i=0;i<(warm?100:230);i++) {
        const [anchor,start]=portrait.reflections[i%portrait.reflections.length];
        const u=warm ? anchor+(Math.random()-.5)*29 : Math.random()*(w+100)-50;
        const bank=warm ? start-y : max(6,(u-236)*.245);
        const v=bank+Math.random()*(h-bank);
        const depth=.6+v/h;
        const span=(warm?32:104)*depth*(.5+Math.random());
        ctx.globalAlpha=(warm ? .72 : .29)*smooth((v-bank)/26)*smooth((h-v)/100);
        ctx.drawImage(brush.canvas,u-span/2,v-6,span,16*depth);
      }
    }
  }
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
  let current, elements=[], foam=[], visible=false, id=0, last=0, elapsed=0, averageCost=2;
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
    for (const wave of foam) wave.cancel();
    root.replaceChildren();
    elements=[
      ...layout.fires.map((p,i)=>brazier(root,p,i)),
      ...layout.flags.map((p,i)=>banner(root,photo,p,i))
    ];
    if (layout===portrait) portraitWaves(root);
    else elements.push(waves(root));
    foam=shoreWash(root,layout);
    current=layout;
  }
  function update() {
    cancelAnimationFrame(id);
    last=0;
    root.hidden=!visible || reduced.matches || document.hidden;
    if (!root.hidden) {
      try { position(); } catch { dispose(); return; }
    }
    for (const wave of foam) {
      if (root.hidden) wave.pause();
      else if (wave.playState==='paused') wave.play();
    }
    if (!root.hidden) id=requestAnimationFrame(tick);
  }
  function tick(now) {
    // Cap redraws at 30 Hz. Back off to 20 or 15 on slower devices.
    const fps=averageCost>10 ? 15 : averageCost>5 ? 20 : 30;
    if (!last || now-last>=1000/fps-1) {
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
    for (const wave of foam) wave.cancel();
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

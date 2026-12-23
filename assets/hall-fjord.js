// A few small surfaces over the existing photograph. Coordinates are in the
// original WebP pixels. The different portrait composition has its own anchors.
const desktop = {
  width:2023, height:777,
  fires:[[1436,441,.81],[1655,440,.83],[1392,535,1],[1762,536,1]],
  flags:[
    [[1252,283],[1251,310],[1248,340],[1244,360],[1240,370],[1232,380],[1225,390],
     [1216,398],[1209,402],[1202,411],[1199,418],[1193,429],[1194,429],[1202,417],[1206,412],
     [1225,401],[1219,411],[1215,421],[1209,427],[1206,436],[1202,442],[1203,442],[1213,430],
     [1222,424],[1243,413],[1264,400],[1275,390],[1282,380],[1288,370],[1292,350],
     [1294,322],[1296,283]],
    [[1880,242],[1880,307],[1877,340],[1871,368],[1863,380],[1856,399],[1850,419],
     [1855,437],[1860,446],[1861,446],[1856,430],[1855,422],[1860,419],[1869,411],[1881,395],
     [1870,419],[1867,445],[1869,458],[1874,469],[1884,482],[1885,482],[1876,466],[1876,458],
     [1880,447],[1892,433],[1909,421],[1902,439],[1903,450],[1904,450],[1905,441],[1913,420],
     [1921,411],[1933,390],[1940,369],[1943,330],[1945,242]]
  ],
  water:[0,585,1180,192],
  shore:[[0,599],[760,586],[928,585],[900,615],[854,649],[960,670],[1178,693],[1134,777],[0,777]],
  // Short spans along the foot of each ledge: left x/y, right x/y.
  ledges:[[858,652,921,655],[930,667,996,671],[986,671,1058,673],
          [1059,680,1128,684],[1122,684,1185,685]]
};
const portrait = {
  width:1086, height:1448,
  fires:[[671,644,.57],[826,642,.60],[643,706,.72],[900,706,.72]],
  flags:[
    [[545,532],[545,552],[543,570],[539,590],[535,600],[528,610],[518,620],
     [512,629],[506,638],[507,638],[516,628],[530,618],[523,632],[518,636],[516,642],
     [511,648],[512,648],[522,638],[537,629],[553,620],[565,611],[571,600],[575,586],
     [577,554],[577,532]],
    [[983,506],[983,564],[981,588],[977,605],[972,616],[969,630],[969,645],[970,645],
     [971,635],[974,632],[979,629],[986,618],[980,639],[977,650],[979,662],
     [985,671],[986,671],[981,661],[982,655],[988,646],[998,637],[1010,631],[1004,642],
     [1004,649],[1005,649],[1006,642],[1013,629],[1023,615],[1030,598],[1031,566],[1031,506]]
  ],
  water:[0,740,1086,330],
  shore:[[0,747],[345,740],[298,793],[473,826],[453,861],[650,890],[1086,941],[1086,1070],[0,1070]],
  ledges:[[503,861,601,872],[591,871,677,879],[674,881,741,886],
          [733,889,794,895],[792,898,898,906],[883,905,962,913],[959,917,1085,932]]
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

// Cut the cloth out of the photo once. A scanline can cross several separate
// tails. Each gap must show the stationary scenery, even as the hem sways.
function clothSpans(outline,y,left) {
  const edges=[];
  let [ax,ay]=outline.at(-1);
  for(const [bx,by] of outline) {
    if ((ay>y)!==(by>y)) edges.push(ax+(bx-ax)*(y-ay)/(by-ay)-left);
    ax=bx;
    ay=by;
  }
  return edges.sort((a,b)=>a-b);
}

function banner(root,photo,outline,index) {
  const left=min(...outline.map(p=>p[0]))-10, top=outline[0][1];
  const w=max(...outline.map(p=>p[0]))-left+10, h=max(...outline.map(p=>p[1]))-top;
  const ctx=layer(root,'banner',left,top,w,h);
  const texture=surface(w,h,true);
  texture.drawImage(photo,left,top,w,h,0,0,w,h);
  const src=texture.getImageData(0,0,w,h).data;
  const frame=ctx.createImageData(w,h), dst=frame.data;
  const still=src.slice(), rows=[];
  // The outline runs down one side of each tail and up the other. Keep its
  // identity even below a shorter neighbour, where the span indices change.
  const tips=[];
  let fork=0;
  for(let i=1;i<outline.length-1;i++) {
    const y=outline[i][1];
    if(y===outline[i+1][1]) tips.push({bottom:y-top,rows:[],lift:0});
    if(y<outline[i-1][1] && y<outline[i+1][1]) fork=max(fork,y-top);
  }
  const seam=outline.at(-1)[0]-outline[0][0], pole=outline.at(-1)[0]+1-left;
  // A diagonal ripple reaches opposite edges at different times. Cache the
  // transverse phase so the hot loop only needs two products per edge.
  function edge(x) {
    const angle=4.4*(left+x-outline[0][0])/seam;
    return {s:sin(angle),c:cos(angle)};
  }
  for(let p=3;p<still.length;p+=4) still[p]=0;
  for(let y=0;y<h;y++) {
    const edges=clothSpans(outline,top+y+.5,left);
    const v=y/h, alpha=255*smooth(y/(h*.16));
    const weight=.55*smooth((v-.025)*1.08)+.45*smooth((v-.025)*2.1);
    const flex=smooth((v-.025)*2.4)*(1-smooth((v-.53)*9));
    const ripple=.65*weight+1.1*smooth((v-.52)*2.35);
    const tails=y>=fork ? tips.filter(t=>t.bottom>y) : [];
    const spans=[];
    for(let k=0;k<edges.length;k+=2) {
      const lo=edges[k], hi=edges[k+1], width=hi-lo;
      // Sample inside the weave, away from the sky mixed into the WebP edge.
      const inset=min(width*.5,1.8);
      const start=Math.round(lo+inset-.5), end=Math.round(hi-inset-.5);
      const tip=tails[k/2];
      const lift=tip ? smooth((y-fork)/(tip.bottom-fork)) : 0;
      const span={lo,hi,width,start,end,west:edge(lo),east:edge(hi),tip,lift};
      if(tip) tip.rows[y-fork]=span;
      spans.push(span);
    }
    // Fill only the sliver that can be uncovered. Bridge very narrow gaps so
    // a neighbouring tassel can never be copied into the stationary layer.
    for(let k=0;k<edges.length;k+=2) {
      const margin=v>.7 ? 3 : 2;
      const a=Math.floor(edges[k])-margin;
      while(k+2<edges.length && edges[k+2]-edges[k+1]<5) k+=2;
      const b=min(pole-1,Math.ceil(edges[k+1])+margin-1);
      const l=(y*w+a)*4, r=(y*w+b)*4;
      for(let p=l+4;p<r;p+=4) {
        const f=smooth((p-l)/(r-l));
        for(let c=0;c<3;c++) still[p+c]=src[l+c]*(1-f)+src[r+c]*f;
        still[p+3]=alpha;
      }
    }
    rows.push({v,weight,flex,ripple,alpha,spans});
  }
  // Continue the colours from above and below as well. This keeps individual
  // roof shingles and window highlights from stretching into horizontal lines.
  const stride=w*4;
  for(let pass=0;pass<10;pass++) {
    for(let p=stride;p<still.length-stride;p+=4) {
      if(!still[p+3]) continue;
      for(let j=p;j<p+3;j++) {
        still[j]=(still[j-4]+still[j+4]+still[j-stride]+still[j+stride])*.25;
      }
    }
  }
  const reach=photo.naturalWidth===portrait.width ? 5.5 : 4.8;
  return (time,wind)=>{
    dst.set(still);
    const phase=time*1.86-index*.76+wind*.22+.2*sin(time*.68);
    const roll=time*3.14-index*1.17+.3*sin(time*.92);
    // A puff lifts the light tips, then each settles under its own weight.
    for(let i=0;i<tips.length;i++) {
      const tip=tips[i];
      const lift=.5+.5*sin(phase-tip.bottom/h*5.3+i*1.37);
      tip.lift=(1.85+.75*wind)*lift+.45*(1+cos(roll-i*1.8));
    }
    for(let y=0;y<h;y++) {
      const {v,weight,flex,ripple,alpha,spans}=rows[y];
      if(!alpha) continue;
      const wave=phase-v*5.3, wrinkle=roll-v*9.8;
      const sway=.8*sin(wave)+.14*sin(wrinkle);
      const shift=reach*weight*(sway-.22*wind-.13);
      const side=sin(wrinkle)*ripple, twist=cos(wrinkle)*ripple;
      const fold=cos(wave-.6), bend=sin(wrinkle+.82), row=y*w;
      for(const {lo,hi,width,start,end,west,east,tip,lift} of spans) {
        let a=lo, b=hi, opacity=1;
        if(tip) {
          // Follow the slant of each tail as it rises. Interpolate its edges,
          // never the scenery between them, including at the very last pixel.
          const sy=y+tip.lift*lift;
          if(sy>=tip.bottom) continue;
          const first=Math.floor(sy), f=sy-first;
          const lower=tip.rows[first-fork], next=tip.rows[first-fork+1]||lower;
          a=lower.lo+(next.lo-lower.lo)*f;
          b=lower.hi+(next.hi-lower.hi)*f;
          opacity=min(1,tip.bottom-sy);
        }
        a+=shift+side*west.c+twist*west.s;
        b+=shift+side*east.c+twist*east.s;
        // Ease into the last pixel of clearance beside the wooden pole.
        if(b>pole-1) b=pole-1/(b-pole+2);
        const curl=flex*min(width*.065,2.5);
        for(let x=Math.floor(a);x<b;x++) {
          const coverage=opacity*(min(x+1,b)-max(x,a));
          const u=clamp((x+.5-a)/(b-a)), slope=1-2*u, curve=4*u*(1-u);
          // Project a broad fold and a smaller counter-fold across the weave.
          // The changing slope also modulates the light on the embroidery.
          const crease=fold+.86*bend*slope;
          const sx=min(end,max(start,lo+width*u-.5+curve*curl*crease));
          const ix=Math.floor(sx), i=(row+ix)*4, p=(row+x)*4;
          const t=sx-ix, k=.5*t*(1-t);
          const light=1+flex*curve*(.32*crease*slope-.11*bend*curve+.065*sway);
          for(let c=0;c<3;c++) {
            const j=i+c, m=src[j], n=src[j+4];
            const detail=(1-t)*(2*m-src[j-4]-n)+t*(2*n-m-src[j+8]);
            const cloth=(m+t*(n-m)+k*detail)*light;
            dst[p+c]+=coverage*(cloth-dst[p+c]);
          }
          dst[p+3]=alpha;
        }
      }
    }
    ctx.putImageData(frame,0,0);
  };
}

// Store height and the two surface slopes of a tile of crossing waves.
// Integer wave counts make the values AND gradients meet at the edges.
// This texture is built just once. Nothing is read back during animation.
function waveTexture() {
  const size=128, data=new Uint8Array(size*size*4);
  const modes=[[3,6],[7,-8],[-5,9],[11,7],[8,5],[-9,11],
               [-4,13],[13,-6],[6,12],[10,10],[-12,-9],[5,-11]];
  const s=new Float32Array(size), c=new Float32Array(size);
  for (let j=0;j<size;j++) {
    s[j]=sin(j*2*PI/size);
    c[j]=cos(j*2*PI/size);
  }
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    let height=0, sx=0, sy=0;
    for (let k=0;k<modes.length;k++) {
      const dx=modes[k][0], dy=modes[k][1];
      const i=(dx*x+dy*y+17*k*k+7*k)&127;
      height+=s[i]; sx+=dx*c[i]; sy+=dy*c[i];
    }
    const p=(y*size+x)*4;
    data[p]=clamp(.5+height*.076)*255;
    data[p+1]=clamp(.5+sx*.009)*255;
    data[p+2]=clamp(.5+sy*.008)*255;
    data[p+3]=255;
  }
  return data;
}

// Draw only the fjord. Keep the photographed light and its gold reflections,
// changing which part of the sky each small slope reflects. The three wave
// trains have different directions and periods, with no global fade or reset.
const waterFragment=`
  precision highp float;
  varying vec2 uv;
  uniform sampler2D lake, waves;
  uniform vec2 driftA, driftB, driftC;
  uniform float depthScale;

  vec3 field(vec2 p) {
    return texture2D(waves,p).rgb * 2.0 - 1.0;
  }
  void main(){
    vec4 base=texture2D(lake,uv);
    if(base.a<0.003) { gl_FragColor=vec4(0.0); return; }
    float depth=uv.y;
    vec2 p=vec2(uv.x, depth*(1.42-0.42*depth)*depthScale);
    vec3 a=field(p*vec2(0.87,0.78)+driftA);
    vec3 b=field(p*vec2(1.42,1.41)+driftB+0.018*a.yz);
    vec3 c=field(p*vec2(2.37,2.31)+driftC+0.014*b.zy);
    vec3 n=0.54*a+0.73*b+0.39*c;
    // Horizontal deflection breaks up the reflections. Vertical deflection
    // is smaller because the surface is seen at a grazing angle.
    vec2 bend=vec2(0.012*n.y, (0.008*n.x+0.004*n.z)/depthScale);
    vec4 reflected=texture2D(lake,uv+bend*base.a*(0.78+0.5*depth));
    vec3 color=mix(base.rgb,reflected.rgb,reflected.a);
    float gold=smoothstep(0.015,0.24,color.r-color.b);
    float glint=smoothstep(0.25,1.0,n.z+0.13*n.y);
    vec3 sky=mix(vec3(0.22,0.34,0.42),vec3(0.54,0.32,0.11),gold);
    color=color*(0.93+0.28*n.z)+sky*glint;
    gl_FragColor=vec4(clamp(color,0.0,1.0)*base.a,base.a);
  }`;

// One small, antialias-free draw per display frame. Reuse the context when
// the picture switches from portrait to landscape.
function waterRenderer() {
  const canvas=document.createElement('canvas');
  const gl=canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,
    stencil:false,premultipliedAlpha:true,powerPreference:'low-power'});
  if (!gl?.createShader) return null;
  const program=gl.createProgram();
  function compile(type,source) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  compile(gl.VERTEX_SHADER,`
    attribute vec2 point;
    varying vec2 uv;
    void main(){
      uv=vec2(point.x,-point.y)*0.5+0.5;
      gl_Position=vec4(point,0.0,1.0);
    }`);
  compile(gl.FRAGMENT_SHADER,waterFragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const vertex=gl.getAttribLocation(program,'point');
  const uniform=name=>gl.getUniformLocation(program,name);
  const A=uniform('driftA'), B=uniform('driftB'), C=uniform('driftC');
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(vertex);
  gl.vertexAttribPointer(vertex,2,gl.FLOAT,false,0,0);
  function bind(name,unit,wrap) {
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.uniform1i(uniform(name),unit);
  }
  bind('waves',1,gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,128,128,0,gl.RGBA,gl.UNSIGNED_BYTE,waveTexture());
  bind('lake',0,gl.CLAMP_TO_EDGE);
  canvas.className='fjord-ripples fjord-surface';
  return (root,layout,photo)=>{
    const [x,y,w,h]=layout.water;
    const phone=layout===portrait, scale=phone ? .62 : .8;
    canvas.width=Math.round(w*scale);
    canvas.height=Math.round(h*scale);
    canvas.style.cssText='position:absolute;left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+h+'px';
    const source=lakeImage(photo,layout,w,h);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source.canvas);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.uniform1f(uniform('depthScale'),phone?1.45:1.13);
    if (gl.isContextLost() || gl.getError()!==gl.NO_ERROR) return null;
    root.append(canvas);
    return time=>{
      // Wrap sampling coordinates, never the whole animation.
      gl.uniform2f(A,(-time*.0067)%1,(time*.0191)%1);
      gl.uniform2f(B,(time*.0091)%1,(-time*.0301)%1);
      gl.uniform2f(C,(-time*.0127)%1,(time*.0377)%1);
      gl.drawArrays(gl.TRIANGLES,0,3);
    };
  };
}

// The still shore and the moving reflections share the photograph's crop.
// Feather the edge so the rock pixels never enter the moving part of the lake.
function lakeImage(photo,layout,width,height,read=false) {
  const [x,y,w,h]=layout.water, source=surface(width,height,read);
  source.scale(width/w,height/h);
  source.beginPath();
  for (const [u,v] of layout.shore) source.lineTo(u===0?-24:u-x,v-y);
  source.closePath();
  source.clip();
  source.drawImage(photo,x,y,w,h,0,0,w,h);
  source.globalCompositeOperation='destination-out';
  source.globalAlpha=.42;
  for (const lineWidth of [30,19,11,6,3]) {
    source.lineWidth=lineWidth;
    source.stroke();
  }
  return source;
}

// Without WebGL sample two of the same crossing waves on a smaller canvas.
// Bilinear sampling keeps fractional movement smooth, even on narrow screens.
function canvasWater(root,layout,photo) {
  const [x,y,w,h]=layout.water, phone=layout===portrait;
  const ctx=layer(root,'ripples',x,y,w,h,phone ? .34 : .44);
  const W=ctx.canvas.width, H=ctx.canvas.height;
  const input=lakeImage(photo,layout,W,H,true).getImageData(0,0,W,H).data;
  const frame=ctx.createImageData(W,H), output=frame.data, map=waveTexture();
  for (let i=3;i<input.length;i+=4) output[i]=input[i];
  function slope(u,v) {
    const i=Math.floor(u), j=Math.floor(v);
    const fx=u-i, fy=v-j, row=(j&127)*512, next=((j+1)&127)*512;
    const a=(i&127)*4+2, b=((i+1)&127)*4+2;
    return ((map[row+a]*(1-fx)+map[row+b]*fx)*(1-fy)+
            (map[next+a]*(1-fx)+map[next+b]*fx)*fy)/127.5-1;
  }
  return time=>{
    for (let row=0;row<H;row++) {
      const depth=row/H, p=128*depth*(1.42-.42*depth)*(phone?1.45:1.13);
      const va=p*.78+time*2.44, vb=p*1.41-time*3.85;
      for (let col=0;col<W;col++) {
        const i=(row*W+col)*4;
        if (!output[i+3]) continue;
        const u=128*col/W;
        const a=slope(.87*u-.86*time,va), b=slope(1.42*u+1.17*time,vb);
        const n=.61*a+.82*b;
        const offset=min(W-1.01,max(0,col+W*.01*(a-b)*output[i+3]/255));
        const ix=Math.floor(offset), j=(row*W+ix)*4;
        const f=offset-ix, light=.93+.28*n;
        const glint=smooth((n-.22)/.78), gold=input[i]>input[i+2]+15;
        output[i]=(input[j]+f*(input[j+4]-input[j]))*light+glint*(gold?138:57);
        output[i+1]=(input[j+1]+f*(input[j+5]-input[j+1]))*light+glint*86;
        output[i+2]=(input[j+2]+f*(input[j+6]-input[j+2]))*light+glint*(gold?29:107);
      }
    }
    ctx.putImageData(frame,0,0);
  };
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
  let banners=[], betweenFrames=false;
  let renderer, drawWater, waterLast=0, waterElapsed=0;
  function fallback() {
    root.querySelector?.('.fjord-surface')?.remove();
    renderer=null;
    try { drawWater=canvasWater(root,current,photo); }
    catch { drawWater=null; } // Leave the photograph visible if canvas is unavailable.
  }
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
    elements=layout.fires.map((p,i)=>brazier(root,p,i));
    banners=layout.flags.map((p,i)=>banner(root,photo,p,i));
    elements.push(...banners);
    current=layout;
    try {
      if (renderer===undefined) renderer=waterRenderer();
      drawWater=renderer?.(root,layout,photo);
    } catch { drawWater=null; }
    if (!drawWater) fallback();
    motions=shoreWash(root,layout);
  }
  function update() {
    cancelAnimationFrame(id);
    last=next=waterLast=0;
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
  const windAt=t=>.65+.34*sin(t*1.68)+.19*sin(t*3.07);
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
      const wind=windAt(elapsed);
      try { for(const draw of elements) draw(elapsed,wind); }
      catch { dispose(); return; }
      if (root.style.opacity!=='1') root.style.opacity='1';
      averageCost=.92*averageCost+.08*min(40,performance.now()-start);
      betweenFrames=fps===30 && averageCost<4;
    } else if(betweenFrames && now>=next-18 && now<next-7) {
      // When there is headroom, draw one extra cloth frame between fire
      // updates. Sample the same clock without advancing the other effects.
      betweenFrames=false;
      const time=elapsed+(now-last)/1000, wind=windAt(time);
      try { for(const draw of banners) draw(time,wind); }
      catch { dispose(); return; }
    }
    // The surface samples time on every display frame, independently of the fires.
    if (drawWater && (renderer || !waterLast || now-waterLast>=1000/30-1)) {
      waterElapsed+=waterLast ? min(.05,(now-waterLast)/1000) : 0;
      waterLast=now;
      try { drawWater(waterElapsed); }
      catch { if (renderer) fallback(); else drawWater=null; }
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
    root.removeEventListener?.('webglcontextlost',fallback,true);
    root.remove();
  }
  reduced.addEventListener('change',update);
  document.addEventListener('visibilitychange',update);
  photo.addEventListener('load',update);
  root.addEventListener?.('webglcontextlost',fallback,true);
  resize.observe(scene);
  view.observe(scene);
}

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {isPublic,stage,verifyAssets} = require('../netlify/lib/publish-site.cjs');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const retired = [
  'application-contact.js','site-nav.css','rainbet-stats.js',
  'img/infernal-diamond.webp','img/logo.webp','img/wins.mp4',
  ...Array.from({length:7},(_,i)=>'norse'+(i+1)+'.webp'),
  'thatsme.png','thatsme.webp','wisdom.webp',
  ...['big-win','bonus-popup','fs-hit','hidden-bonus','reel-stop','thunder'].map(name=>'sounds/'+name+'.ogg')
];

test('the static site includes public media and excludes server and tooling files', () => {
  for (const file of ['index.html','robots.txt','sitemap.xml','_headers','_redirects','site.webmanifest',
    'assets/hall-home.js','img/slots/ten.png','videos/deposit.webp','videos/rainbet-withdraw-exodus-en.mp4',
    'assets/partner-dashboard.js','assets/admin.css','hunt-admin.js','a'.repeat(32)+'.txt']) {
    assert.ok(isPublic(file),file);
  }
  for (const file of ['.env','.git/config','README.md','package.json','package-lock.json','netlify.toml',
    'netlify/views/hunts-admin.html','netlify/functions/partner-dashboard.js','tests/example.js',
    'node_modules/library/index.js','docs/giveaways.md','assets/.hidden.js','img/../private.js']) {
    assert.equal(isPublic(file),false,file);
  }
});

test('the 22 retired paths stay out of deploys without blocking other media or partner files',()=>{
  assert.equal(new Set(retired).size,22);
  for(const file of retired)assert.equal(isPublic(file),false,file);
  for(const file of ['logo.png','img/rainbet-logo.png','assets/hall-nav.css','assets/rainbet-stats.js',
    'norse8.webp','sounds/v2/thunder.ogg','img/slots/ten.png','partners.html','t6.html','train.html']){
    assert.ok(isPublic(file),file);
  }
  assert.throws(()=>verifyAssets(new Set(['index.html']),file=>
    file==='index.html'?'<img src="/img/logo.webp">':''),/index\.html -> img\/logo\.webp/);
});

test('deploy checks cover responsive images, styles, dynamic imports, videos and dashboard templates',()=>{
  const pages={
    'index.html':'<img srcset="/img/hero.webp 2x, /img/new.webp 3x"><link href="/assets/site.css?v=1">',
    'info.html':'<a href="/videos/guide.mp4">Watch</a><img src="https://other.example/banner.png">',
    'assets/site.css':'body {background:url(../img/hero.webp)}',
    'assets/site.js':"import('/assets/waves.js?v=2')",
    'netlify/lib/admin-page.js':'<script src="/assets/admin.js" defer></script>'
  };
  const files=new Set(['index.html','info.html','assets/site.css','assets/site.js',
    'assets/waves.js','img/hero.webp','img/new.webp','videos/guide.mp4','assets/admin.js']);
  const source=name=>pages[name]||'';
  assert.doesNotThrow(()=>verifyAssets(files,source));
  for(const file of ['img/new.webp','img/hero.webp','videos/guide.mp4','assets/waves.js','assets/admin.js','assets/site.css']){
    const incomplete=new Set(files);
    incomplete.delete(file);
    assert.throws(()=>verifyAssets(incomplete,source),error=>error.message.includes(' -> '+file));
  }
});

test('repeated builds replace the entire dist tree and preserve the last good output on failure', t=>{
  const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'thorshall-stage-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const out=path.join(temp,'dist');
  const put=(file,text)=>{
    const dest=path.join(temp,file);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,text);
  };
  for(const file of ['_headers','_redirects','robots.txt','sitemap.xml','site.webmanifest',
    'index.html','404.html','contact.html','join.html','netlify/lib/admin-page.js',
    'netlify/lib/partner-dashboard-page.js','netlify/views/hunts-admin.html','netlify/functions/gsc-dashboard.js'])put(file,'fixture');
  put('index.html','<script src="/assets/start.js"></script>');
  put('assets/start.js','first');
  for(const file of retired)put(file,'original');
  const tracked = new Set(['index.html','404.html','contact.html','join.html','_headers','_redirects',
    'robots.txt','sitemap.xml','site.webmanifest','assets/start.js',...retired]);
  put('assets/host-created.js','');
  assert.equal(stage(temp,out,tracked),10);
  assert.ok(!fs.existsSync(path.join(out,'assets/host-created.js')));
  assert.throws(()=>stage(temp,out,new Set([...tracked,'assets/missing.js'])),/Missing site file/);
  fs.unlinkSync(path.join(temp,'assets/host-created.js'));
  assert.ok(!fs.existsSync(path.join(out,'netlify')));
  for(const file of retired){
    assert.ok(!fs.existsSync(path.join(out,file)),file);
    put('dist/'+file,'old copy');
  }
  put('assets/start.js','second');
  assert.equal(stage(temp,out),10);
  for(const file of retired){
    assert.ok(!fs.existsSync(path.join(out,file)),file);
    assert.equal(fs.readFileSync(path.join(temp,file),'utf8'),'original',file);
  }
  assert.equal(fs.readFileSync(path.join(out,'assets/start.js'),'utf8'),'second');
  put('assets/start.js','');
  assert.throws(()=>stage(temp,out),/Empty public file/);
  assert.equal(fs.readFileSync(path.join(out,'assets/start.js'),'utf8'),'second');
  put('assets/start.js','restored');
  put('dist/old.html','leftover');
  put('dist/assets/old.js','leftover');
  put('dist/.cache/status','leftover');
  put('dist/.env','leftover');
  assert.equal(stage(temp,out,tracked),10);
  for(const file of ['old.html','assets/old.js','.cache','.env']) {
    assert.ok(!fs.existsSync(path.join(out,file)),file);
  }
  assert.equal(fs.readFileSync(path.join(out,'assets/start.js'),'utf8'),'restored');
  const outside = path.join(temp,'other');
  put('other/keep.txt','keep');
  assert.throws(()=>stage(temp,outside),/dist/);
  assert.equal(fs.readFileSync(path.join(outside,'keep.txt'),'utf8'),'keep');
  const originalRename = fs.renameSync;
  const rename = t.mock.method(fs,'renameSync',(from,to)=>{
    if (to === out && path.basename(from) === 'next') throw Error('swap failed');
    return originalRename(from,to);
  });
  put('assets/start.js','new');
  assert.throws(()=>stage(temp,out,tracked),/swap failed/);
  rename.mock.restore();
  assert.equal(fs.readFileSync(path.join(out,'assets/start.js'),'utf8'),'restored');
  assert.ok(!fs.readdirSync(temp).some(name=>name.startsWith('.hall-stage-')));
  fs.renameSync(out,path.join(temp,'last-good'));
  put('dist','file not a directory');
  assert.throws(()=>stage(temp,out),/dist/);
  assert.equal(fs.readFileSync(out,'utf8'),'file not a directory');
  fs.unlinkSync(out);
  // On Windows creating a directory link can require special permissions.
  if (process.platform !== 'win32') {
    fs.symlinkSync(outside,out,'dir');
    assert.throws(()=>stage(temp,out),/dist/);
    assert.ok(fs.lstatSync(out).isSymbolicLink());
  }
  assert.equal(fs.readFileSync(path.join(outside,'keep.txt'),'utf8'),'keep');
});

test('contact aliases and all numbered campaign pages keep their intended destinations', () => {
  const routes=read('_redirects').split(/\r?\n/);
  for (const alias of ['manager','managers','creators','work-with-us']) {
    for (const ext of ['', '.html']) assert.ok(routes.includes('/'+alias+ext+' /contact 302!'));
  }
  const headers=read('_headers').split(/\r?\n\s*\r?\n/);
  for (const code of ['t1','t2','t3','t4','t5','t6']) {
    const url='/'+code;
    assert.ok(routes.includes(url+'.html '+url+' 301!'));
    assert.ok(routes.includes(url+' '+url+'.html 200'));
    assert.ok(routes.includes(url+'-dashboard /.netlify/functions/partner-dashboard?partner='+code+' 200!'));
    for (const ext of ['', '.html']) {
      const block=headers.find(h=>h.split(/\r?\n/)[0]===url+ext);
      assert.match(block,/noindex, nofollow, noarchive/);
    }
    assert.ok(isPublic(code+'.html') && read(code+'.html').length);
  }
});

test('one shared form definition accepts all join sources and keeps its spam trap', () => {
  const declarations=[];
  for (const name of fs.readdirSync(root).filter(f=>f.endsWith('.html'))) {
    for (const form of read(name).matchAll(/<form\b[^>]*name=["']thorshall-join-click["'][^>]*>[\s\S]*?<\/form>/gi)) {
      declarations.push(name);
      assert.match(form[0],/data-netlify="true" netlify-honeypot="bot-field"/);
      for (const key of ['form-name','bot-field','source','campaign','campaign_id','timestamp','referrer','destination']) {
        assert.ok(form[0].includes('name="'+key+'"'),key);
      }
    }
  }
  assert.deepEqual(declarations,['join.html']);
  for(const file of ['join.html','sports.html','is.html','card.html']) {
    assert.ok(read(file).includes("'form-name':'thorshall-join-click'"),file);
  }
});

for (const file of ['card.html','is.html','sports.html']) {
  test(file+' sends a single attribution event even when beacon delivery is unavailable',async()=>{
    const code=[...read(file).matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map(m=>m[1]).find(script=>script.includes('thorshall-join-click'));
    assert.ok(code);
    for (const mode of ['accepted','refused','missing','throws']) {
      let click, redirect, beacon;
      const sent=[];
      const link={addEventListener(type,fn){if(type==='click')click=fn;}};
      const navigator=mode==='missing'?{}:{sendBeacon(url,blob){
        assert.equal(url,'/');
        if(mode==='throws')throw Error('Unavailable');
        if(mode==='accepted')beacon=blob;
        return mode==='accepted';
      }};
      vm.runInNewContext(code,{
        URLSearchParams, Blob, navigator, location:{search:'',replace(url){redirect=url;}},
        document:{referrer:'',querySelectorAll:()=>[link],getElementById:()=>link},
        fetch:async(url,options)=>{sent.push([url,options]);}
      });
      if(file==='card.html')assert.equal(redirect,'https://rainbet.com?r=thorshall');
      else click();
      assert.equal(sent.length+(beacon?1:0),1);
      if(file!=='sports.html')assert.equal(!!beacon,mode==='accepted');
      if(sent.length){
        assert.equal(sent[0][0],'/');
        assert.equal(sent[0][1].method,'POST');
        assert.equal(sent[0][1].keepalive,true);
      }
      const values=new URLSearchParams(beacon?await beacon.text():sent[0][1].body);
      assert.equal(values.get('form-name'),'thorshall-join-click');
      assert.equal(values.get('destination'),'https://rainbet.com?r=thorshall');
      assert.equal(values.get('source'),{'card.html':'qr-card','sports.html':'sports-page','is.html':'is-page'}[file]);
    }
  });
}

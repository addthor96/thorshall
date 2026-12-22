'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {isPublic} = require('../netlify/lib/publish-site.cjs');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('the static site includes public media and excludes server and tooling files', () => {
  for (const file of ['index.html','robots.txt','sitemap.xml','_headers','_redirects','site.webmanifest',
    'assets/hall-home.js','img/slots/ten.png','videos/deposit.webp','videos/withdraw.mp4',
    'assets/partner-dashboard.js','assets/admin.css','hunt-admin.js','a'.repeat(32)+'.txt']) {
    assert.ok(isPublic(file),file);
  }
  for (const file of ['.env','.git/config','README.md','package.json','package-lock.json','netlify.toml',
    'netlify/views/hunts-admin.html','netlify/functions/partner-dashboard.js','tests/example.js',
    'node_modules/library/index.js','docs/giveaways.md','assets/.hidden.js','img/../private.js']) {
    assert.equal(isPublic(file),false,file);
  }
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

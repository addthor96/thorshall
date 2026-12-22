'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const page = code => fs.readFileSync(path.join(__dirname, '..', code + '.html'), 'utf8');
test('compact campaign headers reserve room for the full link label on a small phone',()=>{
  for(const name of ['t1','t2','t3','t4','t5','t6','arshan','ecessorios-business','piyush','radhika','Sharma','tilraun']){
    const html=page(name);
    assert.match(html,/@media \(max-width:380px\)\{\s*\.nav\{gap:8px\}/,name);
    assert.match(html,/\.nav-cta\{white-space:nowrap/,name);
    assert.match(html,/sizes="37px"/,name);
  }
});
test('training preload uses the built-in audio and keeps the age checkbox required even on timeout',()=>{
  const html=page('training');
  const script=html.split('<script>')[1].split('</script>')[0];
  new vm.Script(script);
  const head=script.slice(script.indexOf('const ASSETS ='),script.indexOf('const SOUND_VOLUME ='));
  const preload=script.slice(script.indexOf('function preloadAssets()'),script.indexOf('const BUILD ='));
  assert.match(script,/if\(!buffer\) return synthFallback/);
  for(const slow of [false,true]){
    const dom={preloadText:{},preloadFill:{style:{}},startBtn:{disabled:true},ageCheck:{checked:false}};
    const state={assetsReady:false,ageAccepted:false};
    let timer;
    const images=[];
    vm.runInNewContext(head+preload+';preloadAssets();',{
      dom,state,Image:class{set src(url){images.push(url);if(!slow)this.onload()}},
      setTimeout:fn=>{timer=fn},fetch:()=>assert.fail('Unexpected request for missing recording')
    });
    assert.equal(images.length,11);
    assert.equal(state.assetsReady,!slow);
    timer();
    assert.equal(state.assetsReady,true);
    assert.equal(dom.startBtn.disabled,true);
    assert.match(dom.preloadText.textContent,/synthesized sound/);
  }
});
test('all partner landings retain the 18+ notice and affiliate disclosure',()=>{
  const sites=['t1','t2','t3','t4','t5','t6','arshan','ayush','ecessorios-business','piyush','radhika','Sharma','tilraun','mithra'];
  for (const name of sites) {
    const footer=page(name).match(/<footer\b[^>]*>[\s\S]*?<\/footer>/i)?.[0] || '';
    assert.match(footer,/18\+/,name);
    assert.match(footer,/href="\/affiliate-disclosure"/,name);
  }
});
test('historical Sharma stats resolve to the existing Arshan report and never T5',()=>{
  const join=page('join');
  const routes=fs.readFileSync(path.join(__dirname,'..','_redirects'),'utf8').split(/\r?\n/);
  const refs=name=>Array.from(join.matchAll(new RegExp(name+":'([^']+)'","g")),m=>m[1]);
  assert.equal(refs('arshan').length,2);
  assert.deepEqual(refs('arshan'),refs('sharma'));
  assert.notDeepEqual(refs('t5'),refs('sharma'));
  for (const suffix of ['','.html']) assert.ok(routes.includes('/Sharma-stats1'+suffix+' /arshan-stats1 302!'));
  assert.match(page('arshan-stats1'),/rainbet-stats-arshan-range/);
  assert.match(page('arshan-stats1'),/stats-session/);
});

for (const [code, id, destination] of [
  ['t1', '130933', 'https://playrainbet.com/t5cni9vfb'],
  ['t2', '150649', 'https://playrainbet.com/tggbn1yfr']
]) {
  const html = page(code);
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const form = html.match(/<form[^>]+RainbetClickForm[^>]*>[\s\S]*?<\/form>/)[0];
  const values = [...form.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map(m => m.slice(1));

  for (const state of ['pending', 'offline', 'success']) {
    test(code + ' header and hero keep native navigation with ' + state + ' analytics', async () => {
      const requests = [];
      const events = [];
      const links = [...html.matchAll(/<a\b[^>]*data-rainbet-link[^>]*>/g)].map(([tag]) => ({
        href: /href="([^"]+)"/.exec(tag)[1],
        dataset: {buttonLocation: /data-button-location="([^"]+)"/.exec(tag)[1]},
        addEventListener(name, cb) { this[name] = cb; }
      }));
      assert.deepEqual(links.map(a => a.dataset.buttonLocation), ['header', 'hero']);
      const location = {href: 'https://thorshall.gg/' + code};
      vm.runInNewContext(script, {
        window: {location}, URLSearchParams, FormData: URLSearchParams,
        document: {
          getElementById: name => name === code + 'RainbetClickForm' ? values : null,
          querySelectorAll: selector => selector === '[data-rainbet-link]' ? links : []
        },
        gtag(...args) { events.push(args); },
        fetch: async (url, options) => {
          requests.push({url, options});
          if (state === 'offline') throw new Error('Offline test');
          if (state === 'pending') return new Promise(() => {});
          return {ok: true};
        }
      });
      for (const link of links) {
        assert.equal(link.href, destination);
        let cancelled = false;
        const result = link.click({preventDefault() { cancelled = true; }});
        assert.equal(cancelled, false);
        assert.equal(result, undefined);
        const {url, options} = requests.shift();
        assert.equal(url, '/');
        assert.equal(options.method, 'POST');
        assert.equal(options.keepalive, true);
        const body = new URLSearchParams(options.body);
        assert.equal(body.get('form-name'), code + '-rainbet-click');
        assert.equal(body.get('button_location'), link.dataset.buttonLocation);
        assert.equal(body.get('campaign_id'), id);
        assert.equal(body.get('destination'), link.href);
        assert.ok(Number.isFinite(Date.parse(body.get('clicked_at'))));
        assert.equal(events.shift()[2].campaign_id, id);
      }
      await new Promise(setImmediate);
      assert.equal(requests.length, 0);
      assert.equal(events.length, 0);
      assert.equal(location.href, 'https://thorshall.gg/' + code);
    });
  }
}

test('Mithra logo link has an accessible name and preserves the partner route', () => {
  assert.match(page('mithra'), /<a href="\/join\?src=mithra&amp;campaign=mithra"[^>]*>\s*<img src="img\/rainbet-logo\.png" alt="Join Rainbet through Mithra"/);
});

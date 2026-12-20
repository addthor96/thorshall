'use strict';

// Counts successful redirect requests. No cookies, IPs, user agents, referrers,
// device IDs or geographic tracking data are written to the counter.
const DAY = 86400000, MINUTE = 60000;
const COUNTRIES = new Set((
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ ' +
  'TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' '));
// A conservative floor, not clearance elsewhere. Publisher must separately
// limit where the ad is displayed, including local age and advertising rules.
const BLOCKED = new Set((
  'US AS GU MP PR UM VI FR BL GF GP MF MQ NC PF PM RE TF WF YT NL AW BQ CW SX ' +
  'AU CC CX HM NF AT DE GB GG JE IM AI BM IO VG KY FK GI MS PN SH GS TC ES SE'
).split(' '));
const HEADERS = {
  'Cache-Control':'private, no-store, max-age=0',
  'CDN-Cache-Control':'no-store',
  'Netlify-CDN-Cache-Control':'no-store',
  'X-Robots-Tag':'noindex, nofollow, noarchive',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"
};
const failure = (status = 404) => new Response(null, {status,headers:HEADERS});
const iso = ms => new Date(ms).toISOString();
const dateOf = ms => iso(ms).slice(0,10);
const dayKey = (scope, day) => 'smt-clicks/' + scope + '/' + dateOf(day);

function parseUtc(value) {
  if(typeof value !== 'string' || !/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return NaN;
  const ms = Date.parse(value);
  const canonical = value.includes('.') ? value : value.slice(0,-1)+'.000Z';
  return Number.isFinite(ms) && iso(ms) === canonical ? ms : NaN;
}
function windowFor(config) {
  if(!config || !/^[1-9]\d{0,14}$/.test(String(config.id)) || String(config.id) === '89073' ||
     typeof config.scope !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,100}$/i.test(config.scope) ||
     typeof config.start !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(config.start)) return null;
  const start = parseUtc(config.start+'T00:00:00.000Z');
  if(!Number.isFinite(start)) return null;
  return {start,end:config.continued === true ? Infinity : start + 30*DAY};
}
function destination(raw) {
  if(typeof raw !== 'string' || raw.length > 2048 ||
     !/^https:\/\/(?:playrainbet|rainbet)\.com\//.test(raw) || /[\s\\#]/.test(raw)) return null;
  let url;
  try { url = new URL(raw) } catch { return null }
  if(!['https://playrainbet.com','https://rainbet.com'].includes(url.origin) ||
     url.username || url.password || url.pathname.startsWith('//')) return null;
  // Never interpolate values from the incoming request.
  if(url.pathname === '/' && ![...url.searchParams.values()].some(v=>v.trim())) return null;
  return url.href;
}
function allowed(context, list) {
  const country = context?.geo?.country?.code;
  if(typeof country !== 'string' || !COUNTRIES.has(country) || BLOCKED.has(country) ||
     typeof list !== 'string' || list.length > 2048) return false;
  const codes = list.toUpperCase().split(',').map(c=>c.trim());
  return codes.every(c=>COUNTRIES.has(c)) && codes.includes(country);
}
function navigation(request) {
  if(request?.method !== 'GET' || typeof request.url !== 'string' ||
      typeof request.headers?.get !== 'function') return false;
  let url;
  try { url = new URL(request.url) } catch { return false }
  if(url.protocol !== 'https:' || url.search || url.username || url.password) return false;
  const header = key=>request.headers.get(key) || '';
  const ua = header('user-agent');
  if(!ua.trim() || /bot|spider|crawler|crawl[ /]|headless|curl|wget|python|lighthouse|preview|facebookexternalhit|whatsapp|slurp|monitor|unfurl|scraper|httpclient|postman|axios|undici|go-http-client|^node$/i.test(ua)) return false;
  if(['purpose','sec-purpose','x-purpose','x-moz'].some(k=>/prefetch|prerender|preview/i.test(header(k)))) return false;
  const dest = header('sec-fetch-dest'), mode = header('sec-fetch-mode'), user = header('sec-fetch-user');
  if((dest && dest !== 'document') || (mode && mode !== 'navigate') || (user && user !== '?1')) return false;
  return (dest === 'document' && mode === 'navigate' && user === '?1') ||
    /(?:^|,)\s*(?:text\/html|application\/xhtml\+xml)(?:\s*[,;]|\s*$)/i.test(header('accept'));
}

// Store counts and the range of observed offsets per active minute. A snapshot
// cutting through a populated bucket stays unavailable if its count is ambiguous.
function countUntil(doc,day,until) {
  if(!doc || doc.v !== 1 || !doc.minutes || typeof doc.minutes !== 'object' || Array.isArray(doc.minutes)) return null;
  let total=0, selected=0, first=Infinity;
  for(const [slot,bucket] of Object.entries(doc.minutes)) {
    if(!/^\d{1,4}$/.test(slot) || String(Number(slot)) !== slot || Number(slot) >= 1440 ||
       !Array.isArray(bucket) || bucket.length !== 3 || !bucket.every(Number.isSafeInteger)) return null;
    const [n,lo,hi]=bucket;
    if(n<1 || lo<0 || hi<lo || hi>=MINUTE || (n===1 && lo!==hi)) return null;
    const minute = day+Number(slot)*MINUTE;
    first=Math.min(first,minute+lo);
    total+=n;
    if(minute+hi < until) selected+=n;
    else if(minute+lo < until) return null;
  }
  if(!total || !Number.isSafeInteger(total) || total !== doc.total || first !== parseUtc(doc.firstAt)) return null;
  return selected;
}
function record(previous,day,ms) {
  if(previous != null && countUntil(previous,day,day+DAY) == null) throw Error('Counter unavailable');
  const minutes = {...previous?.minutes};
  const slot = Math.floor((ms-day)/MINUTE), offset = ms%MINUTE;
  const [n,lo,hi] = minutes[slot] || [0,offset,offset];
  minutes[slot] = [n+1,Math.min(offset,lo),Math.max(offset,hi)];
  const total = (previous?.total || 0)+1;
  if(!Number.isSafeInteger(total)) throw Error('Counter unavailable');
  return {v:1,firstAt:iso(Math.min(ms,previous ? parseUtc(previous.firstAt) : ms)),total,minutes};
}

async function redirect({request,context,config,env,store,now,local=false}) {
  const period = windowFor(config);
  const ms = typeof now === 'string' ? parseUtc(now) : now instanceof Date ? now.getTime() : now;
  if(local || env?.SMT_BANNER_ENABLED !== 'yes' || !period || !Number.isSafeInteger(ms) || ms>=Date.UTC(2100,0,1) ||
     ms < period.start || ms >= period.end || !allowed(context,env.SMT_APPROVED_COUNTRIES) || !navigation(request)) return failure();
  const url = destination(config.trackingUrl);
  if(!url) return failure();
  const day=ms-ms%DAY;
  try {
    await store.update(dayKey(config.scope,day), current=>record(current,day,ms));
  } catch {
    // A counted navigation and a redirect should succeed or fail together.
    return failure(503);
  }
  return new Response(null,{status:302,headers:{...HEADERS,Location:url}});
}

async function counts({store,config,from,to}) {
  const period=windowFor(config), start=parseUtc(from), end=parseUtc(to);
  if(!period || !(end>start) || start%DAY!==0 || start<period.start || end>period.end || end-start>31*DAY) return null;
  let total=0;
  try {
    const keys=[];
    for(let day=start;day<end;day+=DAY) keys.push(day);
    // Bound parallel reads for one month of UTC day partitions.
    for(let i=0;i<keys.length;i+=6) {
      const items=await Promise.all(keys.slice(i,i+6).map(async day=>[day,await store.get(dayKey(config.scope,day))]));
      for(const [day,doc] of items) {
        if(doc==null) continue;
        const n=countUntil(doc,day,end);
        if(n==null) return null;
        total+=n;
      }
    }
  } catch { return null }
  return total>0 && Number.isSafeInteger(total) ? total : null;
}
const validList=list=>list.split(',').every(code=>COUNTRIES.has(code)&&!BLOCKED.has(code));
module.exports = {redirect,counts,validList};

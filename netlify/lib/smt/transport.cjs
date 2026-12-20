'use strict';
// Only these fixed hosts can receive credentials. Nothing is read from disk,
// logged, or written to either account. Inject a fetch substitute for tests.
const PORTAL = 'https://portal.rainbetpartners.com/api/customer/v1/partner/report';
const MAX_BYTES = 2 * 1024 * 1024;
const FIELDS = new Map([
  ['visits_count', 'visits'], ['registrations_count', 'registrations'],
  ['first_deposits_count', 'ftd'], ['wager', 'wager'], ['deposits_sum', 'deposits'],
  ['ggr', 'ggr'], ['ngr', 'ngr'], ['sb_ngr', 'sbNgr'],
  ['depositing_players_count','depositors']
]);
const OPTIONAL = new Set(['depositing_players_count', 'ngr', 'sb_ngr', 'ggr', 'first_deposits_count']);
const ALIAS = new Map([['ftd_count','first_deposits_count'], ['casino_ggr','ggr'], ['casino_ngr','ngr']]);
const COUNT = new Set(['visits','registrations','ftd','depositors']);
const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
class ReportError extends Error {}
function requireThat(ok, reason = 'Incomplete or ambiguous campaign report. No figures were saved.') {
  if (!ok) throw new ReportError(reason);
}

// The calling code can safely display a failure without revealing a response,
// request headers, a redirect location, or even an exception from fetch.
async function request(transport, url, options, consume) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new ReportError('Report request timed out.'));
        controller.abort();
      }, 15000);
    });
    const work = async () => {
      const response = await transport(url, { ...options, redirect:'manual',
        cache:'no-store', credentials:'omit', signal:controller.signal });
      requireThat(!response.redirected, 'Unexpected redirect. Request stopped.');
      return consume(response);
    };
    return await Promise.race([work(), deadline]);
  } catch (error) {
    if (error instanceof ReportError) throw error;
    throw new ReportError('Could not read the report service response. Check the connection and retry.');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function limitedBody(response, columnError = false) {
  requireThat(response.status === 200 || columnError, [401,403].includes(response.status)
    ? 'Report access denied. Check your session or reporting token.'
    : 'Report service unavailable. Please retry later.');
  const reason = 'Campaign report exceeds the supported size.';
  requireThat(!(Number(response.headers?.get?.('content-length')) > MAX_BYTES), reason);
  if (!response.body?.getReader) {
    const body = await response.text();
    requireThat(Buffer.byteLength(body) <= MAX_BYTES, reason);
    return body;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      requireThat(size <= MAX_BYTES, reason);
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
}

// JSON.parse silently keeps the last duplicate property. Reject duplicates
// (including escaped spellings) before accepting any financial totals.
function parseJson(text, preserveDecimals = false) {
  const stack = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]/g)) {
    const token = match[0];
    if (token === '{' || token === '[') {
      requireThat(stack.length < 48);
      stack.push(token === '{' ? new Set() : null);
    } else if (token === '}' || token === ']') stack.pop();
    else if (stack.at(-1)) {
      let j = match.index + token.length;
      while (/\s/.test(text[j])) ++j;
      if (text[j] === ':') {
        const key = JSON.parse(token);
        requireThat(!stack.at(-1).has(key));
        stack.at(-1).add(key);
      }
    }
  }
  return JSON.parse(text, preserveDecimals ? (key, value, context) => {
    if (typeof value !== 'number') return value;
    // Tiny decimal literals may arrive as e.g. 1e-8. Shift the decimal
    // point in the literal itself instead of rounding through a double.
    const source = context?.source ?? String(value);
    if (!/[eE]/.test(source)) return source;
    const [,sign,whole,frac='',exponent] = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(source);
    requireThat(source.length <= 64 && Math.abs(Number(exponent)) <= 64);
    const digits = whole + frac, pos = whole.length + Number(exponent);
    if (pos <= 0) return sign + '0.' + '0'.repeat(-pos) + digits;
    if (pos >= digits.length) return sign + digits.padEnd(pos,'0');
    return sign + digits.slice(0,pos) + '.' + digits.slice(pos);
  } : undefined);
}

function noError(obj) {
  requireThat(isRecord(obj));
  for (const key of ['ok','success','available']) {
    requireThat(!Object.hasOwn(obj,key) || obj[key] === true);
  }
  requireThat(!['error','failed','pending','processing'].includes(String(obj.status).toLowerCase()));
  for (const v of [obj.error,obj.errors]) {
    requireThat(!v || (typeof v === 'object' && Object.keys(v).length === 0));
  }
}

function metricValue(raw, field) {
  for (let i = 0; i < 3 && isRecord(raw); ++i) {
    noError(raw);
    requireThat(Object.hasOwn(raw,'amount') !== Object.hasOwn(raw,'value')
      && (raw.currency == null || raw.currency === 'USD'));
    raw = Object.hasOwn(raw,'amount') ? raw.amount : raw.value;
  }
  if (raw === null) return null;
  requireThat(typeof raw === 'string');
  const s = raw.trim();
  requireThat(s.length <= 64 && /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s));
  const decimal = s.replace(/,/g,'');
  if (COUNT.has(field)) {
    requireThat(/^\d+(?:\.0+)?$/.test(decimal) && Number.isSafeInteger(Number(decimal)));
    return Number(decimal);
  }
  requireThat((decimal.split('.')[1]?.length || 0) <= 8, 'Unsupported precision in report. Check the source.');
  return decimal;
}

function parseTotals(data, campaignId, bounds) {
  const candidates = [];
  function examine(obj) {
    noError(obj);
    // Some responses omit the requested interval. Any echoed bounds must
    // describe the exact same UTC instants before totals can be recorded.
    for (const context of [obj, obj.meta, obj.range, obj.filters, obj.meta?.filters, obj.meta?.range]) {
      if (!isRecord(context)) continue;
      for (const key of ['from','to']) {
        if (Object.hasOwn(context,key)) {
          requireThat(instant(context[key]) === bounds[key], 'Report dates differ from the requested interval.');
        }
      }
      for (const id of ['campaign_id','campaignId']) {
        if (Object.hasOwn(context,id)) requireThat(context[id] === campaignId);
      }
      for (const key of ['campaign_ids','campaign_ids[]','campaignIds']) {
        if (!Object.hasOwn(context,key)) continue;
        const ids = context[key];
        requireThat(Array.isArray(ids) && ids.length === 1 && ids[0] === campaignId);
      }
      requireThat(!['account','all','all_campaigns'].includes(String(context.scope).toLowerCase()));
      for (const key of ['currency','conversion_currency']) {
        if (Object.hasOwn(context,key)) requireThat(context[key] === 'USD');
      }
    }
  }
  function visit(obj) {
    examine(obj);
    for (const key of ['totals','summary']) {
      if (Object.hasOwn(obj,key)) candidates.push(obj[key]);
    }
    for (const key of ['rows','result','data']) {
      const child = obj[key];
      if (isRecord(child)) visit(child);
      if (Array.isArray(child)) {
        requireThat(child.length <= 1);
        if (child.length) examine(child[0]);
      }
    }
  }
  visit(data);
  requireThat(candidates.length === 1);
  let raw = candidates[0];
  if (isRecord(raw) && Object.hasOwn(raw,'data')) {
    examine(raw);
    requireThat(!Object.keys(raw).some(key => FIELDS.has(key) || ALIAS.has(key)));
    raw = raw.data;
  }
  if (Array.isArray(raw) && raw.length === 1) raw = raw[0];
  const metrics = {};
  function collect(key,val) {
    const field = FIELDS.get(ALIAS.get(key) || key);
    if (field && isRecord(val)) examine(val);
    if (!field) return;
    requireThat(!Object.hasOwn(metrics,field));
    metrics[field] = metricValue(val,field);
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      examine(item);
      const keys = ['name','key','column'].filter(k => Object.hasOwn(item,k));
      requireThat(keys.length === 1 && typeof item[keys[0]] === 'string'
        && Object.hasOwn(item,'value') !== Object.hasOwn(item,'amount'));
      collect(item[keys[0]], Object.hasOwn(item,'value') ? item.value : item.amount);
    }
  } else {
    examine(raw);
    for (const [key,value] of Object.entries(raw)) collect(key,value);
  }
  for (const key of ['visits','registrations','deposits','wager']) requireThat(metrics[key] != null);
  return Object.fromEntries(Array.from(FIELDS.values(), key => [key, metrics[key] ?? null]));
}

function instant(value) {
  requireThat(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === (value.includes('.') ? value : value.slice(0,-1) + '.000Z'),
    'Invalid report date. Use UTC.');
  return Date.parse(value);
}

// A column rejection may identify one or several unavailable metrics. Never
// change campaign, currency, dates, or required columns to satisfy a retry.
async function rejectedColumns(response) {
  const body = (await limitedBody(response,true)).trim();
  if (!body || body.length > 16384) return null;
  const rejected = new Set();
  function matches(text) {
    const lower = text.toLowerCase();
    const words = lower.match(/[a-z0-9_]+/g) || [];
    const names = words.map(w => ALIAS.get(w) || w).filter(w => FIELDS.has(w));
    const reason = lower.replace(/_/g,' ');
    if (/\b(?:campaign|token|date|from|currency|authentication|credentials|account|range)\b/.test(reason)
      || !/\b(?:unsupported|invalid|unknown|unrecognized|denied|forbidden|not (?:available|allowed|supported|valid|recognized|permitted|authorized)|does not exist|not a valid choice)\b/.test(reason)) return false;
    if (!names.length) {
      // Older endpoints can reject the extended selection without naming
      // the unsupported column. Try only the site's known baseline once.
      return /\bcolumns?\b/.test(reason)
        && !/\b(?:denied|forbidden|not authorized)\b/.test(reason)
        && !words.some(w => w.includes('_') && !w.includes('column'));
    }
    if (!names.every(name => OPTIONAL.has(name))) return false;
    names.forEach(name => rejected.add(name));
    return true;
  }
  function columnError(entry) {
    if (typeof entry === 'string') return matches(entry);
    if (!isRecord(entry)) return false;
    const fields = Object.keys(entry);
    if (fields.length && fields.every(k => k === 'columns' || OPTIONAL.has(ALIAS.get(k) || k))) {
      return fields.every(k => {
        const messages = [entry[k]].flat();
        return messages.length && messages.every(m => typeof m === 'string' && matches(k + ' ' + m));
      });
    }
    const path = entry.field ?? entry.path ?? entry.loc ?? entry.source?.parameter ?? entry.column ?? '';
    if (path && !/\bcolumns?\b/i.test(String(path)) && !OPTIONAL.has(ALIAS.get(path) || path)) return false;
    return matches([path,entry.message,entry.msg,entry.detail,entry.code].join(' '));
  }
  if (!body.startsWith('{')) {
    if (/[<>{}\[\]\n]/.test(body) || !matches(body)) return null;
  } else {
    const data = parseJson(body);
    if (['data','totals','summary','rows','result'].some(k => Object.hasOwn(data,k))) return null;
    const scoped = data.field ?? data.path ?? data.loc ?? data.source?.parameter ?? data.column;
    const errors = data.errors ?? data.error ?? (scoped ? data : data.message ?? data.detail);
    const entries = Array.isArray(errors) ? errors : [errors];
    if (!entries.length || !entries.every(columnError)) return null;
  }
  return rejected.size ? [...rejected] : ['depositing_players_count'];
}

async function readDirect({token,campaignId,from,to} = {}, transport = global.fetch) {
  requireThat((typeof campaignId === 'string' || Number.isSafeInteger(campaignId))
    && /^[1-9]\d{0,15}$/.test(String(campaignId)) && Number.isSafeInteger(Number(campaignId)),
    'Invalid campaign ID.');
  const bounds = {from:instant(from), to:instant(to)};
  requireThat(bounds.from < bounds.to, 'Report end must follow its start.');
  requireThat(typeof token === 'string' && token.length <= 8192
    && /^(?:(?:Bearer|Token) )?[!-~]+$/i.test(token), 'Invalid reporting token.');
  const params = new URLSearchParams({
    async:'false', from, to, exchange_rates_date:'2019-01-01', conversion_currency:'USD'
  });
  params.append('campaign_ids[]', String(campaignId));
  const auth = /^(Bearer|Token) /i.test(token) ? [token] : [token, 'Bearer ' + token];
  const omitted = new Set();
  let authIndex = 0, columnRetries = 0;
  // Some versions return one bad field per request. Bound both retry paths.
  for (let attempt=0; attempt < 5; ++attempt) {
    const query = new URLSearchParams(params);
    for (const key of FIELDS.keys()) {
      if (!omitted.has(key)) query.append('columns[]',key);
    }
    const result = await request(transport, PORTAL + '?' + query, {
      method:'GET', headers:{Accept:'application/json', Authorization:auth[authIndex]}
    }, async response => {
      if (authIndex + 1 < auth.length && [401,403].includes(response.status)) {
        authIndex++;
        return null;
      }
      if (columnRetries < 3 && [400,422].includes(response.status)) {
        const rejected = await rejectedColumns(response);
        if (rejected && rejected.every(key => !omitted.has(key))) {
          rejected.forEach(key => omitted.add(key));
          columnRetries++;
          return null;
        }
      }
      const metrics = parseTotals(parseJson(await limitedBody(response),true), String(campaignId), bounds);
      for (const key of omitted) metrics[FIELDS.get(key)] = null;
      return metrics;
    });
    if (result !== null) return result;
  }
  throw new ReportError('Report access denied.');
}

module.exports = {readDirect};

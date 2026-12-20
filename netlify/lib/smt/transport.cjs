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
// Distinct from a numeric report (including all zeroes) and from the null
// request-retry signal. Never pass this marker to the financial ledger.
const NO_TOTALS = Symbol('no totals');
const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// Only these identifiers can reach the admin report. Never store a response
// body, upstream error string, URL, credentials or client exception.
const ISSUES = Object.freeze({
  token: 'The server reporting token has an invalid format.',
  redirect: 'The reporting service redirected the request. The redirect was blocked.',
  timeout: 'The reporting service timed out. Try again later.',
  network: 'The server could not read the reporting service response. Try again later.',
  size: 'The campaign report exceeded the response size limit.',
  json: 'The reporting service returned an unreadable report instead of valid JSON.',
  upstream: 'The API returned an error or an unfinished report. Try again later.',
  empty: 'The API returned an empty report. No financial totals were confirmed.',
  disappeared: 'The API returned no totals for a period with saved figures. Review the last report and refresh again before settlement.',
  totals: 'The API response contained missing or inconsistent totals. No figures were saved.',
  campaign: 'The report did not match the selected campaign.',
  unscoped: 'The report did not identify a campaign. No account totals were used.',
  page: 'The report is split across pages. A complete campaign report is required.',
  grouping: 'Expected one summary row per campaign. The API returned additional groups.',
  cells: 'A report row contained missing or duplicate column names.',
  mismatch: 'The campaign row and the report totals disagree. The last verified figures were retained.',
  dates: 'The report dates could not be verified against the requested UTC period.',
  currency: 'The report currency did not match USD.',
  visits: 'The report is missing the tracked visits count.',
  registrations: 'The report is missing the registration count.',
  deposits: 'The report is missing the deposit total.',
  wager: 'The report is missing the wager total.',
  precision: 'A reported amount has more than eight significant decimal places.',
  format: 'The report contains incomplete, duplicate or conflicting values.',
  save: 'The dashboard could not validate or save the report.',
  401: 'The API rejected authentication. Check the server reporting token.',
  403: 'The API denied access. Check reporting permissions for this campaign.',
  400: 'The API rejected the report request. Check its dates and selected fields.',
  422: 'The API rejected the report parameters. Check which fields it supports.',
  429: 'The API rate limit was reached. Wait before refreshing again.'
});
function issueText(code) {
  if (typeof code === 'string' && /^http_[2-5]\d\d$/.test(code)) {
    const status = code.slice(5);
    return 'HTTP ' + status + ' · ' + (ISSUES[status] || 'The reporting service did not return a usable report.');
  }
  if (typeof code === 'string' && Object.hasOwn(ISSUES,code)) return ISSUES[code];
  return 'Select Refresh month to run a new check.';
}
class ReportError extends Error {
  constructor(code) { super(issueText(code)); this.code = code; }
}
function issueCode(error) {
  if (!(error instanceof ReportError)) return 'save';
  const code = error.code;
  return typeof code === 'string' && (Object.hasOwn(ISSUES,code) || /^http_[2-5]\d\d$/.test(code)) ? code : 'format';
}
function requireThat(ok, code = 'format') {
  if (!ok) throw new ReportError(code);
}

// The calling code can safely display a failure without revealing a response,
// request headers, a redirect location, or even an exception from fetch.
async function request(transport, url, options, consume) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new ReportError('timeout'));
        controller.abort();
      }, 15000);
    });
    const work = async () => {
      const response = await transport(url, { ...options, redirect:'manual',
        cache:'no-store', credentials:'omit', signal:controller.signal });
      requireThat(!response.redirected && !(response.status>=300 && response.status<400), 'redirect');
      return consume(response);
    };
    return await Promise.race([work(), deadline]);
  } catch (error) {
    if (error instanceof ReportError) throw error;
    throw new ReportError('network');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function limitedBody(response, columnError = false) {
  requireThat(response.status === 200 || columnError, 'http_' + response.status);
  const reason = 'size';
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
    requireThat(!Object.hasOwn(obj,key) || obj[key] === true,'upstream');
  }
  requireThat(!['error','failed','pending','processing'].includes(String(obj.status).toLowerCase()),'upstream');
  for (const v of [obj.error,obj.errors]) {
    requireThat(!v || (typeof v === 'object' && Object.keys(v).length === 0),'upstream');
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
  // A fixed-width decimal can include padding beyond ledger precision.
  // Strip only trailing zeros beyond the eighth place, never round a value.
  const exact = decimal.replace(/(\.\d{8})0+$/, '$1');
  requireThat((exact.split('.')[1]?.length || 0) <= 8, 'precision');
  return exact;
}

// Inline reports encode *each* row (including the total) as named cells.
// Decode into a dictionary without accepting duplicate names or aliases.
function namedRow(cells, examine) {
  const row = Object.create(null);
  requireThat(Array.isArray(cells) && cells.length > 0, 'cells');
  for (const item of cells) {
    examine(item);
    const keys = ['name','key','column'].filter(k => Object.hasOwn(item,k));
    const name = item[keys[0]];
    requireThat(keys.length === 1 && typeof name === 'string' && name.length > 0
      && Object.hasOwn(item,'value') !== Object.hasOwn(item,'amount'), 'cells');
    const key = ALIAS.get(name) || name;
    requireThat(!Object.hasOwn(row,key), 'cells');
    row[key] = Object.hasOwn(item,'value') ? item.value : item.amount;
  }
  return row;
}

function parseTotals(data, campaignId, bounds) {
  const candidates = [], envelopes = [];
  let groups, scoped = false;
  function examine(obj, allowZeroCurrency=false) {
    noError(obj);
    let matched = false;
    // Some responses omit the requested interval. Any echoed bounds must
    // describe the exact same UTC instants before totals can be recorded.
    for (const context of [obj, obj.meta, obj.range, obj.filters, obj.meta?.filters, obj.meta?.range]) {
      if (!isRecord(context)) continue;
      for (const key of ['from','to']) {
        if (Object.hasOwn(context,key)) {
          requireThat(instant(context[key]) === bounds[key], 'dates');
        }
      }
      for (const id of ['campaign_id','campaignId']) {
        if (Object.hasOwn(context,id)) {
          requireThat(context[id] === campaignId,'campaign');
          matched = true;
        }
      }
      for (const key of ['campaign_ids','campaign_ids[]','campaignIds']) {
        if (!Object.hasOwn(context,key)) continue;
        const ids = context[key];
        requireThat(Array.isArray(ids) && ids.length === 1 && ids[0] === campaignId,'campaign');
        matched = true;
      }
      requireThat(!['account','all','all_campaigns'].includes(String(context.scope).toLowerCase()),'campaign');
      for (const key of ['currency','conversion_currency']) {
        if (Object.hasOwn(context,key)) requireThat(context[key] === 'USD' ||
          (allowZeroCurrency && context === obj && key === 'currency' && context.currency === 'N/A'),'currency');
      }
    }
    return matched;
  }
  function visit(obj) {
    if (examine(obj)) scoped = true;
    if (Object.hasOwn(obj,'report_type')) requireThat(obj.report_type === 'inline','upstream');
    for (const page of [obj,obj.pagination,obj.meta?.pagination]) {
      if (!isRecord(page)) continue;
      if (Object.hasOwn(page,'current_page')) requireThat(page.current_page === '1','page');
      if (Object.hasOwn(page,'total_pages')) requireThat(page.total_pages === '1' ||
        (page.total_pages === '0' && obj.total_count === '0'),'page');
    }
    envelopes.push(obj);
    for (const key of ['totals','summary']) {
      if (Object.hasOwn(obj,key)) candidates.push(obj[key]);
    }
    for (const key of ['rows','result','data']) {
      const child = obj[key];
      if (isRecord(child)) visit(child);
      if (Array.isArray(child)) {
        if (child.some(Array.isArray)) {
          requireThat(!groups && child.every(Array.isArray),'grouping');
          groups = child;
          continue;
        }
        requireThat(child.length <= 1);
        if (child.length) examine(child[0]);
      }
    }
  }
  visit(data);
  requireThat(candidates.length <= 1,'totals');
  let raw = candidates[0];
  if (isRecord(raw) && Object.hasOwn(raw,'data')) {
    if (examine(raw)) scoped = true;
    envelopes.push(raw);
    requireThat(!Object.keys(raw).some(key => FIELDS.has(key) || ALIAS.has(key)));
    raw = raw.data;
  }
  if (!candidates.length || (Array.isArray(raw) && !raw.length)) {
    // An empty totals array or an explicitly zero-length result confirms
    // that the service responded. Neither confirms a single metric value.
    let emptyRows = false, zeroCount = false;
    for (const obj of envelopes) {
      for (const part of [obj,obj.meta,obj.pagination,obj.meta?.pagination]) {
        if (!isRecord(part)) continue;
        noError(part);
        requireThat(!part.message && !Object.keys(part).some(k=>FIELDS.has(k)||ALIAS.has(k)),'totals');
        for (const key of ['count','total_count','total']) {
          if (!Object.hasOwn(part,key)) continue;
          requireThat(typeof part[key]==='string' && /^0(?:\.0+)?$/.test(part[key]),'totals');
          zeroCount = true;
        }
      }
      for (const key of ['rows','data','result']) {
        const child = obj[key];
        if (!Object.hasOwn(obj,key) || isRecord(child)) continue;
        requireThat(Array.isArray(child) && !child.length,'totals');
        emptyRows = true;
      }
    }
    requireThat(candidates.length === 1 || (emptyRows && zeroCount),'totals');
    return NO_TOTALS;
  }
  if (Array.isArray(raw) && raw.length === 1) raw = raw[0];
  function decode(row) {
    const metrics = {};
    if (examine(row,true)) scoped = true;
    for (const [key,val] of Object.entries(row)) {
      const field = FIELDS.get(ALIAS.get(key) || key);
      if (!field) continue;
      if (isRecord(val)) examine(val);
      requireThat(!Object.hasOwn(metrics,field),'cells');
      const value = metricValue(val,field);
      // Visits without wallet activity can have an explicit N/A currency.
      if (row.currency === 'N/A' && !COUNT.has(field) && value != null) {
        requireThat(/^-?0+(?:\.0+)?$/.test(value),'currency');
      }
      metrics[field] = value;
    }
    for (const key of ['visits','registrations','deposits','wager']) requireThat(metrics[key] != null,key);
    return Object.fromEntries(Array.from(FIELDS.values(), key => [key, metrics[key] ?? null]));
  }
  let selected;
  if (groups) {
    // The server may ignore a filter. Never publish the grand total of
    // several campaigns, or sum distinct-player counts across subgroups.
    for (const cells of groups) {
      const row = namedRow(cells, examine);
      requireThat(typeof row.campaign_id === 'string' && /^[1-9]\d*$/.test(row.campaign_id),'unscoped');
      if (row.campaign_id !== campaignId) continue;
      requireThat(!selected && !['date','brand_id','promo_id','player_id'].some(k=>Object.hasOwn(row,k)),'grouping');
      selected = decode(row);
    }
    requireThat(selected,'campaign');
    if (groups.length > 1) return selected;
  }
  const totals = decode(Array.isArray(raw) ? namedRow(raw, examine) : raw);
  requireThat(scoped,'unscoped');
  if (selected) {
    const {decimal} = require('./ledger.cjs');
    for (const [key,value] of Object.entries(selected)) {
      const total = totals[key];
      if (value === total) continue;
      requireThat(!COUNT.has(key) && value != null && total != null &&
        decimal(value) === decimal(total),'mismatch');
    }
  }
  return totals;
}

function instant(value) {
  if (typeof value === 'string') value = value.replace(/\+00:00$/, 'Z').replace(/(\.\d{3})0+Z$/, '$1Z');
  requireThat(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === (value.includes('.') ? value : value.slice(0,-1) + '.000Z'),
    'dates');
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
      || !/\b(?:unsupported|invalid|unknown|unrecognized|denied|forbidden|not (?:available|allowed|supported|valid|recognized|permitted|authorized|included in the list)|does not exist|not a valid choice)\b/.test(reason)) return false;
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
    'campaign');
  const bounds = {from:instant(from), to:instant(to)};
  requireThat(bounds.from < bounds.to, 'dates');
  requireThat(typeof token === 'string' && token.length <= 8192
    && /^(?:(?:Bearer|Token) )?[!-~]+$/i.test(token), 'token');
  const params = new URLSearchParams({
    async:'false', from, to, exchange_rates_date:'2019-01-01', conversion_currency:'USD'
  });
  params.append('campaign_ids[]', String(campaignId));
  params.append('group_by[]', 'campaign');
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
        const rejected = await rejectedColumns(response).catch(error=>{
          if (error instanceof ReportError) throw error;
          return null;
        });
        if (rejected && rejected.every(key => !omitted.has(key))) {
          rejected.forEach(key => omitted.add(key));
          columnRetries++;
          return null;
        }
      }
      const body = await limitedBody(response);
      let data;
      try { data = parseJson(body,true); }
      catch (error) {
        if (error instanceof ReportError) throw error;
        throw new ReportError('json');
      }
      const metrics = parseTotals(data, String(campaignId), bounds);
      if (metrics === NO_TOTALS) return NO_TOTALS;
      for (const key of omitted) metrics[FIELDS.get(key)] = null;
      return metrics;
    });
    if (result !== null) return result;
  }
  throw new ReportError('upstream');
}

module.exports = {readDirect, issueCode, issueText, NO_TOTALS, ReportError};

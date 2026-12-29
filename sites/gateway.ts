import { parseHTML } from 'linkedom';
import { pullLondon, pullShanghai } from '../src/exchanges.ts';
import { ANALYSIS_HISTORY_DAYS } from '../src/analysis/data-access.ts';
// On-demand data layer for the deployed terminal.
//
// The Node gateway (`server.ts`) keeps adapters running in the background forever. A Worker
// cannot do that, so each request pulls the keyless feeds whose cached copy is stale and
// publishes them into the same Hub/Store implementation the desktop gateway uses. The result
// is served over REST (`/api/*`) and polled by the dashboard.

import cfgJson from './config.json';
import { Hub, VERSION, utcnow } from '../src/hub.ts';
import type { GatewayConfig } from '../src/hub.ts';
import {
  ExchangeRateApiAdapter,
  FinancialNewsAdapter,
  MetalChartsAdapter,
  RssAdapter,
  WestmetallAdapter,
} from '../src/adapters.ts';
import { applyEnv } from './shims.ts';
import { researchSearch, webIntelStatus } from '../src/web-intel.ts';
import { WEB_NEWS_TOPICS } from '../src/research-catalog.ts';

const UA = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/xml, application/xml, text/html, */*',
};

export const cfg = cfgJson as unknown as GatewayConfig;

interface SourceState {
  last: number;
  state: 'ok' | 'err' | 'off';
  msg: string;
  count: number;
  histDone?: boolean;
  /** round-robin cursor for sources that rotate their symbols/feeds per invocation */
  cursor?: number;
  /** symbols whose daily history has already been backfilled */
  histCount?: number;
  inFlight?: Promise<void> | null;
}

// Cloudflare Workers allow a limited number of outbound subrequests per invocation,
// so multi-symbol sources rotate a small batch per refresh instead of pulling everything.
const YAHOO_BATCH = 8;
const RSS_BATCH = 2;

export interface SourceStatus {
  state: string;
  msg: string;
  count: number;
  last: string | null;
}

const state: Record<string, SourceState> = {};
const sourceState = (name: string): SourceState =>
  (state[name] ||= { last: 0, state: 'idle' as 'ok', msg: '', count: 0 });

let hubRef: Hub | null = null;
let exchRef: ExchangeRateApiAdapter | null = null;
let newsRef: FinancialNewsAdapter | null = null;
let mcRef: MetalChartsAdapter | null = null;

export function getHub(): Hub {
  if (!hubRef) {
    hubRef = new Hub(cfg);
  }
  return hubRef;
}

export function getExchangeRate(): ExchangeRateApiAdapter {
  if (!exchRef) exchRef = new ExchangeRateApiAdapter(getHub(), (cfg.adapters?.exchangerate || { enabled: true }) as never);
  return exchRef;
}

export function getFinancialNews(): FinancialNewsAdapter {
  if (!newsRef) newsRef = new FinancialNewsAdapter(getHub(), (cfg.adapters?.financialnews || { enabled: true }) as never);
  return newsRef;
}

export function getMetalCharts(): MetalChartsAdapter {
  if (!mcRef) mcRef = new MetalChartsAdapter(getHub(), (cfg.adapters?.metalcharts || {}) as never);
  return mcRef;
}

function mark(name: string, status: 'ok' | 'err' | 'off', msg: string, count = 0): void {
  const s = sourceState(name);
  s.last = Date.now();
  s.state = status;
  s.msg = msg;
  s.count = count;
}

async function guarded(name: string, ttlMs: number, fn: () => Promise<void>): Promise<void> {
  const s = sourceState(name);
  if (s.inFlight) return s.inFlight;
  if (Date.now() - s.last < ttlMs) return;
  s.inFlight = fn()
    .catch((e: unknown) => {
      s.last = Date.now();
      s.state = 'err';
      s.msg = e instanceof Error ? e.message : String(e);
    })
    .finally(() => {
      s.inFlight = null;
    });
  return s.inFlight;
}

// --------------------------------------------------------------------------- Westmetall (LME cash / 3M / stock)
let londonDaily: WestmetallAdapter | undefined;
async function pullWestmetall(): Promise<void> {
  const adapter = londonDaily ??= new WestmetallAdapter(getHub(), cfg.adapters?.westmetall);
  await adapter.refresh();
  mark('westmetall', 'ok', adapter.msg, adapter.count);
}

// --------------------------------------------------------------------------- ECB reference rates + history
const FRANKFURTER = 'https://api.frankfurter.dev/v1';

async function pullFrankfurter(): Promise<void> {
  const hub = getHub();
  const s = sourceState('ecb');
  const r = await fetch(`${FRANKFURTER}/latest?from=USD&to=CNY,EUR`, {
    headers: UA,
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = (await r.json()) as { date: string; rates: { CNY?: number; EUR?: number } };
  if (j.rates?.CNY) {
    await hub.publish({ id: 'USDCNY', v: j.rates.CNY, ts: j.date, cad: 'd', src: 'ECB', note: 'ECB reference rate' });
  }
  if (j.rates?.EUR) {
    await hub.publish({ id: 'EURUSD', v: 1 / j.rates.EUR, ts: j.date, cad: 'd', src: 'ECB', note: 'ECB reference rate' });
  }
  if (!s.histDone) {
    const start = new Date(Date.now() - 400 * 86400_000).toISOString().slice(0, 10);
    const hr = await fetch(`${FRANKFURTER}/${start}..?from=USD&to=CNY,EUR`, {
      headers: UA,
      signal: AbortSignal.timeout(20000),
    });
    if (hr.ok) {
      const h = (await hr.json()) as { rates?: Record<string, { CNY?: number; EUR?: number }> };
      const entries = Object.entries(h.rates || {}).sort((a, b) => a[0].localeCompare(b[0]));
      await hub.publishHistory(
        'USDCNY',
        'ECB',
        entries.filter(([, o]) => typeof o.CNY === 'number').map(([d, o]) => [d, o.CNY as number]),
      );
      await hub.publishHistory(
        'EURUSD',
        'ECB',
        entries.filter(([, o]) => typeof o.EUR === 'number').map(([d, o]) => [d, 1 / (o.EUR as number)]),
      );
      s.histDone = true;
    }
  }
  mark('ecb', 'ok', `ECB reference ${j.date}`, 2);
}

// --------------------------------------------------------------------------- Yahoo Finance (delayed quotes + 1y history)
interface YahooChartResult {
  timestamp?: number[];
  meta?: {
    regularMarketPrice?: number;
    regularMarketTime?: number;
    chartPreviousClose?: number;
    regularMarketDayHigh?: number;
    regularMarketDayLow?: number;
  };
  indicators?: {
    quote?: Array<{
      open?: Array<number | null>;
      high?: Array<number | null>;
      low?: Array<number | null>;
      close?: Array<number | null>;
    }>;
  };
}

async function pullYahoo(): Promise<void> {
  const hub = getHub();
  const acfg = (cfg.adapters?.yahoo || {}) as Record<string, unknown>;
  const symbols = (acfg.symbols || {}) as Record<string, string>;
  const scales = (acfg.scale || {}) as Record<string, number>;
  const entries = Object.entries(symbols);
  if (entries.length === 0) {
    mark('yahoo', 'off', 'no symbols configured');
    return;
  }
  const s = sourceState('yahoo');
  const first = !s.histDone;
  const start = (s.cursor ?? 0) % entries.length;
  const batch = [...entries.slice(start, start + YAHOO_BATCH), ...entries.slice(0, Math.max(0, start + YAHOO_BATCH - entries.length))];
  s.cursor = (start + batch.length) % entries.length;
  let n = 0;
  for (const [iid, sym] of batch) {
    try {
      const scale = Number(scales[iid] ?? 1);
      const r = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${first ? '1y' : '5d'}&interval=${first ? '1d' : '5m'}`,
        { headers: UA, signal: AbortSignal.timeout(12000) },
      );
      if (!r.ok) continue;
      const j = (await r.json()) as { chart?: { result?: YahooChartResult[] } };
      const res = j.chart?.result?.[0];
      const meta = res?.meta;
      if (first && Array.isArray(res?.timestamp)) {
        const closes = res.indicators?.quote?.[0]?.close || [];
        const pts: Array<[string, number]> = [];
        for (let i = 0; i < res.timestamp.length; i++) {
          const c = closes[i];
          if (typeof c === 'number' && Number.isFinite(c)) {
            pts.push([new Date(res.timestamp[i] * 1000).toISOString().slice(0, 10), Number((c * scale).toFixed(4))]);
          }
        }
        if (pts.length > 0) await hub.publishHistory(iid, 'YAHOO', pts);
        s.histCount = (s.histCount ?? 0) + 1;
      }
      if (meta && typeof meta.regularMarketPrice === 'number') {
        const opens = (res?.indicators?.quote?.[0]?.open || []).filter((x): x is number => typeof x === 'number');
        const lastOpen = opens.length > 0 ? opens[opens.length - 1] : undefined;
        await hub.publish({
          id: iid,
          v: Number((meta.regularMarketPrice * scale).toFixed(4)),
          ts: meta.regularMarketTime ?? utcnow(),
          open: lastOpen !== undefined ? Number((lastOpen * scale).toFixed(4)) : undefined,
          high: typeof meta.regularMarketDayHigh === 'number' ? Number((meta.regularMarketDayHigh * scale).toFixed(4)) : undefined,
          low: typeof meta.regularMarketDayLow === 'number' ? Number((meta.regularMarketDayLow * scale).toFixed(4)) : undefined,
          prev: typeof meta.chartPreviousClose === 'number' ? Number((meta.chartPreviousClose * scale).toFixed(4)) : undefined,
          delayed: true,
          cad: hub.instruments[iid]?.freq === 'd' ? 'd' : 'rt',
          src: 'YAHOO',
          note: `Yahoo Finance (${sym})`,
        });
        n++;
      }
    } catch {
      // skip symbol
    }
  }
  if ((s.histCount ?? 0) >= entries.length) s.histDone = true;
  mark('yahoo', n > 0 ? 'ok' : 'err', `${n}/${batch.length} symbols (delayed, batch ${start + 1}-${start + batch.length}/${entries.length})`, n);
}

// --------------------------------------------------------------------------- SHFE (Sina futures + Eastmoney warrants)
// Eastmoney warehouse-receipt (on-warrant) series for a SHFE contract code.
async function shfeWarrant(code: string, iid: string, first: boolean, label: string): Promise<number> {
  const hub = getHub();
  const pageSize = first ? 120 : 5;
  const url =
    'https://datacenter-web.eastmoney.com/api/data/v1/get' +
    `?reportName=RPT_FUTU_STOCKDATA&columns=SECURITY_CODE,TRADE_DATE,ON_WARRANT_NUM&filter=(SECURITY_CODE%20in%20(%22${code}%22))&pageNumber=1&pageSize=${pageSize}&sortColumns=TRADE_DATE&sortTypes=-1`;
  const wr = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!wr.ok) return 0;
  const wj = (await wr.json()) as {
    result?: { data?: Array<{ SECURITY_CODE?: string; TRADE_DATE?: string; ON_WARRANT_NUM?: number }> };
  };
  const rows = (wj.result?.data || []).filter(
    (x) => x.SECURITY_CODE === code && typeof x.ON_WARRANT_NUM === 'number' && x.TRADE_DATE,
  );
  if (rows.length === 0) return 0;
  const ordered = [...rows].sort((a, b) => String(a.TRADE_DATE).localeCompare(String(b.TRADE_DATE)));
  if (first) {
    await hub.publishHistory(
      iid,
      'SHFE',
      ordered.map((x) => [String(x.TRADE_DATE).slice(0, 10), x.ON_WARRANT_NUM as number]),
    );
  }
  const latest = ordered[ordered.length - 1];
  const res = await hub.publish({
    id: iid,
    v: latest.ON_WARRANT_NUM as number,
    ts: String(latest.TRADE_DATE).slice(0, 10),
    cad: 'd',
    src: 'SHFE',
    note: label,
  });
  return res.ok ? 1 : 0;
}

async function pullShfe(): Promise<void> {
  const result = await pullShanghai(getHub(), true);
  await Promise.all([
    shfeWarrant('AO', 'AO_WARRANT', true, 'SHFE Alumina On-Warrant Inventory (Eastmoney)').catch(() => 0),
    shfeWarrant('AL', 'SHFE_STOCK', true, 'SHFE Aluminium On-Warrant Inventory (Eastmoney)').catch(() => 0),
  ]);
  mark('shfe', result.count === 2 ? 'ok' : 'err', result.msg, result.count);
}

async function pullSinaLme(): Promise<void> {
  mark('sina_lme', 'ok', await pullLondon(getHub()), 1);
}

// --------------------------------------------------------------------------- US Treasury daily yield curve (10Y) + history
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (ch === ',' && !q) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

async function pullTreasury(): Promise<void> {
  const hub = getHub();
  const s = sourceState('treasury');
  const yr = new Date().getUTCFullYear();
  const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${yr}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${yr}&page&_format=csv`;
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const lines = (await r.text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error('empty Treasury CSV');
  const head = splitCsvLine(lines[0]).map((h) => h.trim().replace(/^"|"$/g, ''));
  const dIdx = head.indexOf('Date');
  const y10Idx = head.indexOf('10 Yr');
  if (dIdx < 0 || y10Idx < 0) throw new Error('unexpected Treasury CSV columns');
  const pts: Array<[string, number]> = [];
  for (const line of lines.slice(1)) {
    const row = splitCsvLine(line);
    const dm = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((row[dIdx] || '').trim());
    const v = Number((row[y10Idx] || '').trim());
    if (dm && Number.isFinite(v)) pts.push([`${dm[3]}-${dm[1]}-${dm[2]}`, v]);
  }
  if (pts.length === 0) throw new Error('no 10Y points parsed');
  pts.sort((a, b) => a[0].localeCompare(b[0]));
  // Re-publish the full curve every pull: the Worker sleeps between invocations, so single-point
  // updates would leave gaps in the daily series.
  await hub.publishHistory('UST10', 'TREASURY', pts);
  s.histDone = true;
  const [d, v] = pts[pts.length - 1];
  await hub.publish({
    id: 'UST10',
    v,
    ts: d,
    cad: 'd',
    src: 'TREASURY',
    note: 'US Treasury daily yield curve (10 Yr)',
  });
  mark('treasury', 'ok', `${pts.length} rows · 10Y ${v}% (${d})`, pts.length);
}

// ------------------------------------------------- US effective federal funds rate (NY Fed, keyless)
// NY Fed Markets API is the primary source; FRED's keyless CSV is the fallback.
async function pullFedRate(): Promise<void> {
  const hub = getHub();
  const s = sourceState('fedrate');
  const start = new Date(Date.now() - 400 * 86400_000).toISOString().slice(0, 10);
  const end = new Date().toISOString().slice(0, 10);
  try {
    const nr = await fetch(
      `https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=${start}&endDate=${end}`,
      { headers: UA, signal: AbortSignal.timeout(15000) },
    );
    if (!nr.ok) throw new Error(`NYSE HTTP ${nr.status}`);
    const nj = (await nr.json()) as {
      refRates?: Array<{ effectiveDate?: string; percentRate?: number; targetRateFrom?: number; targetRateTo?: number }>;
    };
    const pts: Array<[string, number]> = [];
    let target = '';
    for (const r of nj.refRates || []) {
      if (!r.effectiveDate || typeof r.percentRate !== 'number') continue;
      pts.push([r.effectiveDate.slice(0, 10), r.percentRate]);
      if (r.effectiveDate.slice(0, 10) >= end.slice(0, 8) && !target && typeof r.targetRateFrom === 'number') {
        target = `${r.targetRateFrom}–${r.targetRateTo}`;
      }
    }
    if (pts.length === 0) throw new Error('no EFFR rows');
    pts.sort((a, b) => a[0].localeCompare(b[0]));
    await hub.publishHistory('US_FFR', 'NYFED', pts);
    s.histDone = true;
    const [d, v] = pts[pts.length - 1];
    await hub.publish({
      id: 'US_FFR',
      v,
      ts: d,
      cad: 'd',
      src: 'NYFED',
      note: `NY Fed EFFR${target ? ` (target ${target}%)` : ''}`,
    });
    mark('fedrate', 'ok', `EFFR ${v}% (${d})${target ? ` · target ${target}%` : ''}`, pts.length);
    return;
  } catch (e) {
    mark('fedrate', 'err', `NY Fed failed: ${e instanceof Error ? e.message : String(e)} — trying FRED`);
  }
  await pullFred();
}

async function pullFred(): Promise<void> {
  const hub = getHub();
  const s = sourceState('fedrate');
  const start = new Date(Date.now() - 400 * 86400_000).toISOString().slice(0, 10);
  const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=DFF&cosd=${start}`, {
    headers: UA,
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const lines = (await r.text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error('empty FRED CSV');
  const pts: Array<[string, number]> = [];
  for (const line of lines.slice(1)) {
    const [d, v] = line.split(',');
    const n = Number((v || '').trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test((d || '').trim()) && Number.isFinite(n)) pts.push([(d || '').trim(), n]);
  }
  if (pts.length === 0) throw new Error('no DFF rows parsed');
  pts.sort((a, b) => a[0].localeCompare(b[0]));
  await hub.publishHistory('US_FFR', 'FRED', pts);
  s.histDone = true;
  const [d, v] = pts[pts.length - 1];
  await hub.publish({ id: 'US_FFR', v, ts: d, cad: 'd', src: 'FRED', note: 'FRED DFF (effective federal funds rate)' });
  mark('fedrate', 'ok', `FRED DFF ${v}% (${d})`, pts.length);
}

// --------------------------------------------------------------------------- Baltic Dry Index (CNBC quote cache, keyless)
async function pullBdi(): Promise<void> {
  const hub = getHub();
  const url =
    'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=.BADI&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1';
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = (await r.json()) as {
    FormattedQuoteResult?: {
      FormattedQuote?: Array<{
        last?: string;
        last_time?: string;
        open?: string;
        high?: string;
        low?: string;
        previous_day_closing?: string;
      }>;
    };
  };
  const q = j.FormattedQuoteResult?.FormattedQuote?.[0];
  const n = (s?: string) => {
    if (!s) return undefined;
    const v = Number(s.replace(/,/g, ''));
    return Number.isFinite(v) ? v : undefined;
  };
  const last = n(q?.last);
  if (last === undefined) throw new Error('missing .BADI last');
  const ts = q?.last_time && /^\d{4}-\d{2}-\d{2}/.test(q.last_time) ? q.last_time.slice(0, 10) : utcnow();
  await hub.publish({
    id: 'BDI',
    v: last,
    ts,
    open: n(q?.open),
    high: n(q?.high),
    low: n(q?.low),
    prev: n(q?.previous_day_closing),
    cad: 'd',
    src: 'CNBC',
    note: 'Baltic Dry Index (CNBC .BADI)',
  });
  mark('cnbc', 'ok', `BDI ${last} · ${ts}`, 1);
}

// --------------------------------------------------------------------------- China spot indices (AluSeek + Worthwill, keyless)
// AluSeek publishes the SMM China alumina index (SMM_AO) and Shanghai A00 aluminium (SMM_AL)
// in CNY/t with the daily change. Worthwill publishes the last two weeks of SMM A00 daily
// history, used to backfill the 7-day change and trend for SMM_AL.
function trCells(tr: { querySelectorAll: (sel: string) => ArrayLike<{ textContent?: string | null }> }): string[] {
  return Array.from(tr.querySelectorAll('td')).map((td) => String(td.textContent || '').replace(/\s+/g, ' ').trim());
}

const HTML_UA = {
  'User-Agent': UA['User-Agent'],
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

async function pullChinaSpot(): Promise<void> {
  const hub = getHub();
  const r = await fetch('https://www.aluseek.com/prices', { headers: HTML_UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`aluseek HTTP ${r.status}`);
  const { document } = parseHTML(await r.text());
  const num = (v: string): number => {
    const m = String(v).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : NaN;
  };
  const map: Record<string, string> = { 'Shanghai A00 Aluminium': 'SMM_AL', Alumina: 'SMM_AO' };
  let n = 0;
  let smmAo: number | null = null;
  for (const tr of Array.from(document.querySelectorAll('tr'))) {
    const cells = trCells(tr);
    if (cells.length < 6) continue;
    const id = map[cells[0]];
    if (!id) continue;
    const avg = num(cells[2]);
    const chg = num(cells[3]);
    const date = cells[5];
    if (!Number.isFinite(avg) || avg <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const prev = Number.isFinite(chg) ? Number((avg - chg).toFixed(3)) : undefined;
    const res = await hub.publish({
      id,
      v: avg,
      ts: date,
      cad: 'd',
      src: 'ALUSEEK',
      prev,
      note: `AluSeek China spot · ${cells[0]} · change ${cells[3]}`,
    });
    if (res.ok) {
      n += 1;
      if (id === 'SMM_AO') smmAo = avg;
    }
  }
  if (n === 0) throw new Error('no SMM rows parsed from aluseek');

  // Backfill SMM_AL daily history (CNY/mt) from Worthwill; this also gives 7-day changes.
  let histNote = 'worthwill: skipped';
  try {
    const wr = await fetch('https://www.worthwillaluminium.com/aluminum-price/smm/', {
      headers: HTML_UA,
      signal: AbortSignal.timeout(20000),
    });
    if (wr.ok) {
      const wdoc = parseHTML(await wr.text()).document;
      const pts: Array<[string, number]> = [];
      for (const tr of Array.from(wdoc.querySelectorAll('tr'))) {
        const cells = trCells(tr);
        if (cells.length < 5) continue;
        const d = cells[0];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
        const raw = cells[4].replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
        const avg = raw ? Number(raw[0]) : NaN;
        if (Number.isFinite(avg) && avg > 0) pts.push([d, avg]);
      }
      if (pts.length > 0) {
        pts.sort((a, b) => a[0].localeCompare(b[0]));
        await hub.publishHistory('SMM_AL', 'WORTHWILL', pts);
        histNote = `worthwill: ${pts.length} days`;
      } else {
        histNote = 'worthwill: no rows parsed';
      }
    } else {
      histNote = `worthwill HTTP ${wr.status}`;
    }
  } catch (e) {
    histNote = `worthwill error: ${e instanceof Error ? e.message : String(e)}`;
  }

  // Backfill SMM_AO daily history from the official SMM public page. SMM adds a random offset to
  // the levels on each response, so only its day-over-day moves are used: the series is built
  // backwards from the live AluSeek SMM index quote, which keeps the displayed value and the
  // changes consistent.
  let smmNote = 'smm: skipped';
  try {
    const sr = await fetch('https://hq.smm.cn/h5/SMM-alumina-price', {
      headers: HTML_UA,
      signal: AbortSignal.timeout(20000),
    });
    if (sr.ok) {
      const html = await sr.text();
      const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      if (m) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const j: any = JSON.parse(m[1]);
        const pd: Array<{ renew_date?: string; average?: number }> =
          j?.props?.pageProps?.datas?.ALOP58?.data?.[0]?.data?.[0]?.price_detail || [];
        const raw: Array<[string, number]> = [];
        for (const p of pd) {
          const d = String(p.renew_date || '').slice(0, 10);
          const v = Number(p.average);
          if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v > 0) raw.push([d, v]);
        }
        if (raw.length >= 2 && smmAo !== null) {
          raw.sort((a, b) => a[0].localeCompare(b[0]));
          let sane = true;
          for (let i = 1; i < raw.length; i++) {
            if (Math.abs(raw[i][1] - raw[i - 1][1]) / smmAo > 0.05) sane = false;
          }
          if (sane) {
            const pts: Array<[string, number]> = [];
            let cur = smmAo;
            for (let i = raw.length - 1; i >= 0; i--) {
              if (i < raw.length - 1) cur -= raw[i + 1][1] - raw[i][1];
              pts.push([raw[i][0], Number(cur.toFixed(2))]);
            }
            pts.reverse();
            await hub.publishHistory('SMM_AO', 'SMM', pts);
            smmNote = `smm: ${raw.length} days`;
          } else {
            smmNote = 'smm: daily move out of range';
          }
        } else {
          smmNote = 'smm: no rows parsed';
        }
      } else {
        smmNote = 'smm: no data block';
      }
    } else {
      smmNote = `smm HTTP ${sr.status}`;
    }
  } catch (e) {
    smmNote = `smm error: ${e instanceof Error ? e.message : String(e)}`;
  }
  mark('china_spot', 'ok', `${n} SMM indices from AluSeek · ${histNote} · ${smmNote}`, n);
}

// --------------------------------------------------------------------------- TGJU Iranian FX (IRR_FREE / IRR_CEX)
const TGJU_MAP: Record<string, string> = { price_dollar_rl: 'IRR_FREE', ice_transfer_usd_sell: 'IRR_CEX' };
const TGJU_SCALE = 0.1;

async function pullTgju(): Promise<void> {
  const hub = getHub();
  const s = sourceState('tgju');
  if (!s.histDone) {
    for (const [slug, iid] of Object.entries(TGJU_MAP)) {
      try {
        const hr = await fetch(
          `https://api.tgju.org/v1/market/indicator/summary-table-data/${encodeURIComponent(slug)}?lang=fa&length=120`,
          { headers: UA, signal: AbortSignal.timeout(12000) },
        );
        if (!hr.ok) continue;
        const hj = (await hr.json()) as { data?: string[][] };
        const pts: Array<[string, number]> = [];
        for (const row of hj.data || []) {
          const rawClose = row[3] ?? row[0];
          const v = Number(String(rawClose || '').replace(/,/g, '')) * TGJU_SCALE;
          const d = String(row[6] || '').replace(/\//g, '-').slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v > 0) pts.push([d, Math.round(v)]);
        }
        if (pts.length > 0) await hub.publishHistory(iid, 'TGJU', pts.sort((a, b) => a[0].localeCompare(b[0])));
      } catch {
        // ignore one series
      }
    }
    s.histDone = true;
  }

  const r = await fetch('https://call1.tgju.org/ajax.json', { headers: UA, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = (await r.json()) as { current?: Record<string, { p?: string | number; ts?: string }> };
  const cur = j.current || {};
  let n = 0;
  for (const [slug, iid] of Object.entries(TGJU_MAP)) {
    const entry = cur[slug];
    if (!entry || entry.p === undefined) continue;
    const v = Number(String(entry.p).replace(/,/g, '')) * TGJU_SCALE;
    if (!Number.isFinite(v) || v <= 0) continue;
    let tsVal: string | number = utcnow();
    if (entry.ts && /^\d{4}-\d{2}-\d{2}/.test(entry.ts)) {
      const dPart = entry.ts.slice(0, 10);
      const tPart = entry.ts.slice(11, 19);
      if (/^\d{2}:\d{2}:\d{2}$/.test(tPart) && tPart !== '00:00:00') {
        const ms = Date.parse(`${dPart}T${tPart}+03:30`);
        tsVal = Number.isFinite(ms) ? Math.min(ms / 1000, utcnow()) : dPart;
      } else {
        tsVal = dPart;
      }
    }
    await hub.publish({ id: iid, v: Math.round(v), ts: tsVal, cad: 'd', src: 'TGJU', note: `TGJU ${slug}` });
    n++;
  }
  mark('tgju', 'ok', `${n} rates (IRT)`, n);
}

// --------------------------------------------------------------------------- News RSS
async function pullRss(): Promise<void> {
  const hub = getHub();
  const acfg = (cfg.adapters?.rss || {}) as { feeds?: Array<{ name?: string; url: string }>; include_keywords?: string[] };
  const feeds = acfg.feeds || [];
  const include = (acfg.include_keywords || []).map((k) => k.toLowerCase());
  const s = sourceState('rss');
  const start = feeds.length ? (s.cursor ?? 0) % feeds.length : 0;
  let total = 0;
  let okFeeds = 0;
  let tried = 0;
  // Walk the feed list from the cursor until two feeds report items; some publishers
  // block datacenter egress, so a single dead feed must not stall the rotation.
  while (feeds.length && tried < Math.min(feeds.length, RSS_BATCH + 3) && okFeeds < RSS_BATCH) {
    const f = feeds[(start + tried) % feeds.length];
    tried++;
    try {
      const r = await fetch(f.url, { headers: UA, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let items = RssAdapter.parse(await r.text(), f.name || 'rss');
      if (include.length > 0) {
        items = items.filter((n) => include.some((k) => `${n.title || ''} ${n.summary || ''}`.toLowerCase().includes(k)));
      }
      if (items.length > 0) {
        await hub.publishNews(items);
        total += items.length;
        okFeeds++;
      }
    } catch {
      // ignore feed failure and continue with the next one
    }
  }
  if (feeds.length) s.cursor = (start + tried) % feeds.length;
  mark('rss', total > 0 ? 'ok' : 'err', `${okFeeds}/${tried} feeds tried · ${total} items`, total);
}

// --------------------------------------------------------------------------- News (Yahoo Finance, optional NewsAPI)
async function pullNews(): Promise<void> {
  const fn = getFinancialNews();
  const meta = await fn.pullNow(true);
  mark('financialnews', meta.fetchedCount > 0 ? 'ok' : 'err', `${meta.fetchedCount} items · ${meta.providers.join(' + ')}`, meta.fetchedCount);
}

// --------------------------------------------------------------------------- Tavily + Firecrawl web news discovery
async function pullWebIntel(): Promise<void> {
  const env = {
    TAVILY_API_KEY: process.env.TAVILY_API_KEY,
    FIRECRAWL_API_KEY: process.env.FIRECRAWL_API_KEY,
    EXA_API_KEY: process.env.EXA_API_KEY,
    TWELVEDATA_API_KEY: process.env.TWELVEDATA_API_KEY,
  };
  const status = webIntelStatus(env);
  if (!status.ready) {
    mark('webintel', 'off', 'TAVILY_API_KEY / FIRECRAWL_API_KEY missing');
    return;
  }
  const s = sourceState('webintel');
  const idx = (s.cursor ?? 0) % WEB_NEWS_TOPICS.length;
  const query = WEB_NEWS_TOPICS[idx];
  s.cursor = (idx + 1) % WEB_NEWS_TOPICS.length;
  const out = await researchSearch(env, query, { limit: 6, topic: 'news' });
  const items = out.results
    .filter((r) => r.title && r.url)
    .map((r) => ({
      title: r.title,
      url: r.url,
      src: `${r.provider === 'tavily' ? 'Tavily' : r.provider === 'exa' ? 'Exa' : 'Firecrawl'} · ${r.domain}`.slice(0, 60),
      ts: r.publishedAt || new Date().toISOString(),
      summary: (r.snippet || r.title).slice(0, 400),
    }));
  if (items.length > 0) await hubRefNews().publishNews(items);
  const okProviders = [
    out.providers.tavily.ok ? 'Tavily' : '',
    out.providers.firecrawl.ok ? 'Firecrawl' : '',
    out.providers.exa.ok ? 'Exa' : '',
  ].filter(Boolean);
  mark(
    'webintel',
    okProviders.length > 0 ? 'ok' : 'err',
    `${items.length} items · ${okProviders.join(' + ') || 'providers failed'} · ${query}`,
    items.length,
  );
}

function hubRefNews() {
  return getHub();
}

// --------------------------------------------------------------------------- ExchangeRate-API (global secondary FX)
async function pullExchangeRate(): Promise<void> {
  const er = getExchangeRate();
  const res = await er.getRates(true);
  mark('exchangerate', res.state === 'ok' ? 'ok' : res.state === 'err' ? 'err' : 'off', res.msg || '', 0);
}

// --------------------------------------------------------------------------- MetalCharts (needs ALX_METALCHARTS_KEY)
async function pullMetalCharts(): Promise<void> {
  const mc = getMetalCharts();
  await mc.fetchPrices();
  const st = mc.status();
  mark('metalcharts', st.state === 'ok' ? 'ok' : st.state === 'err' ? 'err' : 'off', st.msg, st.count);
}

interface SourceDef {
  name: string;
  ttl: number;
  pull: () => Promise<void>;
}

// Order matters: on a cold start the budget is spent top-down, so headline metals come first.
const SOURCES: SourceDef[] = [
  { name: 'westmetall', ttl: 15 * 60_000, pull: pullWestmetall },
  { name: 'sina_lme', ttl: 30_000, pull: pullSinaLme },
  { name: 'shfe', ttl: 60_000, pull: pullShfe },
  { name: 'ecb', ttl: 30 * 60_000, pull: pullFrankfurter },
  { name: 'china_spot', ttl: 20 * 60_000, pull: pullChinaSpot },
  { name: 'treasury', ttl: 30 * 60_000, pull: pullTreasury },
  { name: 'fedrate', ttl: 30 * 60_000, pull: pullFedRate },
  { name: 'cnbc', ttl: 15 * 60_000, pull: pullBdi },
  { name: 'tgju', ttl: 2 * 60_000, pull: pullTgju },
  { name: 'yahoo', ttl: 60_000, pull: pullYahoo },
  { name: 'rss', ttl: 5 * 60_000, pull: pullRss },
  { name: 'financialnews', ttl: 5 * 60_000, pull: pullNews },
  { name: 'webintel', ttl: 15 * 60_000, pull: pullWebIntel },
  { name: 'exchangerate', ttl: 5 * 60_000, pull: pullExchangeRate },
  { name: 'metalcharts', ttl: 2 * 60_000, pull: pullMetalCharts },
];

// --------------------------------------------------------------------------- cross-invocation persistence
// Workers do not keep isolate memory between requests reliably, and each invocation may only make a
// small number of outbound requests. State therefore lives in the edge cache, and every invocation
// spends a bounded subrequest budget on the sources that are most out of date.
interface CachedSource {
  last: number;
  cursor?: number;
  histDone?: boolean;
  histCount?: number;
  state?: string;
  msg?: string;
  count?: number;
}

interface CacheDoc {
  savedAt: number;
  sources: Record<string, CachedSource>;
  quotes: Array<Record<string, unknown>>;
  history: Record<string, { src: string; points: Array<[string, number]> }>;
  news: Array<{ t: string; title: string; src: string; url: string; summary: string }>;
}

const CACHE_URL = 'https://alx.internal/state-v1';
const BUDGET = 20;

// Some deployments deny the default Cache API; D1 is the durable store when bound.
interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface D1Like {
  prepare(sql: string): D1Stmt;
}
let dbReady = false;

function d1(env: unknown): D1Like | null {
  return ((env as { DB?: D1Like } | null | undefined)?.DB as D1Like | undefined) ?? null;
}
const COST: Record<string, number> = {
  westmetall: 2,
  sina_lme: 1,
  shfe: 6,
  treasury: 1,
  fedrate: 1,
  cnbc: 1,
  ecb: 3,
  china_spot: 3,
  yahoo: YAHOO_BATCH + 1,
  tgju: 4,
  rss: RSS_BATCH + 3,
  financialnews: 4,
  webintel: 2,
  exchangerate: 1,
  metalcharts: 1,
};

let fetchBudget = BUDGET;
const origFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;
let fetchPatched = false;

function patchFetchCounter(): void {
  if (fetchPatched || !origFetch) return;
  fetchPatched = true;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (fetchBudget <= 0) return Promise.reject(new Error('subrequest budget exhausted for this invocation'));
    fetchBudget -= 1;
    return origFetch(input, init);
  }) as typeof fetch;
}

function edgeCache(): { match: (u: string) => Promise<Response | undefined>; put: (u: string, r: Response) => Promise<void> } | null {
  const c = (globalThis as unknown as { caches?: { default?: unknown } }).caches?.default as
    | { match: (u: string) => Promise<Response | undefined>; put: (u: string, r: Response) => Promise<void> }
    | undefined;
  return c ?? null;
}

export const cacheDiag = { supported: false, d1: 'none', reads: 0, hits: 0, writes: 0, lastWriteOk: false, err: '' };

async function readCache(): Promise<CacheDoc | null> {
  try {
    const c = edgeCache();
    cacheDiag.supported = Boolean(c);
    if (!c) return null;
    cacheDiag.reads += 1;
    const r = await c.match(CACHE_URL);
    if (!r) return null;
    const doc = (await r.json()) as CacheDoc;
    cacheDiag.hits += 1;
    return doc;
  } catch (e) {
    cacheDiag.err = e instanceof Error ? e.message : String(e);
    return null;
  }
}

async function readState(env: unknown): Promise<CacheDoc | null> {
  const db = d1(env);
  cacheDiag.d1 = db ? cacheDiag.d1 : 'none';
  if (db) {
    try {
      if (!dbReady) {
        await db
          .prepare('CREATE TABLE IF NOT EXISTS alx_state (k TEXT PRIMARY KEY, v TEXT NOT NULL, ts INTEGER NOT NULL)')
          .run();
        dbReady = true;
      }
      cacheDiag.reads += 1;
      const row = await db.prepare('SELECT v FROM alx_state WHERE k = ?').bind('v1').first<{ v: string }>();
      if (row?.v) {
        cacheDiag.hits += 1;
        cacheDiag.d1 = 'hit';
        return JSON.parse(row.v) as CacheDoc;
      }
      cacheDiag.d1 = 'miss';
      return null;
    } catch (e) {
      cacheDiag.d1 = 'error';
      cacheDiag.err = `d1 read: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return readCache();
}

async function writeState(env: unknown, doc: CacheDoc): Promise<void> {
  const db = d1(env);
  if (db) {
    try {
      if (!dbReady) {
        await db
          .prepare('CREATE TABLE IF NOT EXISTS alx_state (k TEXT PRIMARY KEY, v TEXT NOT NULL, ts INTEGER NOT NULL)')
          .run();
        dbReady = true;
      }
      await db
        .prepare('INSERT INTO alx_state (k, v, ts) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, ts = excluded.ts')
        .bind('v1', JSON.stringify(doc), Date.now())
        .run();
      cacheDiag.writes += 1;
      cacheDiag.lastWriteOk = true;
      cacheDiag.d1 = 'write-ok';
      return;
    } catch (e) {
      cacheDiag.d1 = 'write-error';
      cacheDiag.err = `d1 write: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  await writeCache(doc);
}

async function writeCache(doc: CacheDoc): Promise<void> {
  const c = edgeCache();
  cacheDiag.supported = Boolean(c);
  if (!c) return;
  try {
    await c.put(
      CACHE_URL,
      new Response(JSON.stringify(doc), {
        headers: { 'content-type': 'application/json', 'cache-control': 'max-age=86400' },
      }),
    );
    cacheDiag.writes += 1;
    cacheDiag.lastWriteOk = true;
  } catch (e) {
    cacheDiag.lastWriteOk = false;
    cacheDiag.err = e instanceof Error ? e.message : String(e);
  }
}

function serializeState(): CacheDoc {
  const hub = getHub();
  const quotes: Array<Record<string, unknown>> = [];
  for (const per of Object.values(hub.snapshot())) {
    for (const q of Object.values(per)) quotes.push(q as Record<string, unknown>);
  }
  const history: CacheDoc['history'] = {};
  for (const id of hub.store.idsWithHistory()) {
    const pts = hub.store.history(id, ANALYSIS_HISTORY_DAYS, src => src === 'SINA');
    if (pts.length === 0) continue;
    history[id] = { src: pts[pts.length - 1][2] || 'GATEWAY', points: pts.map((p) => [p[0], p[1]]) };
  }
  const sources: Record<string, CachedSource> = {};
  for (const s of SOURCES) {
    const st = sourceState(s.name);
    sources[s.name] = {
      last: st.last,
      cursor: st.cursor,
      histDone: st.histDone,
      histCount: st.histCount,
      state: st.state,
      msg: st.msg,
      count: st.count,
    };
  }
  return { savedAt: Date.now(), sources, quotes, history, news: hub.store.news(200) };
}

async function hydrateState(doc: CacheDoc): Promise<void> {
  const hub = getHub();
  for (const [name, s] of Object.entries(doc.sources || {})) {
    const st = sourceState(name);
    st.last = s.last || 0;
    st.cursor = s.cursor;
    st.histDone = s.histDone;
    st.histCount = s.histCount;
    if (s.state === 'ok' || s.state === 'err' || s.state === 'off') st.state = s.state;
    if (s.msg) st.msg = s.msg;
    if (s.count) st.count = s.count;
  }
  for (const id of Object.keys(doc.history || {})) {
    const h = doc.history[id];
    if (!h || !Array.isArray(h.points) || h.points.length === 0) continue;
    await hub.publishHistory(id, h.src || 'GATEWAY', h.points.map((p) => [String(p[0]), Number(p[1])]));
  }
  for (const q of doc.quotes || []) {
    await hub.publish({ ...(q as never), force: true });
  }
  if (Array.isArray(doc.news) && doc.news.length > 0) {
    await hub.publishNews(doc.news);
  }
}

// Derived real-time spread: alumina spot (SMM) minus SHFE alumina futures, plus its daily history.
async function refreshDerived(): Promise<void> {
  const hub = getHub();
  const snap = hub.snapshot() as unknown as Record<string, Record<string, Record<string, unknown>>>;
  const pick = (id: string): number | null => {
    for (const q of Object.values(snap[id] || {})) {
      const v = Number(q?.v);
      if (Number.isFinite(v) && v > 0) return v;
    }
    return null;
  };
  const spot = pick('SMM_AO');
  const fut = pick('SHFE_AO');
  if (spot === null || fut === null) return;
  try {
    const v = Number((spot - fut).toFixed(2));
    await hub.publish({
      id: 'AO_BASIS',
      v,
      ts: utcnow(),
      cad: 'd',
      src: 'DERIVED',
      force: true,
      note: `محاسبه‌شده: آلومینای SMM (${spot}) منهای فیوچرز SHFE AO (${fut})`,
    });
    const ha = hub.store.history('SMM_AO', 90);
    const hf = hub.store.history('SHFE_AO', 90);
    const fm = new Map(hf.map((p) => [String(p[0]).slice(0, 10), p[1]]));
    const pts: Array<[string, number]> = [];
    for (const p of ha) {
      const d = String(p[0]).slice(0, 10);
      const f = fm.get(d);
      if (f !== undefined && p[1] > 0 && f > 0) pts.push([d, Number((p[1] - f).toFixed(2))]);
    }
    if (pts.length > 0) await hub.publishHistory('AO_BASIS', 'DERIVED', pts);
  } catch {
    // derived indicator is optional
  }
}

export async function refresh(env: unknown, opts: { force?: boolean } = {}): Promise<void> {
  applyEnv(env);
  patchFetchCounter();
  fetchBudget = BUDGET;

  const doc = await readState(env);
  if (doc) await hydrateState(doc);

  const now = Date.now();
  const due = SOURCES.filter((s) => opts.force || now - sourceState(s.name).last > s.ttl).sort(
    (a, b) => sourceState(a.name).last - sourceState(b.name).last,
  );
  const picked: SourceDef[] = [];
  let spent = 0;
  for (const s of due) {
    const cost = COST[s.name] ?? 2;
    if (spent + cost > BUDGET - 2) continue;
    spent += cost;
    picked.push(s);
  }
  await Promise.allSettled(picked.map((s) => guarded(s.name, opts.force ? 0 : s.ttl, s.pull)));
  await refreshDerived();

  try {
    if (picked.length > 0 || !doc) await writeState(env, serializeState());
  } catch {
    // ignore
  }
}

export function refreshInBackground(env: unknown): void {
  void refresh(env).catch(() => undefined);
}

// Research routes make outbound calls after refresh(); top up the per-invocation subrequest budget.
export function grantFetchBudget(n = 12): void {
  fetchBudget = Math.max(fetchBudget, Math.max(1, Math.round(n)));
}

export function statusMap(): Record<string, SourceStatus> {
  const out: Record<string, SourceStatus> = {};
  const describe = (name: string): SourceStatus => {
    const s = sourceState(name);
    if (!s.last) return { state: 'off', msg: 'هنوز اجرا نشده', count: 0, last: null };
    return {
      state: s.state === 'idle' ? 'ok' : s.state,
      msg: s.msg,
      count: s.count,
      last: new Date(s.last).toISOString(),
    };
  };
  out.bloomberg = {
    state: 'off',
    msg: 'blpapi requires a desktop Bloomberg Terminal (not available on this host)',
    count: 0,
    last: null,
  };
  for (const s of SOURCES) out[s.name] = describe(s.name);
  const mc = getMetalCharts().status();
  out.metalcharts = { state: mc.state === 'idle' ? 'off' : mc.state, msg: mc.msg, count: mc.count, last: mc.last };
  out.financialnews = describe('financialnews');
  return out;
}

export function snapshotQuotes(): Array<Record<string, unknown>> {
  const hub = getHub();
  const snap = hub.snapshot();
  const out: Array<Record<string, unknown>> = [];
  for (const per of Object.values(snap)) {
    for (const q of Object.values(per)) out.push(q as Record<string, unknown>);
  }
  return out;
}

export function allHistory(days = 400): Record<string, Array<[string, number]>> {
  const hub = getHub();
  const out: Record<string, Array<[string, number]>> = {};
  for (const iid of hub.store.idsWithHistory()) {
    const pts = hub.store.history(iid, days);
    if (pts.length > 0) out[iid] = pts.map((p) => [p[0], p[1]]);
  }
  return out;
}

export { VERSION, utcnow };

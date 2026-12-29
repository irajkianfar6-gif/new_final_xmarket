// Shared market focus payload for the terminal page (Node gateway and Cloudflare Worker).
// One row per tracked indicator with the latest quote, daily / 7-day / 30-day changes and
// the series for both trend windows. The requested priority rows come first; every other
// connected instrument in the catalog is appended so no live indicator is left out.

import { verifiedChinaRow } from './china-prices.ts';

export interface FocusHub {
  instruments?: Record<string, { id?: string; unit?: string; [key: string]: unknown }>;
  snapshot?: () => Record<string, Record<string, Record<string, unknown>>>;
  store?: {
    history?: (id: string, days?: number) => Array<[string, number, string]>;
  };
}

// --------------------------------------------------------------------------- market focus (terminal page)
interface FocusDef {
  key: string;
  label: string;
  sub: string;
  unit: string;
  ids: string[];
  /** key in china-prices-data.ts used when no live quote is available */
  fallbackKey?: string;
  extraIds?: string[];
  extraLabel?: string;
  extraUnit?: string;
  unavailable?: string;
}

const FOCUS_DEFS: FocusDef[] = [
  { key: 'us_rate', label: 'نرخ بهرهٔ آمریکا', sub: 'FRED DFF · نرخ مؤثر فدرال رزرو', unit: '%', ids: ['US_FFR'] },
  { key: 'ust10', label: 'بازده اوراق ۱۰سالهٔ آمریکا', sub: 'US Treasury · 10 Yr', unit: '%', ids: ['UST10'] },
  { key: 'shfe_ao', label: 'فیوچرز آلومینای شانگهای', sub: 'SHFE AO · Sina', unit: 'CNY/t', ids: ['SHFE_AO'] },
  {
    key: 'shfe_ao_offer',
    label: 'قیمت عرضه و حجم عرضهٔ روز آلومینا (شانگهای)',
    sub: 'SHFE AO عرضه/تقاضا + وارانت روزانه',
    unit: 'CNY/t',
    ids: ['SHFE_AO'],
    extraIds: ['AO_WARRANT'],
    extraLabel: 'حجم عرضهٔ روز (وارانت)',
    extraUnit: 't',
  },
  { key: 'lme_3m', label: 'فیوچرز آلومینیوم لندن (۳ماهه)', sub: 'LME 3M · Sina / Westmetall', unit: 'USD/t', ids: ['LME_3M'] },
  { key: 'lme_cash', label: 'قیمت روز آلومینیوم لندن (نقدی)', sub: 'LME cash · Westmetall', unit: 'USD/t', ids: ['LME_CASH'] },
  { key: 'lme_stock', label: 'حجم آلومینیوم عرضه‌شدهٔ روز (LME)', sub: 'LME ثبت‌شده در انبار', unit: 't', ids: ['LME_STOCK'] },
  {
    key: 'smm_ao',
    label: 'آلومینا — SMM',
    sub: 'SMM · AluSeek',
    unit: 'CNY/t',
    ids: ['SMM_AO'],
    fallbackKey: 'smm_ao',
    unavailable: 'منبع روزانهٔ SMM در دسترس نیست؛ مقدار تأییدشدهٔ ذخیره‌شده هم موجود نیست',
  },
  {
    key: 'smm_al',
    label: 'آلومینیوم — SMM',
    sub: 'SMM · AluSeek / Worthwill',
    unit: 'CNY/t',
    ids: ['SMM_AL'],
    fallbackKey: 'smm_al',
    unavailable: 'منبع روزانهٔ SMM در دسترس نیست؛ مقدار تأییدشدهٔ ذخیره‌شده هم موجود نیست',
  },
];

// Persian labels for the catalog instruments appended to the monitor.
export const INSTRUMENT_LABELS: Record<string, string> = {
  LME_3M: 'LME آلومینیوم ۳ماهه',
  LME_CASH: 'LME نقدی (Cash)',
  LME_15M: 'LME ۱۵ماهه',
  LME_DEC27: 'LME دسامبر ۲۰۲۷',
  LME_STOCK: 'موجودی کل LME',
  LME_CANCEL: 'وارانت ابطال‌شده LME',
  SHFE_AL: 'SHFE آلومینیوم (اصلی)',
  SHFE_AO: 'SHFE آلومینا (اصلی)',
  CN_SPOT: 'نقدی شمش A00 چین',
  SMM_AO: 'شاخص آلومینای SMM',
  SMM_AL: 'شاخص آلومینیوم A00 چین (SMM)',
  AO_BASIS: 'مبنای آلومینا (اسپات−آتی)',
  AO_WARRANT: 'وارانت آلومینای SHFE',
  CN_AO_STOCK: 'موجودی کل آلومینای چین',
  SHFE_STOCK: 'موجودی آلومینیوم SHFE',
  CN_PREM: 'پریمیوم اسپات چین مرکزی',
  WA_FOB: 'آلومینا FOB غرب استرالیا',
  AUS_FRT: 'کرایه آلومینا استرالیا–چین',
  BAUX_CIF: 'بوکسیت CIF واردات چین',
  BAUX_FOB: 'بوکسیت FOB گینه',
  GUINEA_SHIP: 'حمل هفتگی بوکسیت گینه',
  ANODE_TENDER: 'تندر آند پخته شاندونگ',
  BDI: 'شاخص بالتیک (BDI)',
  ROT_DP: 'پریمیوم روتردام DP',
  ROT_DUP: 'پریمیوم روتردام DUP',
  MWP: 'پریمیوم میدوست آمریکا',
  MJP: 'پریمیوم ژاپن (MJP فصلی)',
  USDCNY: 'دلار/یوان',
  DXY: 'شاخص دلار DXY',
  EURUSD: 'یورو/دلار',
  BRENT: 'نفت برنت (ماه اول)',
  UST10: 'بازده خزانه ۱۰ساله آمریکا',
  US_FFR: 'نرخ بهرهٔ مؤثر فدرال رزرو آمریکا',
  EUA: 'کربن اروپا EUA',
  IRR_FREE: 'دلار بازار آزاد',
  IRR_CEX: 'حواله مرکز مبادله',
  IME_AL: 'شمش بورس کالای ایران',
  EQ_AA: 'Alcoa',
  EQ_CENX: 'Century Aluminum',
  EQ_NHY: 'Norsk Hydro',
  EQ_RUSAL: 'Rusal',
  EQ_CHALCO: 'Chalco',
  EQ_HONGQ: 'China Hongqiao',
  EQ_S32: 'South32',
  USDCNY_FIX: 'نرخ مرکزی دلار/یوان (PBOC)',
  LME_IV_3M: 'نوسان ضمنی ۳ماههٔ آلومینیوم LME',
  AO_FOB_CN: 'آلومینا FOB چین',
  COTR_MM_NET: 'خالص موقعیت صندوق‌های LME (COTR)',
  YANGSHAN_PREM: 'پریمیوم آلومینا یانگشان (CIF چین)',
  CN_POWER: 'قیمت برق صنعتی ذوب چین',
  CAUSTIC_SODA: 'سود سوزآور چین (۳۲٪)',
  CN_AL_SOCIAL: 'موجودی اجتماعی آلومینیوم چین',
  CN_AO_CAP: 'ظرفیت نصب‌شدهٔ آلومینای چین',
  CN_AO_RUN: 'ظرفیت فعال آلومینای چین',
  CN_AL_RUN: 'ظرفیت فعال ذوب چین',
};

interface FocusQuote {
  v: number;
  src: string;
  ts: string;
  bid?: number;
  ask?: number;
  prev?: number;
  note?: string;
  delayed?: boolean;
}

function bestQuote(snap: Record<string, Record<string, Record<string, unknown>>>, id: string): FocusQuote | null {
  const per = snap[id];
  if (!per) return null;
  let best: (FocusQuote & { t: number }) | null = null;
  for (const [src, q] of Object.entries(per || {})) {
    const rec = q as Record<string, unknown>;
    const v = Number(rec.v);
    if (!Number.isFinite(v)) continue;
    const rawTs = String(rec.ts ?? '');
    const ms = Number(rec.ts_epoch) * 1000 || Date.parse(rawTs) || 0;
    if (!best || ms > best.t) {
      best = {
        v,
        src,
        ts: rawTs,
        t: ms,
        bid: typeof rec.bid === 'number' ? rec.bid : undefined,
        ask: typeof rec.ask === 'number' ? rec.ask : undefined,
        prev: typeof rec.prev === 'number' && Number.isFinite(rec.prev) ? rec.prev : undefined,
        note: typeof rec.note === 'string' ? rec.note : undefined,
        delayed: Boolean(rec.delayed),
      };
    }
  }
  return best;
}

type Change = { pct: number | null; delta: number | null };

function pctChange(last: number, base: number | null | undefined): Change {
  if (base === null || base === undefined || !Number.isFinite(base) || !(base > 0) || !Number.isFinite(last)) {
    return { pct: null, delta: null };
  }
  return {
    pct: Number((((last - base) / base) * 100).toFixed(2)),
    delta: Number((last - base).toFixed(3)),
  };
}

/** Change from the last point on/before `target` to the latest point. Null when history does not cover the window. */
function changeSince(pts: Array<[string, number, string]>, target: string): Change {
  if (pts.length < 2) return { pct: null, delta: null };
  let base: number | null = null;
  for (const p of pts) {
    if (p[0] <= target) base = p[1];
    else break;
  }
  if (base === null) {
    // A series that starts a few days after the window start (weekend or holiday) still covers the window.
    const lateDays = (Date.parse(pts[0][0]) - Date.parse(target)) / 86400_000;
    if (lateDays < 0 || lateDays > 4) return { pct: null, delta: null };
    base = pts[0][1];
  }
  return pctChange(pts[pts.length - 1][1], base);
}

/** Day-over-day change: from the previous history point, or from the quote's previous close. */
function dayChange(pts: Array<[string, number, string]>, q: FocusQuote | null): Change {
  if (pts.length >= 2) return pctChange(pts[pts.length - 1][1], pts[pts.length - 2][1]);
  if (q && typeof q.prev === 'number') return pctChange(q.v, q.prev);
  return { pct: null, delta: null };
}

export function focusPayload(hub: FocusHub, sources: Record<string, unknown> = {}) {
  const snap = (hub.snapshot ? hub.snapshot() : {}) as unknown as Record<
    string,
    Record<string, Record<string, unknown>>
  >;
  const insts = (hub.instruments || {}) as Record<string, { unit?: string; [key: string]: unknown }>;
  const dayAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
  const t7 = dayAgo(7);
  const t30 = dayAgo(30);

  const historyOf = (id: string): Array<[string, number, string]> => {
    const historyFn = hub.store?.history;
    if (!historyFn || !hub.store || !id) return [];
    const pts = historyFn.call(hub.store, id, 40);
    return Array.isArray(pts) ? pts : [];
  };

  const seriesOf = (ids: string[]) => {
    for (const id of ids) {
      const pts = historyOf(id);
      if (pts.length > 0) return { id, pts };
    }
    return { id: ids[0] ?? '', pts: [] as Array<[string, number, string]> };
  };

  const verifiedRow = (def: FocusDef) => {
    const verified = def.fallbackKey ? verifiedChinaRow(def.fallbackKey) : null;
    if (verified && verified.value !== null) {
      return {
        key: def.key,
        label: def.label,
        sub: def.sub,
        unit: def.unit,
        id: def.ids[0] ?? def.key,
        status: 'ok',
        note: verified.note || 'با حداقل دو منبع معتبر تأیید شده است',
        latest: verified.value,
        src: verified.sources
          .filter((s) => s.agrees)
          .map((s) => s.domain)
          .join(' + '),
        asOf: verified.date,
        delayed: false,
        bid: null,
        ask: null,
        series7: [],
        series30: [],
        change1: null,
        change7: null,
        change30: null,
        delta1: null,
        delta7: null,
        delta30: null,
        points: 0,
        extra: null,
        verifiedBy: verified.verifiedBy,
        group: 'focus',
      };
    }
    return null;
  };

  const buildRow = (key: string, label: string, sub: string, unit: string, id: string, group: string) => {
    const pts = historyOf(id);
    const q = bestQuote(snap, id);
    const lastPoint = pts.length > 0 ? pts[pts.length - 1] : null;
    const latest = q?.v ?? (lastPoint ? lastPoint[1] : null);
    const asOf = q?.ts ?? (lastPoint ? lastPoint[0] : null);
    const c1 = dayChange(pts, q);
    const c7 = changeSince(pts, t7);
    const c30 = changeSince(pts, t30);
    return {
      key,
      label,
      sub,
      unit,
      id,
      status: latest === null ? 'off' : 'ok',
      note: latest === null ? 'داده‌ای برای این شاخص در ۳۰ روز گذشته ثبت نشده است' : '',
      latest,
      src: q?.src ?? (lastPoint ? lastPoint[2] : null),
      asOf,
      delayed: q?.delayed ?? false,
      bid: q?.bid ?? null,
      ask: q?.ask ?? null,
      series7: pts.filter((p) => p[0] >= t7).map((p) => [p[0], p[1]] as [string, number]),
      series30: pts.map((p) => [p[0], p[1]] as [string, number]),
      change1: c1.pct,
      change7: c7.pct,
      change30: c30.pct,
      delta1: c1.delta,
      delta7: c7.delta,
      delta30: c30.delta,
      points: pts.length,
      extra: null as Record<string, unknown> | null,
      group,
    };
  };

  const used = new Set<string>();
  const rows: Array<Record<string, unknown>> = [];

  for (const def of FOCUS_DEFS) {
    for (const id of def.ids) used.add(id);
    for (const id of def.extraIds || []) used.add(id);

    const primary = buildRow(def.key, def.label, def.sub, def.unit, def.ids[0] ?? def.key, 'focus');
    if (primary.latest === null && def.fallbackKey) {
      const verified = verifiedRow(def);
      if (verified) {
        rows.push(verified);
        continue;
      }
      primary.note = def.unavailable ?? 'منبع متصل نیست';
      rows.push(primary);
      continue;
    }

    // Attach the optional companion series (e.g. daily warrant next to the SHFE alumina row).
    if (def.extraIds && def.extraIds.length > 0) {
      const ex = seriesOf(def.extraIds);
      const exq = bestQuote(snap, ex.id);
      const exLast = ex.pts.length > 0 ? ex.pts[ex.pts.length - 1] : null;
      const e1 = dayChange(ex.pts, exq);
      const e7 = changeSince(ex.pts, t7);
      const e30 = changeSince(ex.pts, t30);
      primary.extra = {
        label: def.extraLabel ?? '',
        unit: def.extraUnit ?? '',
        id: ex.id,
        latest: exq?.v ?? (exLast ? exLast[1] : null),
        src: exq?.src ?? (exLast ? exLast[2] : null),
        asOf: exq?.ts ?? (exLast ? exLast[0] : null),
        change1: e1.pct,
        change7: e7.pct,
        change30: e30.pct,
        delta1: e1.delta,
        delta7: e7.delta,
        delta30: e30.delta,
        series30: ex.pts.map((p) => [p[0], p[1]] as [string, number]),
      };
    }
    rows.push(primary);
  }

  // Every other connected catalog instrument (FX, macro, stocks, inventories, ...).
  for (const id of Object.keys(insts)) {
    if (used.has(id)) continue;
    const inst = insts[id] || {};
    const row = buildRow(id, INSTRUMENT_LABELS[id] || id, 'مانیتور بازار', String(inst.unit || ''), id, 'catalog');
    if (row.status === 'ok') rows.push(row);
  }

  const ranking = rows
    .filter((r) => r.status === 'ok' && r.change30 !== null)
    .sort((a, b) => Math.abs(b.change30 as number) - Math.abs(a.change30 as number))
    .map((r) => ({ key: r.key, label: r.label, unit: r.unit, change7: r.change7, change30: r.change30 }));

  const connected = rows.filter((r) => r.status === 'ok').length;
  return {
    generatedAt: new Date().toISOString(),
    window: { from: t30, to: dayAgo(0) },
    rows,
    ranking,
    coverage: { catalog: Object.keys(insts).length, connected, priority: FOCUS_DEFS.length },
    sources,
  };
}

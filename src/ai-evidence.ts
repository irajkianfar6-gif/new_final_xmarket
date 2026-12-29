// Deterministic evidence pack for the AI assistant.
// It turns whatever live rows are available into compact, trustworthy derived facts
// (coverage, freshness, rankings, spreads, correlations, range position) so the model
// can give the richest valid answer even when only part of the data was extracted.
// Every number here is computed from the rows passed in; nothing is invented.

interface EvOptions {
  generatedAt?: string;
  newsCount?: number;
  newsLatest?: string;
}

type Row = Record<string, unknown>;
type Series = Array<[string, number]>;

const PRIORITY_KEYS = ['us_rate', 'ust10', 'shfe_ao', 'shfe_ao_offer', 'lme_3m', 'lme_cash', 'lme_stock', 'smm_ao', 'smm_al'];
const PRIORITY_LABELS: Record<string, string> = {
  us_rate: 'نرخ بهره آمریکا',
  ust10: 'اوراق ۱۰ساله آمریکا',
  shfe_ao: 'آلومینای شانگهای',
  shfe_ao_offer: 'پیشنهاد فروش آلومینای شانگهای',
  lme_3m: 'LME سه‌ماهه',
  lme_cash: 'LME نقد',
  lme_stock: 'موجودی LME',
  smm_ao: 'آلومینای SMM',
  smm_al: 'آلومینیوم SMM',
};
const SPREAD_PAIRS: Array<[string, string]> = [
  ['shfe_ao', 'shfe_al'],
  ['lme_cash', 'lme_3m'],
  ['smm_al', 'SHFE_AL'],
  ['shfe_ao', 'smm_ao'],
];

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function label(r: Row): string {
  return String(r.label || r.key || '—');
}

function pct(v: number | null): string {
  if (v === null) return '—';
  return `${v > 0 ? '+' : ''}${Number(v.toFixed(2))}٪`;
}

function fmt(v: number | null): string {
  if (v === null) return '—';
  return String(Number(v.toFixed(4)));
}

function seriesOf(r: Row): Series {
  const out: Series = [];
  const arr = r.series30;
  if (!Array.isArray(arr)) return out;
  for (const p of arr) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const d = String(p[0]).slice(0, 10);
    const v = Number(p[1]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v)) out.push([d, v]);
  }
  out.sort((a, b) => a[0].localeCompare(b[0]));
  return out;
}

function valueOnOrBefore(s: Series, target: string): number | null {
  let v: number | null = null;
  for (const p of s) {
    if (p[0] <= target) v = p[1];
    else break;
  }
  return v;
}

function dailyReturns(s: Series): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  let prev: number | null = null;
  for (const [d, v] of s) {
    if (prev !== null && prev > 0) out.push([d, (v - prev) / prev]);
    prev = v;
  }
  return out;
}

function targetDate(baseIso: string, days: number): string {
  const t = Date.parse(baseIso);
  const ms = Number.isFinite(t) ? t : Date.now();
  return new Date(ms - days * 86400_000).toISOString().slice(0, 10);
}

export function buildEvidencePack(rows: Row[], opts: EvOptions = {}): string {
  const all = Array.isArray(rows) ? rows : [];
  const ok = all.filter((r) => String(r.status) === 'ok' && num(r.latest) !== null);
  const off = all.filter((r) => !(String(r.status) === 'ok' && num(r.latest) !== null));
  const lines: string[] = [];
  lines.push('خلاصهٔ محاسبه‌شدهٔ سرور (حقایق مشتق و معتبر؛ همه از دادهٔ زندهٔ همین پیام محاسبه شده‌اند):');

  // 1) Coverage: how much of the catalog and how many priority rows are present.
  const okPriority = PRIORITY_KEYS.filter((k) => ok.some((r) => String(r.key) === k));
  const missPriority = PRIORITY_KEYS.filter((k) => !okPriority.includes(k));
  const priorityNames = (missing: string[]): string =>
    missing
      .map((k) => {
        const found = all.find((r) => String(r.key) === k);
        return found ? label(found) : PRIORITY_LABELS[k] || k;
      })
      .join('، ');
  lines.push(
    `- پوشش داده: ${ok.length} شاخص متصل از ${all.length} ردیف کاتالوگ؛ ${okPriority.length} از ${PRIORITY_KEYS.length} شاخص اولویت‌دار داده دارد.` +
      (missPriority.length ? ` شاخص‌های اولویت‌دار بدون داده: ${priorityNames(missPriority)}.` : ' همهٔ شاخص‌های اولویت‌دار داده دارند.'),
  );
  if (off.length) {
    const names = off.slice(0, 10).map(label).join('، ');
    lines.push(`- ردیف‌های بدون دادهٔ متصل (${off.length}): ${names}${off.length > 10 ? ` و ${off.length - 10} مورد دیگر` : ''}.`);
  }

  // 2) Freshness.
  const dates = ok
    .map((r) => String(r.asOf || '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const ref = opts.generatedAt && Number.isFinite(Date.parse(opts.generatedAt)) ? opts.generatedAt : new Date().toISOString();
  if (opts.generatedAt) lines.push(`- زمان تولید بستهٔ داده: ${opts.generatedAt}.`);
  if (dates.length) {
    lines.push(`- تازگی داده: تازه‌ترین زمان داده ${dates[dates.length - 1]}؛ قدیمی‌ترین ${dates[0]}.`);
    const cutoff = targetDate(ref, 3);
    const stale = ok.filter((r) => {
      const d = String(r.asOf || '').slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(d) && d < cutoff;
    });
    if (stale.length) lines.push(`- دادهٔ قدیمی‌تر از ۳ روز (${stale.length}): ${stale.slice(0, 8).map(label).join('، ')}.`);
  }

  // 3) Direction and rankings for daily, 7-day and 30-day changes.
  const windows: Array<{ key: 'change1' | 'change7' | 'change30'; name: string }> = [
    { key: 'change1', name: 'روزانه' },
    { key: 'change7', name: '۷ روزه' },
    { key: 'change30', name: '۳۰ روزه' },
  ];
  const rankedKeys: string[] = [];
  for (const w of windows) {
    const items = ok
      .map((r) => ({ r, v: num(r[w.key]) }))
      .filter((x): x is { r: Row; v: number } => x.v !== null);
    if (!items.length) {
      lines.push(`- تغییر ${w.name}: برای هیچ شاخص متصلی داده نیست.`);
      continue;
    }
    const up = items.filter((x) => x.v > 0).length;
    const down = items.filter((x) => x.v < 0).length;
    const flat = items.length - up - down;
    lines.push(`- تغییر ${w.name} (${items.length} شاخص دارای داده): افزایشی ${up}، کاهشی ${down}، بی‌تغییر ${flat}.`);
    const gainers = items.filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3);
    const losers = items.filter((x) => x.v < 0).sort((a, b) => a.v - b.v).slice(0, 3);
    if (gainers.length) lines.push(`  بیشترین افزایش ${w.name}: ${gainers.map((x) => `${label(x.r)} ${pct(x.v)}`).join('، ')}.`);
    if (losers.length) lines.push(`  بیشترین کاهش ${w.name}: ${losers.map((x) => `${label(x.r)} ${pct(x.v)}`).join('، ')}.`);
    rankedKeys.push(w.key);
  }
  void rankedKeys;

  // 4) Position inside the 30-day range (only where a real series exists).
  const hi: string[] = [];
  const lo: string[] = [];
  for (const r of ok) {
    const s = seriesOf(r);
    if (s.length < 5) continue;
    const vals = s.map((p) => p[1]);
    const max = Math.max(...vals);
    const min = Math.min(...vals);
    if (max <= min) continue;
    const pos = ((s[s.length - 1][1] - min) / (max - min)) * 100;
    if (pos >= 90) hi.push(`${label(r)} (نزدیک سقف ۳۰ روزه: ${Number(pos.toFixed(0))}٪ بازه)`);
    else if (pos <= 10) lo.push(`${label(r)} (نزدیک کف ۳۰ روزه: ${Number(pos.toFixed(0))}٪ بازه)`);
  }
  if (hi.length) lines.push(`- نزدیک سقف بازهٔ ۳۰ روزه: ${hi.slice(0, 5).join('، ')}.`);
  if (lo.length) lines.push(`- نزدیک کف بازهٔ ۳۰ روزه: ${lo.slice(0, 5).join('، ')}.`);

  // 5) Spreads between related indicators (same unit only).
  const spreads: string[] = [];
  for (const [ka, kb] of SPREAD_PAIRS) {
    const a = ok.find((r) => String(r.key) === ka);
    const b = ok.find((r) => String(r.key) === kb);
    if (!a || !b) continue;
    const unit = String(a.unit || '');
    if (!unit || unit !== String(b.unit || '')) continue;
    const va = num(a.latest);
    const vb = num(b.latest);
    if (va === null || vb === null) continue;
    const diff = va - vb;
    const sa = seriesOf(a);
    const sb = seriesOf(b);
    const spreadAt = (target: string): number | null => {
      const x = valueOnOrBefore(sa, target);
      const y = valueOnOrBefore(sb, target);
      return x !== null && y !== null ? x - y : null;
    };
    const parts = [`${label(a)} − ${label(b)}: ${fmt(diff)} ${unit}`];
    for (const [days, name] of [[7, '۷ روزه'], [30, '۳۰ روزه']] as Array<[number, string]>) {
      const base = spreadAt(targetDate(ref, days));
      if (base !== null) {
        const ch = diff - base;
        parts.push(`تغییر ${name} اسپرد: ${ch > 0 ? '+' : ''}${fmt(ch)} ${unit}`);
      }
    }
    spreads.push(parts.join(' | '));
  }
  if (spreads.length) {
    lines.push('- اسپردهای مشتق (هم‌واحد):');
    for (const s of spreads) lines.push(`  • ${s}`);
  }

  // 6) Correlations of daily returns over common dates (only meaningful pairs).
  const withSeries = ok.map((r) => ({ r, rets: dailyReturns(seriesOf(r)), len: seriesOf(r).length })).filter((x) => x.len >= 8 && x.rets.length >= 6);
  const corrs: Array<{ text: string; abs: number }> = [];
  for (let i = 0; i < withSeries.length; i++) {
    for (let j = i + 1; j < withSeries.length; j++) {
      const A = withSeries[i];
      const B = withSeries[j];
      const mb = new Map(B.rets);
      const xs: number[] = [];
      const ys: number[] = [];
      for (const [d, v] of A.rets) {
        if (mb.has(d)) {
          xs.push(v);
          ys.push(mb.get(d) as number);
        }
      }
      if (xs.length < 6) continue;
      const n = xs.length;
      const mx = xs.reduce((s, v) => s + v, 0) / n;
      const my = ys.reduce((s, v) => s + v, 0) / n;
      let cov = 0;
      let dx = 0;
      let dy = 0;
      for (let k = 0; k < n; k++) {
        cov += (xs[k] - mx) * (ys[k] - my);
        dx += (xs[k] - mx) ** 2;
        dy += (ys[k] - my) ** 2;
      }
      if (!dx || !dy) continue;
      const r = cov / Math.sqrt(dx * dy);
      if (Math.abs(r) < 0.45) continue;
      const dir = r > 0 ? 'هم‌جهت' : 'معکوس';
      corrs.push({
        abs: Math.abs(r),
        text: `${label(A.r)} و ${label(B.r)}: ${r.toFixed(2)} (${dir}، ${n} روز مشترک)`,
      });
    }
  }
  corrs.sort((a, b) => b.abs - a.abs);
  if (corrs.length) {
    lines.push('- همبستگی بازده روزانه (محاسبه‌شده از سری ۳۰ روزه):');
    for (const c of corrs.slice(0, 6)) lines.push(`  • ${c.text}`);
  } else {
    lines.push('- همبستگی: سری مشترک کافی برای محاسبه وجود ندارد.');
  }

  // 7) News availability.
  if (opts.newsCount !== undefined) {
    if (opts.newsCount <= 0) {
      lines.push('- خبر: خبری در دسترس نیست؛ تحلیل فقط بر پایهٔ دادهٔ بازار باشد و علت‌ها با قید «محتمل» بیان شود.');
    } else {
      lines.push(`- خبر: ${opts.newsCount} خبر در دسترس${opts.newsLatest ? `؛ جدیدترین: ${opts.newsLatest}` : ''}.`);
    }
  }

  lines.push(
    '- قواعد استفاده: اعداد همین بسته و دادهٔ زندهٔ بالا معتبرند. هر عدد مشتق از این بسته را «محاسبه‌شده» بنام. هیچ عدد جدیدی نساز و عددی خارج از این دو بخش ننویس.',
  );
  return lines.join('\n');
}

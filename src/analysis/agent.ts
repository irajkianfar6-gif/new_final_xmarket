import type { AnalysisState, InsightEngine } from './engine.ts';
import type { AnalysisConfig } from './config.ts';
import type { DataSource, Traced } from './types.ts';
import { DataAccess } from './data-access.ts';

export const markets = {
  LME_CASH: 'نقدی لندن',
  LME_3M: 'سه‌ماهه لندن',
  SHFE_AO: 'آلومینای شانگهای',
  SHFE_AL: 'آلومینیوم شانگهای',
  USDCNY: 'دلار به یوان',
} as const;

type Market = keyof typeof markets;
const ids = Object.keys(markets) as Market[];

function issue(value: Traced | null) {
  if (!value || value.v <= 0 || !Number.isFinite(value.v)) return 'قیمت معتبر دریافت نشده';
  if (value.div?.length) return 'اختلاف میان منابع';
  if (!['EOD', 'DLY', 'LAST', 'LIVE'].includes(value.fresh)) return 'کیفیت ناکافی · ' + value.fresh;
  return null;
}

function review(state: AnalysisState, id: Market, h: number, block: string | null) {
  const point = state.forecasts.find(f => f.id === id && f.h === h);
  const test = state.backtests.find(t => t.id === id)?.horizons.find(t => t.h === h);
  const record = state.trackRecord.find(t => t.target_id === id && t.h === h);
  const reasons: string[] = [];
  if (!point) block ||= 'تاریخچه یا مدل کافی نیست';
  if (point && (![point.p10, point.p50, point.p90, point.probUp].every(Number.isFinite) ||
      !(0 < point.p10 && point.p10 < point.p50 && point.p50 < point.p90))) block ||= 'بازهٔ مدل معتبر نیست';
  if (!test || test.n < 10 || test.skill === null) reasons.push('کمتر از ده آزمون یا مبنای ناکافی');
  else {
    if (test.skill <= 0) reasons.push('خطای آزمون کمتر از فرض ثبات قیمت نیست');
    if ((test.coverage80 ?? 0) < 65) reasons.push('پوشش تاریخی کمتر از ۶۵٪');
  }
  if (record && record.n >= 10 && record.coverage < 65) reasons.push('افت پوشش پیش‌بینی‌های ثبت‌شده');
  if (state.base[id]?.stats?.breakFlag) reasons.push('شکست ساختاری نوسان');
  if (state.votes.target === id && state.votes.conflict) reasons.push('تعارض سیگنال‌های جهت');
  if (point?.confidence.level === 'پایین') reasons.push('اعتماد پایین مدل');
  // Counterfactual stress only: replay a recent coincident move, without assigning causality to a headline.
  const cutoff = new Date(Date.parse(state.asOf) - 7 * 864e5).toISOString().slice(0, 10);
  const shocks = state.events.filter(event => event.date >= cutoff).flatMap(event =>
    event.anomalies.filter(a => a.id === id && a.date >= cutoff).map(a => ({ ...a, title: event.title })));
  const shock = shocks.sort((a, b) => Math.abs(b.z) - Math.abs(a.z))[0];
  if (shock) reasons.push('هم‌زمانی خبر و جهش قیمت');
  const forecast = block ? null : point;
  return {
    h, forecast, test, record, reasons, block,
    mode: block ? 'hold' : reasons.length ? 'watch' : 'model',
    stress: forecast && shock ? { ...shock, price: forecast.p50 * Math.exp(shock.change) } : null,
  };
}

export interface Run {
  at: string;
  action: string;
  blocked: string[];
  watch: string[];
  events: number;
}

export interface Journal {
  recent(): Run[];
  append(run: Run): void;
}

export class MarketAgent {
  private last?: ReturnType<typeof assess>;
  private runs: Run[] = [];
  private journal?: Journal;
  private lastAlert = 0;

  restore(journal: Journal) {
    this.journal = journal;
    this.runs = journal.recent();
  }

  cycle(engine: InsightEngine, cfg: AnalysisConfig, ds: DataSource, notify?: (text: string) => void) {
    const state = engine.state();
    if (this.last?.generatedAt !== state.generatedAt) {
      const result = assess(state, cfg, ds);
      const prior = this.runs[0];
      const run = result.run;
      const changed = !prior || prior.action !== run.action || prior.blocked.join() !== run.blocked.join()
        || prior.watch.join() !== run.watch.join() || prior.events !== run.events;
      if (changed || Date.parse(run.at) - Date.parse(prior.at) >= 3600000) {
        this.runs = [run, ...this.runs].slice(0, 48);
        this.journal?.append(run);
      }
      if (prior && changed && cfg.alerts.enabled && notify &&
          run.blocked.some(id => !prior.blocked.includes(id)) &&
          Date.now() - this.lastAlert > (cfg.alerts.cooldown_minutes ?? 60) * 60000) {
        this.lastAlert = Date.now();
        notify('ALX · توقف پیش‌بینی · ' + run.blocked.join('، '));
      }
      this.last = result;
    }
    return { ...this.last, runs: this.runs, persistent: !!this.journal };
  }
}

export function assess(state: AnalysisState, cfg: AnalysisConfig, ds: DataSource) {
  const da = new DataAccess(ds, cfg);
  const cards = ids.map(id => {
    const value = state.base[id]?.value ?? null;
    const history = da.hist(id);
    const last = history.at(-1);
    const staleHistory = !last || Date.parse(state.asOf) - Date.parse(last.date) > (cfg.freshness_days.d + 1) * 864e5;
    const block = issue(value) || (staleHistory ? 'تاریخچه به‌روز نیست' : null);
    const outlook = cfg.horizons.filter(x => x.h <= 63).map(x => review(state, id, x.h, block));
    return {
      id, label: markets[id], value, block, stats: state.base[id]?.stats, outlook,
      series: history.slice(-120), attribution: state.attribution.find(x => x.target === id),
    };
  });
  const blocked = cards.filter(c => c.outlook.every(o => o.mode === 'hold')).map(c => c.id);
  const watch = cards.filter(c => c.outlook.some(o => o.mode === 'watch')).map(c => c.id);
  const trader = state.trader;
  const gaps = trader.missing.map(x => x.id + ' · ' + x.reason).concat(trader.partial);
  const proxy = trader.buyModel?.mode === 'proxy';
  const action = blocked.includes('LME_CASH') ? 'مبنای فروش لندن را به‌روز کنید'
    : blocked.includes('SHFE_AO') ? 'پوشش آلومینای شانگهای را بررسی کنید'
    : proxy || !trader.ok ? 'برای مقایسه، قیمت FOB تأمین‌کنندگان را بگیرید'
    : gaps.length ? 'هزینه‌های ناقص تبدیل را تکمیل کنید'
    : watch.length ? 'حاشیه را در سناریوی افت لندن بررسی کنید'
    : 'حاشیه و نقطهٔ سربه‌سر پیشنهادها را مقایسه کنید';
  const run: Run = { at: state.generatedAt, blocked, watch, action, events: state.events.length };
  const tasks = [
    { title: 'کنترل بازارها', detail: blocked.length ? 'توقف پیش‌بینی برای ' + blocked.join('، ') : 'داده و تاریخچه برای محاسبه در دسترس است' },
    { title: 'آزمون مدل', detail: watch.length ? 'احتیاط در حداقل یک افق برای ' + watch.join('، ') : 'هشدار عملکرد در افق‌های محاسبه‌شده ثبت نشد' },
    { title: 'ارزیابی قرارداد', detail: proxy ? 'قیمت جانشین شانگهای با ریسک مبنا' : gaps[0] || 'پارامترهای هزینه ثبت شده‌اند' },
    { title: 'اقدام پیشنهادی', detail: action },
  ];
  return {
    generatedAt: state.generatedAt, cards, tasks, run, events: state.events.slice(0, 20),
    votes: state.votes, rules: state.rules, regimes: state.regimes,
    signals: state.signals.filter(s => ['X_C3','X_SHFE_LME','X_SMELT_AO_SHARE','X_AO_AL_RATIO_SHFE','X_IMP_ARB_UB'].includes(s.id))
      .map(({ history, ...rest }) => rest),
    contract: {
      gaps, proxy, alpha: trader.alpha, sell: trader.sellPrice, qp: trader.qp, buy: trader.aluminaUsd,
      buyRef: trader.buyRef, sellRef: trader.sellRef, gross: trader.grossSpread,
      net: gaps.length || !trader.ok ? null : trader.netSpread, inputs: trader.inputs,
      costs: trader.costs, risk: trader.risk, greeks: trader.greeks,
      assumptions: state.params.filter(p => ['smelt_ao_t_per_t', 'cn_vat'].includes(p.key)),
    },
  };
}

export type AgentReport = ReturnType<MarketAgent['cycle']>;

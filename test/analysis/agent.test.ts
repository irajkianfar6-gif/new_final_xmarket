import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, MarketAgent } from '../../src/analysis/agent.ts';
import { agentAnswer } from '../../src/analysis/assistant.ts';
import { InsightEngine } from '../../src/analysis/engine.ts';
import { compareOffers } from '../../src/analysis/procurement.ts';
import { Hub } from '../../src/hub.ts';
import { parseDaily, parseSina, pullShanghai } from '../../src/exchanges.ts';
import { bdays, memDS, NOW, series, testCfg } from './fixtures.ts';

test('SHFE quote and daily parsers preserve provenance and reject invalid or future dates', () => {
  const row = ['name','223000','2619','2634','2613','0','2626','2627','2627','0','2616','0','0','0','0','0','0','2026-12-14'];
  const parse = () => parseSina('var hq_str_nf_AO0="' + row.join(',') + '";', Date.parse(NOW));
  const [quote] = parse();
  assert.equal(quote.v, 2627);
  assert.equal(quote.id, 'SHFE_AO');
  assert.equal(quote.delayed, true);
  assert.equal(new Date(Number(quote.ts) * 1000).toISOString(), '2026-12-14T14:30:00.000Z');
  row[1] = '297467';
  assert.deepEqual(parse(), []);
  row[1] = '223000';
  row[17] = '2026-12-15';
  assert.deepEqual(parse(), []);
  assert.deepEqual(parseDaily('data=([{"d":"2025-02-30","c":"2100"},{"d":"2025-02-28","c":"2300"},{"d":"2025-02-27","c":"2299"}]);'),
    [['2025-02-27',2299], ['2025-02-28',2300]]);
});

test('SHFE quote outage preserves a valid daily backfill with source and actual date', async t => {
  t.mock.method(globalThis, 'fetch', async (url: string) => url.includes('hq.sinajs.cn')
    ? new Response('', { status:503 }) : new Response('var data=([{"d":"2025-01-04","c":2444}]);'));
  const hub = new Hub({ instruments:[{ id:'SHFE_AL' }, { id:'SHFE_AO' }] });
  const result = await pullShanghai(hub, true);
  assert.equal(result.count, 2);
  assert.equal(result.complete, true);
  const quote = hub.latest.get('SHFE_AO')?.get('SINA:daily');
  assert.equal(quote?.ts, '2025-01-04T00:00:00.000Z');
  assert.equal(quote?.v, 2444);
});

test('offer calculation ranks by comparable delivered economics and rejects missing costs', () => {
  const base = { volume:100, sell:1200, premium:-20, local:3e7, irrPerUsd:1e6, other:50, rate:12, shock:10 };
  const offers = [
    { name:'First', fob:300, freight:100, alpha:2, days:30, ref:'Supplier quote A-1', issued:'2026-12-01', expires:'2027-01-10' },
    { name:'Second', fob:310, freight:30, alpha:2, days:30, ref:'Supplier quote B-2', issued:'2026-12-01', expires:'2027-01-10' },
  ];
  const result = compareOffers({ ...base, offers });
  assert.equal(result.fixed, 80);
  assert.equal(result.rows[0].name, 'Second');
  assert.equal(result.rows[0].tonnes, 200);
  assert.ok(Math.abs(result.rows[0].finance - 6.8) < 1e-8);
  assert.ok(Math.abs(result.rows[0].margin - 413.2) < 1e-8);
  assert.ok(Math.abs(result.rows[0].stressed - 293.2) < 1e-8);
  assert.ok(Math.abs(result.rows[0].cost - 766.8) < 1e-8);
  assert.ok(Math.abs(result.rows[0].breakEven - 786.8) < 1e-8);
  assert.ok(Math.abs(result.rows[0].maxFob - 514.5544554455446) < 1e-8);
  assert.equal(result.rows[0].quote.source, 'Supplier quote B-2');
  assert.equal(result.calculatedAt, new Date(result.calculatedAt).toISOString());
  assert.throws(() => compareOffers({ ...base, offers:[{ ...offers[0], expires:'2026-12-30' }] }), /تاریخ پیشنهاد/);
  assert.throws(() => compareOffers({ ...base, offers:[{ ...offers[0], ref:'simulated demo' }] }), /شبیه‌سازی‌شده/);
  assert.throws(() => compareOffers({ ...base, offers:[{ ...offers[0], issued:'2026-02-30' }] }), /تاریخ پیشنهاد/);
  assert.throws(() => compareOffers({ ...base, offers:[{ ...offers[0], freight: null }] }), /freight/);
  assert.throws(() => compareOffers({ ...base, offers:[offers[0], offers[0]] }), /یکتا/);
});

test('agent holds stale forecasts, records runs, and answers from data without an AI key', async () => {
  const cfg = testCfg({ forecast_targets:['LME_CASH','SHFE_AO'], monte_carlo:{ paths:100, seed:23 } });
  const hist = {
    LME_CASH:series(bdays(215), i => 2200 + i * 2 + Math.sin(i) * 5, 'WESTMETALL'),
    SHFE_AO:series(bdays(215, '2026-11-20'), i => 2700 + i + Math.sin(i) * 10, 'TEST'),
  };
  const ds = memDS({
    inst:{ LME_CASH:{ id:'LME_CASH', unit:'USD/t' }, SHFE_AO:{ id:'SHFE_AO', unit:'CNY/t' } }, hist,
    news:[{ t:'2026-12-16', title:'alumina and bauxite', url:'', src:'TEST' }],
  });
  const engine = new InsightEngine(ds, cfg);
  const s = engine.state();
  assert.ok(s.forecasts.some(f => f.id === 'SHFE_AO'));
  assert.deepEqual(s.events, []);
  const market = assess(s, cfg, ds);
  assert.ok(market.cards[0].outlook.some(o => o.forecast));
  const ao = market.cards.find(c => c.id === 'SHFE_AO');
  assert.ok(ao?.outlook.every(o => o.mode === 'hold' && o.forecast === null));
  const journal = new MarketAgent();
  const stored: unknown[] = [];
  journal.restore({ recent: () => [], append: run => stored.push(run) });
  const r = journal.cycle(engine, cfg, ds);
  journal.cycle(engine, cfg, ds);
  assert.equal(stored.length, 1);
  const out = await agentAnswer({ prompt:'پیش‌بینی آلومینا یک ماه آینده' }, r, {});
  assert.match(out.reply, /توقف پیش‌بینی/);
  assert.match(out.model, /تحلیل محلی/);
  for (const term of ['سه‌ماهه', 'سه ماه', '۳‌ماهه', '۳ماهه', '۶۳ جلسه']) {
    const answer = await agentAnswer({ prompt: 'پیش‌بینی ' + term + ' لندن' }, r, {});
    assert.match(answer.reply, /برآورد 63 جلسه/);
  }
  assert.equal(r.persistent, true);
});

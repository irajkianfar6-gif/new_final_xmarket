import type { Hub, QuoteInput } from './hub.ts';

const headers = { Referer: 'https://finance.sina.com.cn', Accept: '*/*' };

export function validDay(day: string, now = Date.now()): boolean {
  const time = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(time) && time <= now && new Date(time).toISOString().slice(0, 10) === day;
}

async function readFeed(url: string) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Sina HTTP ' + response.status);
  return response.text();
}

const symbols = { nf_AL0: 'SHFE_AL', nf_AO0: 'SHFE_AO', hf_AHD: 'LME_3M' } as const;

export function parseSina(text: string, now = Date.now()): QuoteInput[] {
  const quotes: QuoteInput[] = [];
  for (const [, symbol, raw] of text.matchAll(/hq_str_(nf_AL0|nf_AO0|hf_AHD)="([^"]+)"/g)) {
    const fields = raw.split(',');
    const london = symbol === 'hf_AHD';
    const day = fields[london ? 12 : 17]?.trim();
    const clock = fields[london ? 6 : 1]?.trim().replace(/^(\d\d)(\d\d)(\d\d)$/, '$1:$2:$3');
    if (!validDay(day, now + 8 * 3600_000) || !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(clock)) continue;
    const time = Date.parse(day + 'T' + clock + '+08:00');
    if (!Number.isFinite(time) || time > now) continue;
    const price = (index: number) => {
      const v = Number(fields[index]);
      return v > 0 && Number.isFinite(v) ? v : undefined;
    };
    const v = price(london ? 0 : 8);
    if (!v) continue;
    quotes.push({
      id: symbols[symbol as keyof typeof symbols], src: 'SINA', ts: time / 1000, v,
      open: price(london ? 8 : 2), high: price(london ? 4 : 3), low: price(london ? 5 : 4),
      bid: price(london ? 2 : 6), ask: price(london ? 3 : 7), prev: price(london ? 7 : 10),
      cad: 'rt', delayed: true, note: 'Sina Finance · ' + symbol + ' · تأخیری',
    });
  }
  return quotes;
}

export async function pullLondon(hub: Hub) {
  const quote = parseSina(await readFeed('https://hq.sinajs.cn/list=hf_AHD')).find(q => q.id === 'LME_3M');
  if (!quote) throw new Error('Invalid or missing hf_AHD price/time');
  const result = await hub.publish(quote);
  if (!result.ok) throw new Error(result.reason);
  return 'Sina hf_AHD · ' + new Date(Number(quote.ts) * 1000).toISOString();
}

export function parseDaily(text: string): Array<[string, number]> {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  const rows = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(rows)) return [];
  const days = new Map<string, number>();
  for (const row of rows) {
    const value = Number(row?.c);
    if (validDay(row?.d) && Number.isFinite(value) && value > 0) days.set(row.d, value);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).slice(-400);
}

async function backfill(hub: Hub, symbol: 'AL0' | 'AO0') {
  const url = 'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_' + symbol +
    '=/InnerFuturesNewService.getDailyKLine?symbol=' + symbol;
  const points = parseDaily(await readFeed(url));
  const latest = points.pop();
  if (!latest) throw new Error('Missing daily series ' + symbol);
  const id = symbol === 'AO0' ? 'SHFE_AO' : 'SHFE_AL';
  await hub.publishHistory(id, 'SINA:daily', points);
  const result = await hub.publish({
    id, src: 'SINA:daily', v: latest[1], ts: latest[0] + 'T00:00:00Z', cad: 'd',
    note: 'Sina Finance · ' + symbol + ' · daily',
  });
  if (!result.ok) throw new Error(result.reason);
  return id;
}

export async function pullShanghai(hub: Hub, history: boolean) {
  const ticks = async () => {
    const quotes = parseSina(await readFeed('https://hq.sinajs.cn/list=nf_AL0,nf_AO0'));
    const accepted: string[] = [];
    for (const q of quotes) {
      if (q.id !== 'LME_3M' && (await hub.publish(q)).ok) accepted.push(String(q.id));
    }
    return accepted;
  };
  const [intraday, ...daily] = await Promise.allSettled([
    ticks(), ...(history ? [backfill(hub, 'AL0'), backfill(hub, 'AO0')] : []),
  ] as const);
  const live = intraday.status === 'fulfilled' ? intraday.value : [];
  const closes = daily.flatMap(r => r.status === 'fulfilled' ? [r.value] : []);
  const count = new Set([...live, ...closes]).size;
  if (!count) throw new Error('Sina AL0/AO0 · no valid updates');
  return { count, complete: closes.length === 2, msg: 'Sina · intraday ' + live.length + '/2 · daily ' + (history ? closes.length + '/2' : 'cached') };
}

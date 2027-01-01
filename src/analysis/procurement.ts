type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('ورودی نامعتبر است.');
  return value as Fields;
}

function amount(row: Fields, key: string, min = 0, max = 1e9) {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error('مقدار نامعتبر یا ناقص برای ' + key);
  }
  return value;
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function tehranDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// Each offer covers the same output volume. Financing is on prepaid delivered alumina, ACT/360.
export function compareOffers(body: unknown, now = new Date()) {
  const input = fields(body);
  const volume = amount(input, 'volume', 0.01);
  const sell = amount(input, 'sell', 0.01);
  const premium = amount(input, 'premium', -sell);
  const local = amount(input, 'local', 0, 1e14);
  const fx = amount(input, 'irrPerUsd', 1);
  const other = amount(input, 'other');
  const rate = amount(input, 'rate', 0, 1000);
  const shock = amount(input, 'shock', 0, 100);
  const fixed = local / fx + other;
  if (!Array.isArray(input.offers) || !input.offers.length || input.offers.length > 20) {
    throw new Error('بین یک تا بیست پیشنهاد وارد کنید.');
  }
  const calculatedAt = now.toISOString();
  const today = tehranDate(now);
  const names = new Set<string>();
  const rows = input.offers.map(value => {
    const row = fields(value);
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name || name.length > 80 || names.has(name)) throw new Error('نام تأمین‌کنندگان باید مشخص و یکتا باشد.');
    names.add(name);
    const source = typeof row.ref === 'string' ? row.ref.trim() : '';
    if (!source || source.length > 160 || /\b(sim(?:ulated)?|mock|fake|demo|test|estimate|forecast|synthetic)\b|شبیه|آزمایشی|برآورد|پیش.?بینی/i.test(source)) {
      throw new Error('منبع پیشنهاد واقعی و قابل پیگیری لازم است؛ برآورد یا دادهٔ شبیه‌سازی‌شده پیشنهاد فروشنده نیست.');
    }
    const issued = row.issued;
    const expires = row.expires;
    if (!validDate(issued) || !validDate(expires) || issued > expires || issued > today || expires < today) {
      throw new Error('تاریخ پیشنهاد نامعتبر، آینده یا منقضی است.');
    }
    const fob = amount(row, 'fob', 0.01);
    const freight = amount(row, 'freight');
    const alpha = amount(row, 'alpha', 1, 10);
    const days = amount(row, 'days', 0, 3650);
    const landed = fob + freight;
    const factor = alpha * (1 + rate / 100 * days / 360);
    const cost = landed * factor + fixed;
    const margin = sell + premium - cost;
    return {
      name, quote: { name, source, issued, expires, fob, freight, alpha, days, capturedAt: calculatedAt }, landed, tonnes: volume * alpha, finance: landed * (factor - alpha),
      cost, margin, total: margin * volume, breakEven: cost - premium,
      maxFob: (sell + premium - fixed) / factor - freight,
      stressed: margin - sell * shock / 100,
    };
  }).sort((a, b) => b.margin - a.margin);
  return { rows, fixed, spread: rows[0].total - rows[rows.length - 1].total, calculatedAt, source: 'supplier quotations supplied by user' };
}

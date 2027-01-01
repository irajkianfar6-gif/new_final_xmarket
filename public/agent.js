'use strict';

const $ = id => document.getElementById(id);
const number = (x, precision = 2) => Number.isFinite(x)
  ? x.toLocaleString('en-US', { maximumFractionDigits: precision }) : '—';
const local = (x, precision = 2) => Number.isFinite(x)
  ? x.toLocaleString('fa-IR', { maximumFractionDigits: precision }) : '—';
const escapeHtml = x => String(x ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const mono = x => '<bdi dir="ltr">' + escapeHtml(x) + '</bdi>';
const time = x => x && Number.isFinite(Date.parse(x))
  ? new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Tehran' }).format(new Date(x))
  : '—';
const freshness = { EOD: 'روزانه', LIVE: 'لحظه‌ای', LAST: 'آخرین معامله', DLY: 'تأخیری', STALE: 'کهنه', SNAP: 'برش تاریخی', MAN: 'دستی', NA: 'ناموجود' };
const modes = { hold: 'متوقف', watch: 'احتیاط', model: 'دارای شواهد آزمون' };
const headlines = { westmetall: 'Westmetall · لندن', sina_lme: 'Sina · لندن', shfe: 'Sina / Eastmoney · شانگهای', ecb: 'ECB · نرخ ارز', http: 'API سفارشی', csv: 'ورود فایل' };

let report;
let selected = 'LME_CASH';
let busy = false;
let translatingAll = false;
const articleCache = {};
const AGENT_TRANS_KEY = 'alxAgentTrans.v1';

function loadTransCache() {
  try {
    const c = JSON.parse(localStorage.getItem(AGENT_TRANS_KEY) || '{}');
    return c && typeof c === 'object' ? c : {};
  } catch { return {}; }
}
function saveTransCache(c) {
  try {
    const keys = Object.keys(c);
    if (keys.length > 120) keys.slice(0, keys.length - 120).forEach(k => delete c[k]);
    localStorage.setItem(AGENT_TRANS_KEY, JSON.stringify(c));
  } catch { /* storage full or blocked */ }
}
const friendlyAiError = raw => {
  const s = String(raw || 'خطای نامشخص');
  if (/ALX_FREEAI_KEY is not set/i.test(s)) {
    return 'کلید هوش مصنوعی روی سرور فعال نیست. کلید ALX_FREEAI_KEY یا ALX_NOVITA_KEY را در Settings → Project settings → Secrets ذخیره کنید.';
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(s)) {
    return 'ارتباط با سرور برقرار نشد. اتصال شبکه را بررسی کنید.';
  }
  return s;
};
const articleSourceLabels = { firecrawl: 'Firecrawl', tavily: 'Tavily', direct: 'دریافت مستقیم از منبع', none: '—' };

function renderEventArticle(card, data) {
  const body = card.querySelector('.event-body');
  const trans = card.querySelector('.event-trans');
  if (!body || !trans) return;
  body.hidden = false;
  body.innerHTML = '';
  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = 'متن کامل خبر · ' + (articleSourceLabels[data.source] || '—') + ' · ' +
    (data.chars || String(data.text || '').length) + ' نویسه' + (data.truncated ? ' · کوتاه‌شده' : '') +
    (data.title ? ' · ' + data.title : '');
  body.appendChild(meta);
  const txt = document.createElement('div');
  txt.className = 'event-text';
  txt.textContent = String(data.text || '');
  body.appendChild(txt);
  if (data.translation) {
    trans.hidden = false;
    trans.innerHTML = '';
    const tmeta = document.createElement('span');
    tmeta.className = 'meta';
    tmeta.textContent = 'ترجمهٔ فارسی متن کامل · ' + (data.model || 'دستیار هوشمند') + (data.provider ? ' · ' + data.provider : '');
    trans.appendChild(tmeta);
    const ttxt = document.createElement('div');
    ttxt.className = 'event-text';
    ttxt.textContent = String(data.translation);
    trans.appendChild(ttxt);
  } else {
    trans.hidden = true;
    trans.innerHTML = '';
  }
}

function findEventCard(url, title) {
  const cards = $('event-list') ? $('event-list').querySelectorAll('.event') : [];
  for (const card of cards) {
    if (url && card.getAttribute('data-event-url') === url) return card;
    if (!url && title && card.getAttribute('data-event-title') === title) return card;
  }
  return null;
}

async function loadEventArticle(card, translate, btn) {
  const title = card.getAttribute('data-event-title') || '';
  const url = card.getAttribute('data-event-url') || '';
  const body = card.querySelector('.event-body');
  if (!url || !body) return;
  const cached = articleCache[url];
  if (cached && (!translate || cached.translation)) { renderEventArticle(card, cached); return; }
  if (btn.classList.contains('busy')) return;
  btn.classList.add('busy');
  btn.disabled = true;
  const oldText = btn.textContent;
  btn.textContent = translate ? 'در حال ترجمه…' : 'در حال دریافت…';
  body.hidden = false;
  body.innerHTML = '<span class="meta">' + (translate ? 'در حال استخراج متن کامل و ترجمهٔ فارسی…' : 'در حال استخراج متن کامل خبر…') + '</span>';
  try {
    const response = await fetch('/api/news/article', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, title, translate: !!translate }),
      signal: AbortSignal.timeout(90000),
    });
    const data = await response.json().catch(() => null);
    if (!data) throw new Error('پاسخ نامعتبر از سرور (HTTP ' + response.status + ')');
    if (!response.ok) throw new Error(data.error || data.detail || ('HTTP ' + response.status));
    const merged = cached ? { ...cached, ...data } : data;
    articleCache[url] = merged;
    const live = findEventCard(url, title) || card;
    renderEventArticle(live, merged);
  } catch (error) {
    const live = findEventCard(url, title) || card;
    const targetBody = live.querySelector('.event-body') || body;
    targetBody.hidden = false;
    targetBody.innerHTML = '';
    const err = document.createElement('div');
    err.className = 'event-error';
    err.textContent = friendlyAiError(error && error.message ? error.message : String(error));
    targetBody.appendChild(err);
  } finally {
    btn.classList.remove('busy');
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

function applyTitleTrans(card, text) {
  let el = card.querySelector('.event-title-trans');
  if (!el) {
    el = document.createElement('div');
    el.className = 'event-title-trans';
    const b = card.querySelector('b');
    if (b && b.parentNode === card) card.insertBefore(el, b.nextSibling);
    else card.appendChild(el);
  }
  el.textContent = text;
}

async function translateAllEvents(btn) {
  if (translatingAll) return;
  const list = $('event-list');
  if (!list) return;
  const cards = [...list.querySelectorAll('.event')];
  if (!cards.length) return;
  const status = $('translate-status');
  const cache = loadTransCache();
  const pendingCards = cards.filter(card => {
    const title = card.getAttribute('data-event-title') || '';
    return title && !cache[title];
  });
  cards.forEach(card => {
    const title = card.getAttribute('data-event-title') || '';
    if (title && cache[title]) applyTitleTrans(card, cache[title]);
  });
  if (!pendingCards.length) {
    status.textContent = 'همهٔ خبرها ترجمه شده‌اند.';
    return;
  }
  translatingAll = true;
  btn.disabled = true;
  let idx = 0, ok = 0, failed = 0, lastErr = '', stop = false;
  for (const card of pendingCards) {
    if (stop) break;
    const title = card.getAttribute('data-event-title') || '';
    const src = card.getAttribute('data-event-src') || '';
    idx++;
    status.textContent = 'در حال ترجمهٔ ' + idx + ' از ' + pendingCards.length + '…';
    let translated = '';
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 900));
      try {
        const response = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ task: 'translate', news: [{ title, src }] }),
          signal: AbortSignal.timeout(30000),
        });
        const data = await response.json().catch(() => null);
        if (!data) throw new Error('پاسخ نامعتبر از سرور (HTTP ' + response.status + ')');
        if (!response.ok || !data.ok) throw new Error(data.error || ('HTTP ' + response.status));
        const reply = String(data.reply || '').trim();
        if (!reply) throw new Error('پاسخی دریافت نشد.');
        translated = reply;
        break;
      } catch (error) {
        lastError = error;
        if (/ALX_FREEAI_KEY is not set/.test(String(error && error.message ? error.message : error))) break;
      }
    }
    if (translated) {
      cache[title] = translated;
      saveTransCache(cache);
      const live = findEventCard('', title) || card;
      applyTitleTrans(live, translated);
      ok++;
    } else {
      failed++;
      lastErr = friendlyAiError(lastError && lastError.message ? lastError.message : String(lastError));
      if (/ALX_FREEAI_KEY is not set|کلید هوش مصنوعی/.test(String(lastError && lastError.message ? lastError.message : lastError))) stop = true;
    }
  }
  status.textContent = failed ? ('ترجمهٔ ' + ok + ' خبر انجام شد؛ ' + failed + ' ناموفق: ' + lastErr) : 'ترجمهٔ ' + ok + ' خبر انجام شد.';
  btn.disabled = false;
  translatingAll = false;
}

function table(headers, rows) {
  return '<table><thead><tr>' + headers.map(h => '<th scope="col">' + escapeHtml(h) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('') +
    '</tbody></table>';
}

function chart(card, forecast) {
  const plot = $('plot');
  const points = card?.series.slice(-70) || [];
  if (points.length < 2) {
    plot.innerHTML = '<div class="empty">تاریخچهٔ کافی برای نمودار موجود نیست.</div>';
    $('plot-legend').textContent = '';
    return;
  }
  const values = points.map(p => p.v);
  if (forecast) values.push(forecast.p10, forecast.p90);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo || Math.abs(hi) || 1) * .12;
  const min = lo - pad;
  const max = hi + pad;
  const top = 15, bottom = 226, right = 608, left = 16;
  const end = forecast ? right - 125 : right;
  const x = i => left + (end - left) * i / (points.length - 1);
  const y = v => bottom - (v - min) / (max - min) * (bottom - top);
  const path = points.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ');
  const last = points.at(-1);
  const grid = Array.from({ length: 5 }, (_, i) => {
    const v = min + (max - min) * i / 4;
    return '<line x1="' + left + '" x2="' + right + '" y1="' + y(v) + '" y2="' + y(v) +
      '" stroke="var(--grid)"/><text x="620" y="' + (y(v) + 4) + '">' + number(v) + '</text>';
  }).join('');
  const fan = !forecast ? '' : '<path d="M' + end + ' ' + y(last.v) + ' L' + right + ' ' +
    y(forecast.p10) + ' V' + y(forecast.p90) + ' Z" fill="var(--accent)" opacity=".23"/>' +
    '<path d="M' + end + ' ' + y(last.v) + ' L' + right + ' ' + y(forecast.p50) +
    '" stroke="var(--accent)" stroke-width="2" stroke-dasharray="6 5"/>';
  plot.setAttribute('aria-label', 'تاریخچهٔ ' + card.label + (forecast ? ' همراه با بازهٔ پیش‌بینی' : ''));
  plot.innerHTML = '<svg viewBox="0 0 680 267" aria-hidden="true"><defs><linearGradient id="area" x2="0" y2="1" gradientUnits="objectBoundingBox">' +
    '<stop stop-color="var(--accent)" stop-opacity=".25"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>' +
    '<g fill="var(--muted)" font-size="13" font-family="Vazirmatn">' + grid +
    '<text x="' + left + '" y="252">' + escapeHtml(points[0].date) + '</text>' +
    '<text x="' + end + '" y="252" text-anchor="end">' + escapeHtml(last.date) + '</text>' +
    (forecast ? '<text x="' + right + '" y="252" text-anchor="end">+' + forecast.h + ' جلسه</text>' : '') +
    '</g><path d="' + path + ' L' + end + ' ' + bottom + ' H' + left + ' Z" fill="url(#area)"/>' +
    '<path d="' + path + '" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>' +
    fan + '<circle cx="' + end + '" cy="' + y(last.v) + '" r="4" fill="var(--accent)"/></svg>';
  $('plot-legend').innerHTML = '<span>تاریخچهٔ روزانه</span>' + (forecast ? '<span class="band">بازهٔ P10–P90</span>' : '');
}

function renderMarkets() {
  const h = Number($('horizon').value);
  const cards = report.cards;
  const card = cards.find(c => c.id === selected) || cards[0];
  const quote = card.value;
  const button = (c, extra) =>
    '<button type="button" data-id="' + escapeHtml(c.id) + '" aria-pressed="' + (selected === c.id) + '"' +
    (extra ? ' class="tick">' + extra : '>' + escapeHtml(c.id)) + '</button>';
  $('market').innerHTML = cards.map(c => {
    const change = c.stats?.d5;
    return button(c, '<span class="tick-name">' + escapeHtml(c.label) + '</span><span class="value">' + mono(number(c.value?.v)) +
      '</span><small>' + mono(c.value?.unit) + ' · <span class="' + (change >= 0 ? 'up' : 'down') + '">' +
      (Number.isFinite(change) ? mono((change > 0 ? '+' : '') + number(change) + '%') : '—') + '</span> <span>۵ جلسه</span></small>');
  }).join('');
  $('market-select').innerHTML = cards.map(c => button(c)).join('');
  $('chart-title').textContent = 'مسیر قیمت ' + card.label;
  $('quote-line').innerHTML = '<b>' + mono(number(quote?.v)) + '</b> ' + mono(quote?.unit) + ' <small>' +
    (quote ? mono(quote.src) + ' · ' + escapeHtml(freshness[quote.fresh] || quote.fresh) + ' · ' + escapeHtml(time(quote.ts)) : 'فاقد قیمت معتبر') +
    (card.block ? ' · ' + escapeHtml(card.block) : '') + '</small>';
  chart(card, card.outlook.find(o => o.h === h)?.forecast);
  $('outlooks').innerHTML = table(['شاخص', 'صدک ۱۰ / میانه / صدک ۹۰', 'احتمال رشد', 'آزمون تاریخی', 'بازبینی'], cards.map(c => {
    const o = c.outlook.find(x => x.h === h);
    const f = o?.forecast, t = o?.test, r = o?.record;
    const state = o?.mode || 'hold';
    return [
      '<b>' + escapeHtml(c.label) + '</b><small>' + mono(c.id) + '</small>',
      f ? mono([f.p10, f.p50, f.p90].map(x => number(x)).join(' / ')) + ' ' + mono(f.unit) +
        '<small>مبدأ ' + mono(f.origin) + ' · مبنا ' + mono(number(f.spot)) + '</small>' : '—',
      f ? mono(number(f.probUp * 100, 1) + '%') : '—',
      t?.n ? '<small>' + local(t.n) + ' آزمون · پوشش ' + local(t.coverage80, 1) + '٪</small>' +
        '<small>خطا ' + local(t.mape, 1) + '٪ · ثبات ' + local(t.mapeRW, 1) + '٪</small>' +
        (r?.n ? '<small>ثبت عملیاتی · ' + local(r.n) + ' نتیجه · پوشش ' + local(r.coverage, 1) + '٪</small>' : '') : 'شواهد ناکافی',
      '<span class="tag ' + state + '">' + modes[state] + '</span><small>' + escapeHtml(o?.block || o?.reasons.join('، ') || '') +
        '</small>' + (o?.stress ? '<small>تکرار جهش هم‌زمان · ' + mono(number(o.stress.price)) + '</small>' : ''),
    ];
  }));
}

function render() {
  const r = report;
  renderMarkets();
  $('updated').textContent = 'آخرین ارزیابی · ' + time(r.generatedAt) + ' تهران';
  $('runtime').textContent = r.persistent ? 'دوره‌ای · دفتر پایدار' : r.runtime === 'worker' ? 'هنگام درخواست · حافظهٔ موقت' : 'دوره‌ای · حافظهٔ موقت';
  $('action').textContent = r.run.action;
  $('steps').innerHTML = r.tasks.map(t => '<li><b>' + escapeHtml(t.title) + '</b><small>' + escapeHtml(t.detail) + '</small></li>').join('');
  $('signals').innerHTML = r.signals.map(s => '<article><h3>' + escapeHtml(s.label) + '</h3><b>' +
    mono(number(s.value?.v)) + '</b> ' + mono(s.unit) + '<small> · ' +
    escapeHtml(s.value ? (freshness[s.value.fresh] || s.value.fresh) + ' · ' + s.value.ts.slice(0,10)
      : s.missing.map(x => x.id).join('، ') || 'ناموجود') + '</small></article>').join('');
  const c = r.contract;
  $('contract').innerHTML = '<p><b>مبنای مرجع قرارداد</b> · فروش ' + mono(c.sellRef + ' / ' + c.qp.sell) +
    ' · خرید ' + mono(c.buyRef) + (c.proxy ? ' <span class="tag watch">جانشین FOB</span>' : '') + '</p>' +
    '<p>فروش برآوردی ' + mono(number(c.sell)) + ' · حاشیهٔ تبدیل ' + mono(number(c.gross)) +
    ' · پس از هزینه‌ها ' + mono(number(c.net)) + ' <small dir="ltr">USD/t Al</small></p>' +
    (c.gaps.length ? '<small>' + escapeHtml(c.gaps.join('، ')) + '</small>' : '') +
    '<p><small>' + escapeHtml(c.inputs.map(x => x.id + ' / ' + x.src + ' / ' + x.ts.slice(0,10)).join(' · ')) + '</small></p>';
  const london = r.cards.find(x => x.id === c.sellRef);
  $('use-market').disabled = !Number.isFinite(c.sell) || !london || !!london.block;
  const events = r.events.slice(0, 9);
  $('event-list').innerHTML = events.length ? events.map(e => {
    let link = '';
    let url = '';
    try {
      const target = new URL(e.url);
      if (['https:', 'http:'].includes(target.protocol)) {
        url = target.href;
        link = '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">منبع اصلی</a>';
      }
    } catch { /* no news URL */ }
    const anomalies = e.anomalies.slice(0, 3).map(a => a.id + ' z=' + number(a.z, 1)).join(' · ');
    const actions = '<div class="event-actions">' + link +
      (url ? '<button type="button" data-event-act="article">متن کامل</button>' +
             '<button type="button" data-event-act="translate">ترجمه متن کامل</button>' : '') +
      '</div>';
    return '<article class="event" data-event-url="' + escapeHtml(url) + '" data-event-title="' + escapeHtml(String(e.title || '')) +
      '" data-event-src="' + escapeHtml(String(e.src || '')) + '"><small>' + mono(e.date) + ' · ' + escapeHtml(e.src) +
      ' · نیازمند تأیید</small><b>' + escapeHtml(e.title) + '</b><small>' + escapeHtml(e.categories.join('، ')) + '</small>' +
      actions + '<div class="event-body" hidden></div><div class="event-trans" hidden></div>' +
      (anomalies ? '<p><small>هم‌زمانی با ' + mono(anomalies) + '</small></p>' : '') + '</article>';
  }).join('') : '<p class="muted">خبر طبقه‌بندی‌شدهٔ اخیر در دسترس نیست.</p>';
  const transCache = loadTransCache();
  for (const card of $('event-list').querySelectorAll('.event')) {
    const title = card.getAttribute('data-event-title') || '';
    const url = card.getAttribute('data-event-url') || '';
    if (title && transCache[title]) applyTitleTrans(card, transCache[title]);
    if (url && articleCache[url]) renderEventArticle(card, articleCache[url]);
  }
  $('runs').innerHTML = r.runs.slice(0, 8).map(run => '<li>' + escapeHtml(run.action) +
    '<br><small>' + escapeHtml(time(run.at)) + (run.blocked.length ? ' · توقف ' + mono(run.blocked.join(', ')) : '') + '</small></li>').join('');
  $('feeds').innerHTML = Object.entries(headlines).map(([id, label]) => {
    const a = r.adapters?.[id];
    return '<li>' + escapeHtml(label) + ' <span class="tag ' + (a?.state === 'ok' ? '' : 'hold') + '">' +
      escapeHtml(({ ok: 'متصل', err: 'خطا', off: 'غیرفعال', idle: 'در انتظار' })[a?.state] || 'ناموجود') + '</span><br><small>' +
      escapeHtml(time(a?.last)) + ' · ' + escapeHtml(a?.msg || '') + '</small></li>';
  }).join('');
  $('export').disabled = false;
}

async function refresh() {
  if (busy) return;
  busy = true;
  $('refresh').disabled = true;
  $('error').hidden = true;
  try {
    const response = await fetch('/api/agent/state', { cache:'no-store', signal:AbortSignal.timeout(35000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    report = await response.json();
    render();
  } catch {
    $('error').hidden = false;
    $('error').textContent = report ? 'به‌روزرسانی ناموفق بود. داده‌های نمایش‌داده‌شده مربوط به ارزیابی قبلی است.' :
      'گزارش عامل دریافت نشد. وضعیت سرویس تحلیل را بررسی و دوباره تلاش کنید.';
  } finally {
    $('refresh').disabled = false;
    busy = false;
  }
}

for (const id of ['market', 'market-select']) {
  $(id).addEventListener('click', event => {
    const button = event.target.closest('button[data-id]');
    if (!button || !report) return;
    selected = button.dataset.id;
    renderMarkets();
    [...$(id).querySelectorAll('button')].find(b => b.dataset.id === selected)?.focus({ preventScroll:true });
  });
}
$('horizon').addEventListener('change', () => { if (report) renderMarkets(); });
$('refresh').addEventListener('click', refresh);
$('event-list').addEventListener('click', event => {
  const btn = event.target.closest('button[data-event-act]');
  if (!btn) return;
  const card = btn.closest('.event');
  if (!card) return;
  const act = btn.getAttribute('data-event-act');
  if (act === 'article') loadEventArticle(card, false, btn);
  else if (act === 'translate') loadEventArticle(card, true, btn);
});
$('translate-all').addEventListener('click', () => translateAllEvents($('translate-all')));
$('export').disabled = true;
$('export').addEventListener('click', () => {
  if (!report) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type:'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'alx-agent-' + report.generatedAt.slice(0,10) + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

const tehranDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Tehran' }).format(new Date());
async function refreshFob() {
  const feed = $('fob-feed');
  $('refresh-fob').disabled = true;
  feed.textContent = 'در حال دریافت قیمت…';
  try {
    const response = await fetch('/api/snapshot', {cache:'no-store', signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error();
    const quotes = Object.values((await response.json()).AO_FOB_CN || {})
      .filter(q => /^(CSV|MANUAL|HTTP)(:|$)/i.test(q.src) && Number.isFinite(q.v) && q.v > 0 && Date.parse(q.ts) <= Date.now())
      .sort((a,b) => Date.parse(b.ts) - Date.parse(a.ts));
    feed.innerHTML = quotes.map(q => '<p><strong>' + mono(number(q.v) + ' USD/t') + '</strong> · ' +
      escapeHtml(q.src) + ' · ' + time(q.ts) + ' تهران · ' +
      (Date.now() - Date.parse(q.ts) > 86400000 ? 'قدیمی‌تر از ۲۴ ساعت؛ نیاز به استعلام مجدد' : 'ثبت‌شده در ۲۴ ساعت گذشته') + '</p>').join('') ||
      'قیمت مستقیم در دسترس نیست. پیشنهاد معتبر تأمین‌کننده را در فرم زیر وارد کنید.';
  } catch {
    feed.textContent = 'ارتباط با درگاه قیمت برقرار نشد. قیمت را از تأمین‌کننده استعلام کنید.';
  } finally { $('refresh-fob').disabled = false; }
}
$('refresh-fob').onclick = refreshFob;
refreshFob();
let offerDay = tehranDay();
setInterval(() => {
  if (offerDay !== tehranDay()) {
    offerDay = tehranDay();
    clearDecision();
  }
  if (!document.hidden && !$('refresh-fob').disabled) refreshFob();
}, 60000);

let revision = 0;
function clearDecision() {
  revision++;
  $('decision').textContent = '';
  $('offer-result').textContent = '';
  $('offer-error').hidden = true;
}
const fields = [
  ['target', 'حاشیهٔ هدف (USD/t Al)', '', 0],
  ['volume', 'حجم محصول (تن)', '', .01], ['sell', 'مرجع فروش (USD/t Al)', '', .01],
  ['premium', 'پریمیوم فروش (USD/t Al)', '', -1e9], ['local', 'هزینه‌های ایران (IRR/t Al)', '', 0],
  ['irrPerUsd', 'نرخ تسعیر (IRR/USD)', '', 1], ['other', 'سایر هزینه‌ها (USD/t Al)', '', 0],
  ['rate', 'نرخ سالانهٔ مالی (%)', '', 0], ['shock', 'افت فرضی لندن (%)', '', 0],
];
const offerFields = [
  ['name', 'تأمین‌کننده', '', null], ['fob', 'قیمت FOB (USD/t AO)', '', .01],
  ['freight', 'هزینهٔ تحویل (USD/t AO)', '', 0], ['alpha', 'مصرف آلومینا (t/t Al)', '', 1],
  ['days', 'دورهٔ مالی (روز)', '', 0],
];
function inputs(spec) {
  return spec.map(([key, label, value, min]) => '<label>' + label + '<input name="' + key + '" required ' +
    (min == null ? 'type="text" maxlength="80"' : 'type="number" step="any" min="' + min + '"') + ' value="' + value + '"></label>').join('');
}
$('assumptions').innerHTML = inputs(fields);
$('use-market').disabled = true;
$('use-market').addEventListener('click', () => {
  if (Number.isFinite(report?.contract.sell)) {
    $('offer-form').elements.sell.value = report.contract.sell.toFixed(2);
    clearDecision();
  }
});
function offer(focus) {
  const row = document.createElement('div');
  row.className = 'supplier';
  clearDecision();
  row.innerHTML = inputs(offerFields) + inputs([['ref','شماره یا منبع پیشنهاد','',null]]) +
    '<label>تاریخ پیشنهاد<input required name="issued" type="date"></label><label>اعتبار تا<input required name="expires" type="date"></label><button type="button" class="remove">حذف پیشنهاد</button>';
  row.querySelector('.remove').addEventListener('click', () => {
    if ($('suppliers').children.length > 1) row.remove();
    clearDecision();
    $('add-offer').disabled = false;
    $('add-offer').focus();
  });
  $('suppliers').append(row);
  if ($('suppliers').children.length >= 20) $('add-offer').disabled = true;
  if (focus) row.querySelector('input').focus();
}
offer(false);
$('add-offer').addEventListener('click', () => offer(true));

$('offer-form').addEventListener('input', clearDecision);
let marketSell = false;
$('use-market').addEventListener('click', () => { marketSell = true; });
$('offer-form').elements.sell.addEventListener('input', () => { marketSell = false; });
$('offer-form').addEventListener('submit', async event => {
  event.preventDefault();
  const read = el => Object.fromEntries([...el.querySelectorAll('input')].map(input =>
    [input.name, input.type === 'number' ? input.valueAsNumber : input.value]));
  const body = { ...read($('assumptions')), offers: [...$('suppliers').children].map(read) };
  clearDecision();
  const version = revision;
  const today = tehranDay();
  const invalid = body.offers.find(o => !o.ref.trim() || /\b(sim(?:ulated)?|mock|fake|demo|test|estimate|forecast|synthetic)\b|شبیه|آزمایشی|برآورد|پیش.?بینی/i.test(o.ref) || !/^\d{4}-\d{2}-\d{2}$/.test(o.issued) || !/^\d{4}-\d{2}-\d{2}$/.test(o.expires) || o.issued > o.expires || o.issued > today || o.expires < today);
  if (invalid) {
    $('offer-error').hidden = false;
    $('offer-error').textContent = invalid.name + ' · منبع پیشنهاد را وارد کنید و تاریخ صدور و اعتبار را بررسی کنید. پیشنهاد آینده یا منقضی قابل مقایسه نیست.';
    return;
  }
  const submit = event.submitter;
  submit.disabled = true;
  $('offer-error').hidden = true;
  try {
    const response = await fetch('/api/agent/offers', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal:AbortSignal.timeout(15000) });
    const data = await response.json();
    if (version !== revision) return;
    if (!response.ok) throw new Error(data.detail || 'پیشنهادها پردازش نشدند.');
    if (!Array.isArray(data.rows) || !data.rows.length) throw new Error('پاسخ محاسبهٔ پیشنهادها ناقص است.');
    if (!Number.isFinite(Date.parse(data.calculatedAt)) || data.rows.some(({ quote }) =>
      !quote?.source || !quote.issued || !quote.expires || !Number.isFinite(Date.parse(quote.capturedAt)))) {
      throw new Error('اطلاعات ثبت پیشنهادها در پاسخ سرور ناقص است.');
    }
    const best = data.rows[0];
    const quote = best.quote;
    const factor = quote.alpha * (1 + body.rate / 100 * quote.days / 360);
    const ceiling = best.maxFob - body.target / factor;
    const status = best.margin < body.target ? 'حاشیه کمتر از هدف است؛ قیمت خرید یا فروش را بازبینی کنید.' :
      best.stressed < body.target ? 'حاشیه به هدف می‌رسد، اما با افت فرضی لندن از هدف کمتر می‌شود.' : 'حاشیه در هر دو حالت به هدف می‌رسد.';
    const metrics = [['حاشیه هر تن آلومینیوم', best.margin], ['حاشیه کل (دلار)', best.total],
      ['حاشیه پس از افت لندن', best.stressed], ['بهای خرید و حمل هر تن آلومینا', best.landed],
      ['سقف FOB برای هدف', ceiling > 0 ? Math.floor(ceiling * 100) / 100 : null],
      ['حداقل مرجع فروش برای هدف', Math.ceil((best.breakEven + body.target) * 100) / 100]];
    $('decision').innerHTML = '<div class="contract"><h3>بیشترین حاشیه: ' + escapeHtml(best.name) + '</h3><p>' + status + '</p>' +
      '<p>پیشنهاد تأمین‌کننده · ' + escapeHtml(best.quote.source) + ' · صادرشده ' + mono(best.quote.issued) + ' · معتبر تا ' + mono(best.quote.expires) + ' · ثبت محاسبه ' + time(data.calculatedAt) + ' تهران · فروش: ' +
      (marketSell ? 'برآورد بازار هنگام انتخاب' : 'ورودی کاربر') + ' · دلار بر تن مگر در حاشیه کل</p>' +
      '<div class="signal-grid">' + metrics.map(([label,value]) => '<article>' + label + '<br><strong>' + (value === null ? 'ناممکن با قیمت مثبت' : mono(number(value))) + '</strong></article>').join('') + '</div></div>';
    $('decision').scrollIntoView({block:'nearest'});
    $('offer-result').innerHTML = table(
      ['تأمین‌کننده', 'آلومینای مورد نیاز (تن)', 'هزینهٔ تبدیل (USD/t Al)', 'حاشیه (USD/t Al)', 'حاشیه کل (USD)', 'فروش سربه‌سر (USD/t Al)', 'سقف FOB (USD/t AO)', 'حاشیه با شوک (USD/t Al)'],
      data.rows.map(r => [escapeHtml(r.name) + '<small>' + escapeHtml(r.quote.source) + ' · ' + mono(r.quote.issued) + ' تا ' + mono(r.quote.expires) + ' · ثبت ' + time(r.quote.capturedAt) + '</small>', ...['tonnes','cost','margin','total','breakEven','maxFob','stressed'].map(k => mono(number(r[k])))]));
  } catch(error) {
    if (version !== revision) return;
    $('offer-error').hidden = false;
    $('offer-error').textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

function theme(value) {
  document.documentElement.dataset.theme = value;
  $('theme').textContent = value === 'light' ? 'پوستهٔ تیره' : 'پوستهٔ روشن';
}
try { theme(localStorage.getItem('alxAgentTheme') === 'light' ? 'light' : 'dark'); } catch { theme('dark'); }
$('theme').addEventListener('click', () => {
  const value = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  theme(value);
  try { localStorage.setItem('alxAgentTheme', value); } catch { /* theme stays in this tab */ }
});
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 60000);

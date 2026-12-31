/* ALX Insight Engine — dashboard tab «تحلیل و چشم‌انداز».
   Additive: reads /api/analysis/* from the Gateway (same origin or the configured gateway URL), listens for the
   WS message type "analysis" via window.ALX_ANALYSIS_ON (hooked in the dashboard), renders with plain SVG +
   the cytoscape build already served at /vendor/cytoscape.min.js. No numbers are computed here except the
   what-if margin, which is recomputed server-side by /api/analysis/trader-margin. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const H = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f = (v, d = 1) => (typeof v === 'number' && isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
  const tag = (t) => (t ? `<small class="ax-tag">${H(t.id)} · ${H(String(t.ts).slice(0, 10))} · ${H(t.src)} · <b class="st st-${H(t.fresh)}">${H(t.fresh)}</b></small>` : '');
  const base = () => {
    try {
      const cfg = JSON.parse(localStorage.getItem('alx.cfg.v2') || '{}');
      if (cfg.gwUrl && /^wss?:/.test(cfg.gwUrl) && !/^https?:$/.test(location.protocol)) return cfg.gwUrl.replace(/^ws/, 'http').replace(/\/ws.*$/, '');
    } catch (e) { /* default */ }
    return /^https?:$/.test(location.protocol) ? '' : 'http://127.0.0.1:8765';
  };
  const api = (p) => fetch(base() + p, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
  let S = null;
  let cy = null;

  const CSS = `#insight .ax-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px}
  #insight .ax-card{border:1px solid rgba(127,131,140,.35);border-radius:12px;padding:10px 12px;background:rgba(127,131,140,.06)}
  #insight .ax-card h4{margin:0 0 8px;font-size:13px} #insight table{width:100%;border-collapse:collapse;font-size:12px}
  #insight td,#insight th{border-bottom:1px solid rgba(127,131,140,.2);padding:3px 4px;text-align:right} #insight .num{direction:ltr;text-align:left;font-variant-numeric:tabular-nums}
  #insight .ax-tag{opacity:.75;font-size:10px;direction:ltr;display:inline-block} #insight .pos{color:#2e9d6b} #insight .neg{color:#d0573c}
  #insight .ax-hm td{color:#000;text-align:center;font-size:11px} #insight .ax-warn{color:#e0a020} #insight input{width:90px}
  #insight .ax-cy{height:430px;border:1px solid rgba(127,131,140,.3);border-radius:10px} #insight .ax-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px}`;

  function heat(z) {
    if (typeof z !== 'number' || !isFinite(z)) return '#ccc';
    const c = Math.max(-3, Math.min(3, z)) / 3;
    return c >= 0 ? `rgba(46,157,107,${0.15 + 0.7 * c})` : `rgba(208,87,60,${0.15 + 0.7 * -c})`;
  }

  function summary() {
    const lme = S.regimes.map((r) => `<tr><td>${H(r.segment)}</td><td><b>${H(r.label)}</b></td><td>${H(r.confidence)}</td><td><small>${H(r.evidence.join('؛ '))}</small></td></tr>`).join('');
    const f21 = S.forecasts.find((x) => x.id === S.trader.sellRef && x.h === 21);
    return `<div class="ax-card"><h4>خلاصهٔ مدیریتی <small>${H(S.asOf.slice(0, 16))}Z</small></h4>
      <table>${lme}</table>
      <p>دیدگاه یک‌ماههٔ ${H(S.trader.sellRef)}: <b>${S.votes.net > 0.15 ? 'متمایل به صعود' : S.votes.net < -0.15 ? 'متمایل به نزول' : 'خنثی'}</b> (امتیاز ${f(S.votes.net, 2)})
      ${S.votes.conflict ? '<span class="ax-warn">⚠️ تعارض سیگنال‌ها</span>' : ''}</p>
      ${f21 ? `<p>P10/P50/P90 یک‌ماهه: <span class="num">${f(f21.p10, 0)} / ${f(f21.p50, 0)} / ${f(f21.p90, 0)}</span> · اعتماد <b>${H(f21.confidence.level)}</b> <small>${H(f21.confidence.reasons.join('؛ '))}</small></p>` : ''}
      <p>اسپرد تبدیل ناخالص: <b class="num ${S.trader.grossSpread >= 0 ? 'pos' : 'neg'}">${f(S.trader.grossSpread, 0)}</b> USD/t ${S.trader.partial.length ? '<span class="ax-warn">(جزئی)</span>' : ''}</p>
      <p><a href="${base()}/api/analysis/report?lang=fa&format=html" target="_blank" rel="noopener">گزارش کامل فارسی (HTML)</a> · <a href="${base()}/api/analysis/report?lang=fa&format=md" target="_blank" rel="noopener">Markdown</a></p></div>`;
  }

  function health() {
    const bad = S.dataHealth.filter((d) => !['LIVE', 'EOD', 'LAST'].includes(d.fresh) || d.div);
    const cnt = {}; S.dataHealth.forEach((d) => { cnt[d.fresh] = (cnt[d.fresh] || 0) + 1; });
    return `<div class="ax-card"><h4>سلامت داده</h4><p>${Object.entries(cnt).map(([k, v]) => `<b class="st st-${H(k)}">${H(k)}</b> ${v}`).join(' · ')}</p>
      <table><tr><th>شاخص</th><th>تازگی</th><th>تاریخ</th><th>منبع</th></tr>${bad.slice(0, 30).map((d) => `<tr><td>${H(d.id)}</td><td>${H(d.fresh)}${d.div ? ' · DIV' : ''}</td><td class="num">${H((d.ts || '—').slice(0, 10))}</td><td>${H(d.src || '—')}</td></tr>`).join('')}</table></div>`;
  }

  function heatmap() {
    const rows = [
      ...Object.entries(S.base).filter(([, b]) => b.stats).map(([id, b]) => ({ id, st: b.stats, v: b.value })),
      ...S.signals.filter((x) => x.stats && x.value).map((x) => ({ id: x.id, st: x.stats, v: x.value })),
    ];
    return `<div class="ax-card" style="grid-column:1/-1"><h4>نقشهٔ حرارتی سیگنال‌ها (z-score و صدک یک‌ساله)</h4><div style="overflow:auto;max-height:420px"><table class="ax-hm">
      <tr><th>شاخص</th><th>مقدار</th><th>Δ5</th><th>Δ21</th><th>z60</th><th>z250</th><th>صدک</th><th>رژیم</th></tr>
      ${rows.map((r) => `<tr><td style="text-align:right;color:inherit">${H(r.id)}</td><td class="num" style="color:inherit">${f(r.v.v, Math.abs(r.v.v) < 10 ? 3 : 0)} ${tag(r.v)}</td><td class="num" style="color:inherit">${f(r.st.d5, 2)}</td><td class="num" style="color:inherit">${f(r.st.d21, 2)}</td>
      <td style="background:${heat(r.st.z60)}">${f(r.st.z60, 2)}</td><td style="background:${heat(r.st.z250)}">${f(r.st.z250, 2)}</td><td style="background:${heat(r.st.pct1y === null ? NaN : (r.st.pct1y - 50) / 16.7)}">${f(r.st.pct1y, 0)}</td><td style="color:inherit">${H(r.st.regime)}${r.st.breakFlag ? ' ⚠️' : ''}</td></tr>`).join('')}
    </table></div></div>`;
  }

  function attribution() {
    return S.attribution.filter((a) => a.factors.length).map((a) => {
      const sc = a.units === 'log-return' ? 100 : 1;
      const items = [...a.factors.map((x) => [x.id, x.contrib21 * sc]), ['باقیمانده', (a.resid21 ?? 0) * sc]];
      const mx = Math.max(1e-9, ...items.map((x) => Math.abs(x[1])));
      const rows = items.map(([k, v]) => {
        const pct = Math.abs(v) < 1e-9 ? 0 : Math.max(3, Math.min(100, (Math.abs(v) / mx) * 100));
        const cls = v >= 0 ? 'pos' : 'neg';
        return `<div class="ax-frow"><span class="ax-flabel" title="${H(k)}">${H(k)}</span><span class="ax-fbar" aria-hidden="true"><i class="${cls}" style="width:${pct.toFixed(1)}%"></i></span><b class="ax-fval num ${cls}">${f(v, 2)}</b></div>`;
      }).join('');
      return `<div class="ax-card"><h4>سهم عوامل ۲۱روزهٔ ${H(a.target)} <small>R²=${f(a.r2, 2)} · واقعی ${f((a.actual21 ?? NaN) * sc, 2)}${sc === 100 ? '٪' : ''}</small></h4>
        <div class="ax-fbars">${rows}</div><small class="ax-note">${H(a.note)}</small></div>`;
    }).join('');
  }

  function fan(id) {
    const fs = S.forecasts.filter((x) => x.id === id).sort((a, b) => a.h - b.h);
    const sig = S.signals.find((x) => x.id === id);
    if (!fs.length) return '';
    const W = 420, Hh = 190, L = 54, R = 14, T = 12, B = 28;
    const pts = [{ h: 0, p10: fs[0].spot, p50: fs[0].spot, p90: fs[0].spot }, ...fs];
    const lo = Math.min(...pts.map((p) => p.p10)), hi = Math.max(...pts.map((p) => p.p90));
    const maxH = fs[fs.length - 1].h || 1;
    const X = (h) => L + (h / maxH) * (W - L - R);
    const Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (Hh - T - B);
    const band = pts.map((p) => `${X(p.h).toFixed(1)},${Y(p.p90).toFixed(1)}`).join(' ') + ' ' + [...pts].reverse().map((p) => `${X(p.h).toFixed(1)},${Y(p.p10).toFixed(1)}`).join(' ');
    const mid = (lo + hi) / 2;
    const grid = [hi, mid, lo].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="currentColor" stroke-opacity=".12"/><text x="${L - 8}" y="${(Y(v) + 3.5).toFixed(1)}" font-size="10" text-anchor="end" direction="ltr" fill="currentColor" fill-opacity=".62">${f(v, 0)}</text>`).join('');
    const xl = fs.map((p) => `<text x="${X(p.h).toFixed(1)}" y="${Hh - 8}" font-size="10" text-anchor="middle" fill="currentColor" fill-opacity=".62">${H(p.horizon)}</text>`).join('');
    const dots = fs.map((p) => `<circle cx="${X(p.h).toFixed(1)}" cy="${Y(p.p50).toFixed(1)}" r="2.4" fill="var(--cb-primary)"/>`).join('');
    return `<div class="ax-card"><h4>نمودار بادبزنی ${H(id)} <small>P10/P50/P90 · ${H(fs[0].unit)}</small></h4>
      <svg class="ax-fan" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="نمودار بادبزنی ${H(id)}">${grid}
      <polygon points="${band}" fill="var(--cb-primary-2)" fill-opacity=".22"/>
      <polyline points="${pts.map((p) => `${X(p.h).toFixed(1)},${Y(p.p50).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--cb-primary)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}${xl}</svg>
      <table><tr><th>افق</th><th>P10</th><th>P50</th><th>P90</th><th>اعتماد</th></tr>${fs.map((p) => `<tr><td>${H(p.horizon)}</td><td class="num">${f(p.p10, 0)}</td><td class="num">${f(p.p50, 0)}</td><td class="num">${f(p.p90, 0)}</td><td>${H(p.confidence.level)}</td></tr>`).join('')}</table>${sig ? '' : ''}</div>`;
  }

  function scenarios() {
    const sc = S.scenarios;
    if (!sc) return '<div class="ax-card"><h4>سناریوها</h4>شواهد کافی نیست</div>';
    return `<div class="ax-card" style="grid-column:1/-1"><h4>سناریوها (افق ${sc.h} روز · ${H(sc.target)})</h4><table>
      <tr><th>سناریو</th><th>احتمال</th><th>سازوکار</th><th>محرک</th><th>شرط ابطال</th><th>${H(sc.target)} P10/P50/P90</th><th>اسپرد</th></tr>
      ${sc.items.map((x) => `<tr><td><b>${H(x.name)}</b></td><td class="num">${f(x.probability * 100, 1)}٪</td><td><small>${H(x.mechanism)}</small></td>
      <td><small>${x.triggers.map((r) => `${H(r.id)} ${H(r.op)} ${f(r.x, 1)}`).join('؛ ') || '—'}</small></td><td><small>${x.invalidation.map((r) => `${H(r.id)} ${H(r.op)} ${f(r.x, 1)}`).join('؛ ')}</small></td>
      <td class="num">${x.ranges[sc.target] ? `${f(x.ranges[sc.target].p10, 0)} / ${f(x.ranges[sc.target].p50, 0)} / ${f(x.ranges[sc.target].p90, 0)}` : '—'}</td>
      <td class="num">${x.ranges.MARGIN ? `${f(x.ranges.MARGIN.p10, 0)} / ${f(x.ranges.MARGIN.p50, 0)} / ${f(x.ranges.MARGIN.p90, 0)}` : '—'}</td></tr>`).join('')}</table></div>`;
  }

  function calculator() {
    const t = S.trader;
    const field = (k, lab, v) => `<label>${H(lab)} <input type="number" step="any" data-ax="${k}" value="${v ?? ''}" placeholder="نامعلوم"></label>`;
    return `<div class="ax-card"><h4>ماشین‌حساب حاشیهٔ معامله‌گر <small>${H(t.sellRef)} (${H(t.qp.sell)}) ← ${H(t.buyRef)}</small></h4>
      <div class="ax-bar">${field('sell', 'قیمت فروش USD/t', '')}${field('ao_usd', 'آلومینا USD/t', '')}${field('alpha', 'α', t.alpha)}${field('tolling_fee_usd_t', 'تولینگ', t.costs.tolling)}
      ${field('logistics_usd_t_al', 'لجستیک', t.costs.logistics)}${field('alumina_freight_usd_t', 'حمل آلومینا', '')}${field('hedge_cost_usd_t', 'پوشش', t.costs.hedge)}${field('finance_days', 'روز مالی', '')}
      <button id="axCalc">محاسبه</button></div><div id="axCalcOut">${calcOut(t)}</div></div>`;
  }
  function calcOut(t) {
    if (!t.ok) return `شواهد کافی نیست: ${H(t.missing.map((m) => m.id).join('، '))}`;
    return `<table><tr><td>قیمت فروش QP</td><td class="num">${f(t.sellPrice, 1)}</td></tr><tr><td>آلومینا FOB چین (USD/t)</td><td class="num">${f(t.aluminaUsd, 1)}</td></tr>
      <tr><td><b>اسپرد ناخالص</b></td><td class="num"><b>${f(t.grossSpread, 1)}</b></td></tr><tr><td><b>اسپرد خالص (هزینه‌های معلوم)</b></td><td class="num"><b>${f(t.netSpread, 1)}</b></td></tr>
      ${t.greeks ? `<tr><td>LME +۱٪</td><td class="num">${f(t.greeks.lme1pct, 1)}</td></tr><tr><td>آلومینا +۱٪</td><td class="num">${f(t.greeks.ao1pct, 1)}</td></tr><tr><td>USDCNY +۱٪</td><td class="num">${f(t.greeks.usdcny1pct, 1)}</td></tr><tr><td>کرایه +۱۰</td><td class="num">${f(t.greeks.freight10, 1)}</td></tr>` : ''}
      ${t.risk ? `<tr><td>ریسک ناهمزمانی QP (σ۲۱روزه)</td><td class="num">${f(t.risk.qpMismatchUsd, 0)}</td></tr><tr><td>همبستگی پایه ۶۰روزه</td><td class="num">${f(t.risk.corr60, 2)}</td></tr>` : ''}</table>
      ${t.partial.length ? `<small class="ax-warn">⚠️ ${H(t.partial.join(' · '))}</small>` : ''}`;
  }

  function track() {
    const rows = S.backtests.flatMap((b) => b.horizons.map((r) => `<tr><td>${H(b.id)}</td><td class="num">${r.h}</td><td class="num">${r.n}</td><td class="num">${f(r.mape, 2)}</td><td class="num">${f(r.mapeRW, 2)}</td><td class="num ${r.skill > 0 ? 'pos' : 'neg'}">${f(r.skill, 2)}</td><td class="num">${f(r.dirHit, 0)}</td><td class="num">${f(r.coverage80, 0)}</td><td class="num">${f(r.brier, 3)}</td></tr>`)).join('');
    const live = S.trackRecord.map((r) => `<tr><td>${H(r.target_id)}</td><td class="num">${r.h}</td><td class="num">${r.n}</td><td class="num">${f(r.mape, 2)}</td><td>—</td><td>—</td><td class="num">${f(r.dirHit, 0)}</td><td class="num">${f(r.coverage, 0)}</td><td class="num">${f(r.brier, 3)}</td></tr>`).join('');
    return `<div class="ax-card" style="grid-column:1/-1"><h4>سابقهٔ عملکرد (بک‌تست پیش‌رونده + پیش‌بینی‌های زندهٔ نمره‌گرفته)</h4><table>
      <tr><th>شاخص</th><th>h</th><th>n</th><th>MAPE</th><th>MAPE RW</th><th>مهارت</th><th>جهت٪</th><th>پوشش٪</th><th>Brier</th></tr>${rows}${live}</table></div>`;
  }

  function graph() {
    const el = $('axCy');
    if (!el || typeof window.cytoscape !== 'function') return;
    const col = { confirmed: '#2e9d6b', contemporaneous: '#39b6ff', contradicted: '#d0573c', unconfirmed: '#999', insufficient: '#ccc', identity: '#666' };
    if (cy) cy.destroy();
    cy = window.cytoscape({
      container: el, elements: S.graph.elements, layout: { name: 'cose', animate: false, nodeRepulsion: 9000 },
      style: [
        { selector: 'node', style: { label: 'data(label)', 'font-size': 9, 'background-color': '#4b626b', color: '#888', width: 14, height: 14 } },
        { selector: 'edge', style: { width: 2, 'curve-style': 'bezier', 'target-arrow-shape': 'triangle', 'line-color': (e) => col[e.data('status')] || '#999', 'target-arrow-color': (e) => col[e.data('status')] || '#999', 'line-style': (e) => (['unconfirmed', 'insufficient'].includes(e.data('status')) ? 'dashed' : 'solid'), label: (e) => `${e.data('sign')}${e.data('lag') !== null && e.data('lag') !== undefined ? ` L${e.data('lag')}` : ''}`, 'font-size': 8 } },
      ],
    });
    cy.on('tap', 'edge', (ev) => {
      const d = ev.target.data();
      $('axCyInfo').innerHTML = `<b>${H(d.source)} → ${H(d.target)}</b> (${H(d.sign)}) · ${H(d.statusFa)} · تأخیر ${H(d.lag ?? '—')} روز · r=${f(d.r, 2)} · p=${f(d.p, 3)} · گرنجر p=${f(d.granger, 3)} · n=${d.n}<br><small>${H(d.mech)}</small>`;
    });
  }

  function packInsight() {
    const grid = document.querySelector('#insight .ax-grid');
    if (!grid) return;
    // unwrap previous columns so cards are measured flat, then re-pack
    grid.querySelectorAll(':scope > .ax-cols').forEach((w) => { w.querySelectorAll('.ax-col > .ax-card').forEach((c) => grid.insertBefore(c, w)); w.remove(); });
    // give very long tables their own scroll area so cards stay balanced
    grid.querySelectorAll('.ax-card table').forEach((t) => {
      if (t.parentElement && t.parentElement.classList.contains('ax-scroll')) return;
      if (t.scrollHeight > 480) { const w = document.createElement('div'); w.className = 'ax-scroll'; t.parentNode.insertBefore(w, t); w.appendChild(t); }
    });
    const kids = [...grid.children].filter((k) => k.classList && k.classList.contains('ax-card'));
    if (!kids.length) return;
    if (!kids.some((k) => k.getBoundingClientRect().height > 0)) return; // pane hidden: pack again when it becomes visible
    const groups = []; let cur = [];
    kids.forEach((k) => {
      const full = (k.getAttribute('style') || '').includes('1/-1');
      if (full) { if (cur.length) { groups.push(cur); cur = []; } groups.push([k]); } else cur.push(k);
    });
    if (cur.length) groups.push(cur);
    kids.forEach((k) => k.remove());
    const balance = (wrap) => {
      const cards = [...wrap.querySelectorAll('.ax-card')];
      if (cards.length < 2) return;
      const hs = new Map(cards.map((el) => [el, Math.ceil(el.getBoundingClientRect().height) || 1]));
      const items = cards.map((el) => ({ el, h: hs.get(el) })).sort((a, b) => b.h - a.h);
      const cols = [[], []], tot = [0, 0];
      items.forEach((it) => { const k = tot[0] <= tot[1] ? 0 : 1; cols[k].push(it); tot[k] += (tot[k] ? 16 : 0) + it.h; });
      const ch = (list) => list.reduce((s, it, i) => s + it.h + (i ? 16 : 0), 0);
      let best = Math.abs(ch(cols[0]) - ch(cols[1]));
      for (let pass = 0; pass < 6 && best > 30; pass++) {
        let changed = false;
        for (let i = 0; i < 2; i++) {
          const j = 1 - i;
          for (let x = 0; x < cols[i].length; x++) {
            for (let y = 0; y < cols[j].length; y++) {
              const A = cols[i].slice(), B = cols[j].slice();
              [A[x], B[y]] = [B[y], A[x]];
              const d = Math.abs(ch(A) - ch(B));
              if (d < best - 1) { cols[i] = A; cols[j] = B; best = d; changed = true; }
            }
          }
        }
        for (let i = 0; i < 2; i++) {
          const j = 1 - i;
          for (let x = 0; x < cols[i].length; x++) {
            if (cols[i].length < 2) break;
            const A = cols[i].slice(), B = cols[j].slice();
            B.push(A.splice(x, 1)[0]);
            const d = Math.abs(ch(A) - ch(B));
            if (d < best - 1) { cols[i] = A; cols[j] = B; best = d; changed = true; }
          }
        }
        if (!changed) break;
      }
      cols.forEach((c) => c.sort((a, b) => b.h - a.h));
      wrap.innerHTML = '';
      cols.forEach((list) => { const col = document.createElement('div'); col.className = 'ax-col'; list.forEach((it) => col.appendChild(it.el)); wrap.appendChild(col); });
    };
    groups.forEach((g) => {
      const full = (g[0].getAttribute('style') || '').includes('1/-1');
      if (g.length === 1 || full) { g.forEach((el) => grid.appendChild(el)); return; }
      const wrap = document.createElement('div'); wrap.className = 'ax-cols';
      const col = document.createElement('div'); col.className = 'ax-col';
      g.forEach((el) => col.appendChild(el)); wrap.appendChild(col); grid.appendChild(wrap);
      balance(wrap); // measure at real column width, then balance the two columns
    });
  }

  function render() {
    const root = $('insight');
    if (!root || !S) return;
    const target = S.trader.sellRef;
    root.innerHTML = `<style>${CSS}</style><div class="ax-bar"><b>تحلیل و چشم‌انداز (ALX Insight Engine ${H(S.version)})</b><button id="axRefresh">بازخوانی</button><small>${H(S.generatedAt)}</small></div>
      <div class="ax-grid">${summary()}${health()}${heatmap()}
      <div class="ax-card" style="grid-column:1/-1"><h4>گراف علّی تعاملی <small>سبز: تأیید پیش‌نگر · آبی: هم‌زمان · قرمز: خلاف انتظار · خط‌چین: فرضیهٔ تأییدنشده</small></h4><div id="axCy" class="ax-cy"></div><div id="axCyInfo"></div></div>
      ${attribution()}${fan(target)}${fan('LME_3M')}${fan('SHFE_AO')}${calculator()}${scenarios()}${track()}</div>`;
    packInsight();
    graph();
    $('axRefresh').onclick = () => load(true);
    $('axCalc').onclick = () => {
      const q = [...root.querySelectorAll('[data-ax]')].filter((i) => i.value !== '').map((i) => `${encodeURIComponent(i.dataset.ax)}=${encodeURIComponent(i.value)}`).join('&');
      api(`/api/analysis/trader-margin?${q}`).then((t) => { $('axCalcOut').innerHTML = calcOut(t); }).catch((e) => { $('axCalcOut').textContent = e.message; });
    };
  }

  function load() {
    const root = $('insight');
    if (root && !S) root.innerHTML = '<p>در حال بارگذاری تحلیل…</p>';
    return api('/api/analysis/state').then((s) => { S = s; render(); }).catch((e) => { if (root) root.innerHTML = `<p>موتور تحلیل در دسترس نیست (${H(e.message)}). Gateway را با بخش analysis در config.yaml اجرا کنید.</p>`; });
  }

  // WS push from the existing gateway connection (hook added in the dashboard's ws.onmessage)
  window.ALX_ANALYSIS_ON = (m) => { if (S && m && m.generatedAt && m.generatedAt !== S.generatedAt && !$('insight').hidden) load(); };
  document.addEventListener('click', (ev) => { const b = ev.target.closest && ev.target.closest('[data-tab="insight"]'); if (b) setTimeout(() => { if (!S) load(); else if (cy) cy.resize(); packInsight(); }, 60); });
  setInterval(() => { const r = $('insight'); if (r && !r.hidden) load(); }, 120000);
})();

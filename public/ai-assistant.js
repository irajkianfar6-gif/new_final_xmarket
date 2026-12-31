/* ALX AI Assistant — floating assistant for the Aluminium Terminal.
   Uses the backend /api/ai/chat route (FreeAI / Novita chat completions).
   Adds news translation / analysis buttons and a market analysis shortcut. */
(function () {
  'use strict';
  if (window.__ALX_AI_LOADED__) return;
  window.__ALX_AI_LOADED__ = true;

  var AI_MODEL = 'دستیار هوشمند';
  var TRANS_KEY = 'alx.ai.trans.v1';
  var busy = false;
  var messages = [];

  // ------------------------------------------------------------------ styles
  var css = document.createElement('style');
  css.id = 'alx-ai-css';
  css.textContent = [
    '#alxAiFab{position:fixed;inset-inline-end:18px;bottom:18px;z-index:101;display:flex;align-items:center;gap:8px;padding:12px 18px;border-radius:999px;border:1px solid var(--accent,#175d51);background:var(--accent,#175d51);color:var(--accentfg,#fff);box-shadow:0 12px 32px rgba(0,0,0,.34);font-family:inherit;font-weight:700;font-size:13px;cursor:pointer;line-height:1;transition:transform .15s ease,box-shadow .15s ease;direction:rtl}',
    '#alxAiFab:hover{transform:translateY(-2px);box-shadow:0 14px 34px rgba(0,0,0,.38);background:var(--accent,#175d51);color:var(--accentfg,#fff)}',
    '#alxAiFab .spark{font-size:15px;line-height:1}',
    '#alxAiFab .dot{width:8px;height:8px;border-radius:50%;background:#5cf0a0;box-shadow:0 0 0 3px rgba(92,240,160,.25)}',
    '#alxAiPanel{position:fixed;inset-inline-end:18px;bottom:74px;z-index:102;width:min(560px,calc(100vw - 24px));height:min(720px,calc(100vh - 96px));display:flex;flex-direction:column;background:var(--surface,#fffef9);color:var(--text,#1f3c34);border:1px solid var(--line,#c9d7c9);border-radius:18px;overflow:hidden;box-shadow:0 28px 72px rgba(0,0,0,.45);direction:rtl;font-family:Vazirmatn,Atlas,Tahoma,sans-serif;font-size:13px;line-height:1.8}',
    '#alxAiPanel[hidden]{display:none}',
    '#alxAiPanel.fs{inset:0!important;width:100vw!important;height:100vh!important;bottom:0!important;inset-inline-start:0!important;border-radius:0!important;max-width:none}',
    '#alxAiPanel .alx-opts{border-bottom:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7)}',
    '#alxAiPanel .alx-opts summary{cursor:pointer;padding:8px 12px;font-weight:700;font-size:12px;list-style:none}',
    '#alxAiPanel .alx-opts summary::-webkit-details-marker{display:none}',
    '#alxAiPanel .alx-opts[open] summary{border-bottom:1px solid var(--line,#c9d7c9)}',
    '#alxAiPanel .alx-optlist{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;padding:8px 10px;max-height:200px;overflow:auto}',
    '#alxAiPanel .alx-optlist button{font-size:11px;padding:4px 8px;border-radius:8px;border:1px solid var(--line,#c9d7c9);background:var(--surface,#fffef9);color:var(--text,#1f3c34);cursor:pointer;line-height:1.7;text-align:right}',
    '#alxAiPanel .alx-optlist button:hover{background:var(--hover,#e8f0e1)}',
    '#alxAiPanel .alx-optlist button:disabled{opacity:.5;cursor:wait}',
    '#alxAiPanel .aih{display:flex;align-items:center;gap:9px;padding:11px 13px;background:linear-gradient(120deg,#173f36,#1f5a4a);color:#f4f7ee;border-bottom:1px solid rgba(255,255,255,.08)}',
    '#alxAiPanel .aih .ttl{flex:1;min-width:0}',
    '#alxAiPanel .aih b{display:block;font-size:13.5px;font-weight:800;line-height:1.5}',
    '#alxAiPanel .aih small{display:block;color:#b9d3c4;font-size:10.5px;line-height:1.6}',
    '#alxAiPanel .aih .mdl{font:600 10px/1.6 var(--mono,monospace);direction:ltr;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.12);color:#d8efe2;white-space:nowrap}',
    '#alxAiPanel .aih button{background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.22);color:#f4f7ee;border-radius:8px;width:28px;height:28px;padding:0;font-size:15px;line-height:1;cursor:pointer;flex:none}',
    '#alxAiPanel .aih button:hover{background:rgba(255,255,255,.24);color:#fff}',
    '#alxAiPanel .chips{display:flex;gap:6px;flex-wrap:wrap;padding:8px 11px;border-bottom:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7)}',
    '#alxAiPanel .chips button{font-size:11px;padding:3px 10px;border-radius:999px;border:1px solid var(--line,#c9d7c9);background:var(--surface,#fffef9);color:var(--text,#1f3c34);cursor:pointer;line-height:1.7}',
    '#alxAiPanel .chips button:hover{background:var(--hover,#e8f0e1);outline:none}',
    '#alxAiPanel .chips button:disabled{opacity:.5;cursor:wait}',
    '#alxAiMsgs{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:9px;background:var(--bg,#f3f5ee)}',
    '#alxAiPanel .msg{max-width:94%;padding:8px 11px;border-radius:12px;word-break:break-word;overflow-wrap:anywhere}',
    '#alxAiPanel .msg p{margin:0 0 4px}',
    '#alxAiPanel .msg p:last-child{margin-bottom:0}',
    '#alxAiPanel .msg ul,#alxAiPanel .msg ol{margin:3px 0 5px;padding-inline-start:18px}',
    '#alxAiPanel .msg li{margin:1px 0}',
    '#alxAiPanel .msg .alx-ai-h{font-weight:800;margin:6px 0 3px;color:var(--strong,#245b48)}',
    '#alxAiPanel .msg code{font-family:var(--mono,monospace);font-size:11.5px;background:rgba(127,131,140,.16);padding:0 4px;border-radius:4px;direction:ltr;display:inline-block}',
    '#alxAiPanel .msg.user{align-self:flex-start;background:var(--accent,#155f4e);color:var(--accentfg,#fffef6);border-bottom-right-radius:4px}',
    '#alxAiPanel .msg.assistant{align-self:stretch;background:var(--surface,#fffef9);border:1px solid var(--line,#c9d7c9);border-bottom-left-radius:4px}',
    '#alxAiPanel .msg.error{align-self:stretch;background:var(--dangerbg,#f6e2dc);color:var(--dangertext,#813e30);border:1px solid var(--dangertext,#813e30)}',
    '#alxAiPanel .msg .meta{display:block;margin-top:4px;font-size:9.5px;color:var(--muted,#536d61);direction:ltr;text-align:left}',
    '#alxAiPanel .msg.user .meta{color:rgba(255,255,255,.7)}',
    '#alxAiPanel .msg.pending{color:var(--muted,#536d61)}',
    '#alxAiPanel .dots i{display:inline-block;width:6px;height:6px;margin:0 2px;border-radius:50%;background:currentColor;opacity:.35;animation:alxAiDot 1.1s infinite ease-in-out}',
    '#alxAiPanel .dots i:nth-child(2){animation-delay:.18s}#alxAiPanel .dots i:nth-child(3){animation-delay:.36s}',
    '#alxAiPanel .alx-tl-box{margin:0 0 8px}',
    '#alxAiPanel .alx-tl{display:flex;flex-direction:row;align-items:flex-start;gap:0;direction:rtl;overflow-x:auto;padding:2px 0 4px}',
    '#alxAiPanel .alx-tl-step{display:flex;flex-direction:column;align-items:center;gap:4px;flex:0 0 auto;min-width:64px;color:var(--muted,#536d61);font-size:9.5px;line-height:1.4}',
    '#alxAiPanel .alx-tl-dot{width:12px;height:12px;border-radius:50%;border:2px solid var(--line,#c9d7c9);background:var(--surface,#fffef9);box-sizing:border-box}',
    '#alxAiPanel .alx-tl-step.active .alx-tl-dot{border-color:var(--accent,#155f4e);background:var(--accent,#155f4e);box-shadow:0 0 0 3px rgba(21,95,78,.18);animation:alxTlPulse 1.2s infinite ease-in-out}',
    '#alxAiPanel .alx-tl-step.active{color:var(--strong,#245b48);font-weight:700}',
    '#alxAiPanel .alx-tl-step.done .alx-tl-dot{border-color:var(--accent,#155f4e);background:var(--accent,#155f4e)}',
    '#alxAiPanel .alx-tl-step.done{color:var(--strong,#245b48)}',
    '#alxAiPanel .alx-tl-link{flex:1 1 18px;min-width:14px;height:2px;margin-top:5px;border-radius:2px;background:var(--line,#c9d7c9)}',
    '#alxAiPanel .alx-tl-link.done{background:var(--accent,#155f4e)}',
    '@keyframes alxTlPulse{0%,100%{box-shadow:0 0 0 2px rgba(21,95,78,.12)}50%{box-shadow:0 0 0 5px rgba(21,95,78,.22)}}',
    '#alxAiPanel .alx-ans{direction:rtl;text-align:right}',
    '#alxAiPanel .alx-ans p,#alxAiPanel .alx-ans li{unicode-bidi:plaintext;text-align:right}',
    '#alxAiPanel .alx-ans code,#alxAiPanel .alx-ans pre{direction:ltr;unicode-bidi:isolate;text-align:left}',
    '#alxAiPanel .alx-det{margin-top:6px}',
    '#alxAiPanel .alx-ai-dd{border:1px solid var(--line,#c9d7c9);border-radius:9px;background:var(--panel2,#edf2e7);margin-top:5px;font-size:11px;line-height:1.8;direction:rtl}',
    '#alxAiPanel .alx-ai-dd>summary{cursor:pointer;padding:5px 9px;font-weight:700;font-size:11px;color:var(--strong,#245b48);list-style:none}',
    '#alxAiPanel .alx-ai-dd>summary::-webkit-details-marker{display:none}',
    '#alxAiPanel .alx-ai-dd>summary::before{content:"\\25B8 ";font-size:10px}',
    '#alxAiPanel .alx-ai-dd[open]>summary::before{content:"\\25BE "}',
    '#alxAiPanel .alx-ai-dd ul,#alxAiPanel .alx-ai-dd ol{margin:0;padding:0 8px 7px 8px;padding-inline-start:18px}',
    '#alxAiPanel .alx-ai-dd li{margin:2px 0}',
    '#alxAiPanel .alx-ai-dd a{color:var(--accent,#155f4e);direction:ltr;unicode-bidi:isolate;display:inline-block;font-size:10px}',
    '#alxAiPanel .alx-src-tag{display:inline-block;font-size:9px;padding:0 5px;border-radius:999px;border:1px solid var(--line,#c9d7c9);color:var(--muted,#536d61);margin-inline-start:4px}',
    '@keyframes alxAiDot{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:.95;transform:translateY(-3px)}}',
    '#alxAiPanel .aiin{display:flex;gap:7px;align-items:flex-end;padding:9px 10px;border-top:1px solid var(--line,#c9d7c9);background:var(--surface,#fffef9)}',
    '#alxAiPanel .aiin textarea{flex:1;min-height:38px;max-height:120px;resize:none;border:1px solid var(--line,#c9d7c9);border-radius:10px;padding:8px 10px;background:var(--bg,#f3f5ee);color:var(--text,#1f3c34);font:inherit;line-height:1.7;outline:none}',
    '#alxAiPanel .aiin textarea:focus{border-color:var(--accent,#155f4e);outline:2px solid var(--focus,#348a71);outline-offset:0}',
    '#alxAiPanel .aiin button{padding:8px 14px;border-radius:10px;border:1px solid var(--accent,#155f4e);background:var(--accent,#155f4e);color:var(--accentfg,#fffef6);font-weight:700;font-size:12.5px;cursor:pointer;min-height:38px;flex:none}',
    '#alxAiPanel .aiin button:disabled{opacity:.55;cursor:wait}',
    '#alxAiPanel .aif{padding:5px 11px;font-size:10px;color:var(--muted,#536d61);border-top:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7);text-align:center}',
    '.alx-ai-tools{display:inline-flex;gap:4px;margin-inline-start:7px;vertical-align:middle;direction:rtl}',
    '.alx-ai-tools button{font-size:10.5px!important;padding:1px 7px!important;min-height:21px!important;border-radius:6px!important;line-height:1.5!important;white-space:nowrap}',
    '.alx-ai-tools button.busy{opacity:.55;cursor:wait}',
    '.alx-ai-trans{margin:6px 0 3px;padding:7px 10px;border-inline-start:3px solid var(--accent,#155f4e);background:var(--panel2,#edf2e7);border-radius:8px;font-size:12px;line-height:1.85;white-space:normal;color:var(--text,#1f3c34)}',
    '.alx-ai-trans b{color:var(--strong,#245b48)}',
    '.alx-ai-trans.err{border-inline-start-color:var(--dn,#c8433a);color:var(--dangertext,#813e30)}',
    '.alx-ai-article{margin:6px 0 3px;padding:8px 10px;border:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7);border-radius:8px;font-size:12px;line-height:1.85;color:var(--text,#1f3c34)}',
    '.alx-ai-article.err{border-color:var(--dn,#c8433a);color:var(--dangertext,#813e30)}',
    '.alx-ai-article .alx-ai-meta{display:block;margin:4px 0 3px;font-size:10.5px;color:var(--muted,#536d61)}',
    '.alx-ai-article .alx-ai-arttext,.alx-ai-article .alx-ai-arttrans{white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto}',
    '.alx-ai-article .alx-ai-arttrans{border-inline-start:3px solid var(--accent,#155f4e);padding-inline-start:8px}',
    '.alx-ai-article button{margin-top:6px;font-size:10.5px;padding:2px 9px;border-radius:7px;border:1px solid var(--line,#c9d7c9);background:var(--surface,#fffef9);color:var(--text,#1f3c34);cursor:pointer;line-height:1.8}',
    '.alx-ai-article button.busy{opacity:.55;cursor:wait}',
    '#alxAiFocusBtn{white-space:nowrap}',
    '#alxAiPanel .fu{display:flex;flex-wrap:wrap;gap:5px;margin:2px 0 2px;align-self:stretch}',
    '#alxAiPanel .fu button{font-size:10.5px;padding:2px 9px;border-radius:999px;border:1px dashed var(--line,#c9d7c9);background:var(--panel2,#edf2e7);color:var(--text,#1f3c34);cursor:pointer;line-height:1.8;text-align:right}',
    '#alxAiPanel .fu button:hover{background:var(--hover,#e8f0e1);border-style:solid}',
    '#alxAiPanel .fu button:disabled{opacity:.5;cursor:wait}',
    '.alx-ai-rowbtn{font-size:9.5px!important;padding:1px 6px!important;margin-inline-start:6px;border-radius:6px!important;border:1px solid rgba(127,131,140,.45)!important;background:rgba(127,131,140,.14)!important;color:inherit!important;cursor:pointer!important;line-height:1.6!important;white-space:nowrap;vertical-align:middle;font-family:inherit}',
    '.alx-ai-rowbtn:hover{background:rgba(127,131,140,.28)!important}',
    '#alxBig .alx-pt:hover{stroke:rgba(255,255,255,.85);stroke-width:1.5}',
    '#alxAiPanel .msg.assistant.vizmsg{padding:7px 8px}',
    '#alxAiPanel .alx-viz{margin:1px 0 3px}',
    '#alxAiPanel .viz-box{border:1px solid var(--line,#c9d7c9);border-radius:10px;overflow:auto;background:#fffef9;padding:3px}',
    '#alxAiPanel .viz-box svg{display:block;width:100%;height:auto}',
    '#alxAiPanel .viz-tools{display:flex;gap:6px;margin-top:5px;justify-content:flex-end;flex-wrap:wrap}',
    '#alxAiPanel .viz-tools button{font-size:10.5px;padding:2px 9px;border-radius:8px;border:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7);color:var(--text,#1f3c34);cursor:pointer;line-height:1.8}',
    '#alxAiPanel .viz-tools button:hover{background:var(--hover,#e8f0e1)}',
    '#alxAiPanel .viz-note{font-size:11px;color:var(--muted,#536d61);margin-top:5px;line-height:1.8}',
    '#alxAiPanel .msg table.alx-ai-table{width:100%;border-collapse:collapse;margin:6px 0;font-size:11px;direction:rtl}',
    '#alxAiPanel .msg table.alx-ai-table th,#alxAiPanel .msg table.alx-ai-table td{border:1px solid var(--line,#c9d7c9);padding:3px 6px;text-align:right;vertical-align:top}',
    '#alxAiPanel .msg table.alx-ai-table th{background:var(--panel2,#edf2e7);font-weight:700}',
    '.alx-smart{font-family:Vazirmatn,Atlas,Tahoma,sans-serif;font-size:12px;line-height:1.85;color:var(--text,#1f3c34)}',
    '.alx-smart .alx-card{margin:10px 0;padding:10px 12px;border:1px solid var(--line,#c9d7c9);border-radius:12px;background:var(--surface,#fffef9)}',
    '#alxF .alx-card,#alxF .alx-insights{border:1px solid rgba(127,131,140,.32);background:rgba(127,131,140,.08);color:inherit}',
    '.alx-smart .alx-ins-h{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px}',
    '.alx-smart .alx-ins-h b{font-size:12.5px}',
    '.alx-smart .alx-ins-h small,.alx-smart small{color:var(--muted,#536d61);font-size:10.5px}',
    '#alxF .alx-smart small{color:rgba(140,146,156,.95)}',
    '.alx-smart button{font:inherit;font-size:11px;padding:3px 10px;border-radius:8px;border:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7);color:inherit;cursor:pointer;line-height:1.8}',
    '#alxF .alx-smart button{border-color:rgba(127,131,140,.4);background:rgba(127,131,140,.12)}',
    '.alx-smart button:hover{filter:brightness(1.06)}',
    '.alx-smart button:disabled{opacity:.55;cursor:wait}',
    '.alx-smart button.primary{border-color:var(--accent,#155f4e);background:var(--accent,#155f4e);color:var(--accentfg,#fffef6)}',
    '#alxF .alx-smart button.primary{border-color:#0f8a5f;background:#0f8a5f;color:#fff}',
    '.alx-insights{padding:9px 12px;margin-top:8px}',
    '.alx-an{display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap;padding:6px 0;border-top:1px dashed rgba(127,131,140,.3)}',
    '.alx-an:first-of-type{border-top:0}',
    '.alx-an .alx-an-main{flex:1 1 260px;min-width:0}',
    '.alx-an .alx-an-main b{display:block;font-size:12px}',
    '.alx-an .alx-an-main small{display:block;line-height:1.75;margin-top:2px}',
    '.alx-an .tag{display:inline-block;font-size:10px;font-weight:700;padding:0 7px;border-radius:999px;margin-inline-end:5px;border:1px solid currentColor;line-height:1.8;white-space:nowrap}',
    '.alx-an .tag.jump{color:#e07a2e}.alx-an .tag.corr{color:#3d8bd9}.alx-an .tag.div{color:#c8433a}',
    '.alx-an .alx-an-out{flex:1 1 100%;display:none}',
    '.alx-an .alx-an-out.on{display:block;padding:7px 9px;border-inline-start:3px solid var(--accent,#155f4e);background:rgba(127,131,140,.1);border-radius:8px}',
    '.alx-badges{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;margin:4px 0;vertical-align:middle}',
    '.alx-bd{display:inline-flex;align-items:center;gap:4px;font-size:10px;line-height:1.7;padding:0 7px;border-radius:999px;border:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7);color:var(--muted,#536d61);white-space:nowrap;direction:rtl}',
    '#alxF .alx-bd{border-color:rgba(127,131,140,.35);background:rgba(127,131,140,.12);color:inherit}',
    '.alx-bd.up{color:#12855b;border-color:rgba(18,133,91,.45)}.alx-bd.dn{color:#c8433a;border-color:rgba(200,67,58,.45)}',
    '.alx-bd .alx-sp{display:inline-block;width:44px;height:14px;vertical-align:middle}',
    '.alx-an-svg svg{display:block;width:100%;height:auto}',
    '#alxF .alx-ai-rowbtn{display:none}',
    '#alxF tr.alx-row-sel .alx-ai-rowbtn{display:inline-block}',
    '#alxF tr.alx-row-sel td{background:rgba(127,131,140,.16)}',
    '#alxF .alx-cmp-chk{margin-inline-end:6px;vertical-align:middle;cursor:pointer}',
    '#alxF .alx-hint{display:block;font-size:10.5px;opacity:.8;margin-top:2px}',
    '.alx-why-btn{position:fixed;z-index:110;display:flex;align-items:center;gap:5px;padding:6px 12px;border-radius:999px;border:1px solid #175d51;background:#175d51;color:#fffef6;font:700 12px Vazirmatn,Atlas,Tahoma,sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.4);direction:rtl}',
    '.alx-why-btn:hover{background:#1f6b5c}',
    '#alxCompare{position:fixed;inset:0;z-index:96;background:rgba(6,8,12,.62);display:flex;align-items:center;justify-content:center;padding:16px;direction:rtl;font-family:Vazirmatn,Atlas,Tahoma,sans-serif}',
    '#alxCompare[hidden]{display:none}',
    '#alxCompare .cx{width:min(900px,100%);max-height:calc(100vh - 32px);overflow:auto;background:var(--surface,#fffef9);color:var(--text,#1f3c34);border:1px solid var(--line,#c9d7c9);border-radius:16px;padding:12px 14px 14px;box-shadow:0 24px 64px rgba(0,0,0,.5);font-size:12.5px;line-height:1.85}',
    '#alxCompare .cx-h{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;border-bottom:1px solid var(--line,#c9d7c9);padding-bottom:8px;margin-bottom:8px}',
    '#alxCompare .cx-h b{font-size:13.5px}',
    '#alxCompare .cx-h small{display:block;color:var(--muted,#536d61);font-size:10.5px;line-height:1.7;margin-top:3px}',
    '#alxCompare button{font:inherit;font-size:11px;padding:4px 11px;border-radius:8px;border:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7);color:var(--text,#1f3c34);cursor:pointer}',
    '#alxCompare .cx-chart{border:1px solid var(--line,#c9d7c9);border-radius:10px;padding:4px;background:#fffef9;margin:6px 0}',
    '#alxCompare .cx-chart svg{display:block;width:100%;height:auto}',
    '#alxCompare .cx-leg{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}',
    '#alxCompare .cx-ai{margin-top:8px;padding:8px 10px;border:1px solid var(--line,#c9d7c9);border-radius:10px;background:var(--panel2,#edf2e7)}',
    '#alxCompare .cx-ai table{width:100%;border-collapse:collapse;font-size:11px;margin:5px 0}',
    '#alxCompare .cx-ai td,#alxCompare .cx-ai th{border:1px solid var(--line,#c9d7c9);padding:3px 6px;text-align:right}',
    '#alxAiPanel .alx-brief-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}',
    '#alxAiPanel .alx-brief-actions button{font-size:10.5px;padding:2px 9px;border-radius:8px;border:1px solid var(--line,#c9d7c9);background:var(--panel2,#edf2e7);color:var(--text,#1f3c34);cursor:pointer;line-height:1.8}',
    '@media(max-width:600px){#alxAiFab{inset-inline-end:10px;bottom:12px;padding:9px 14px;font-size:12px}#alxAiPanel{inset-inline-end:6px;bottom:62px;width:calc(100vw - 12px);height:min(620px,calc(100vh - 80px))}}',
    '@media print{#alxAiFab,#alxAiPanel{display:none!important}}'
  ].join('\n');
  document.head.appendChild(css);

  // ------------------------------------------------------------------ helpers
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function md(text) {
    var t = esc(text || '');
    t = t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    var lines = t.split(/\r?\n/);
    var out = [];
    var list = null;
    function flush() {
      if (list) {
        out.push('</' + list + '>');
        list = null;
      }
    }
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].trim();
      if (!ln) {
        flush();
        continue;
      }
      // Markdown table: header row + separator row of dashes.
      if (ln.indexOf('|') >= 0 && i + 1 < lines.length && /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(lines[i + 1].trim())) {
        flush();
        var cellsOf = function (row) {
          return row.replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
        };
        var head = cellsOf(ln);
        var rows = [];
        i += 2;
        while (i < lines.length && lines[i].trim().indexOf('|') >= 0) { rows.push(cellsOf(lines[i].trim())); i++; }
        i--;
        out.push('<table class="alx-ai-table"><thead><tr>' + head.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>');
        continue;
      }
      var m = ln.match(/^[-•*]\s+(.*)$/);
      if (m) {
        if (list !== 'ul') {
          flush();
          list = 'ul';
          out.push('<ul>');
        }
        out.push('<li>' + m[1] + '</li>');
        continue;
      }
      var m2 = ln.match(/^(\d+)[.)]\s+(.*)$/);
      if (m2) {
        if (list !== 'ol') {
          flush();
          list = 'ol';
          out.push('<ol start="' + m2[1] + '">');
        }
        out.push('<li>' + m2[2] + '</li>');
        continue;
      }
      flush();
      var h = ln.match(/^#{1,4}\s+(.*)$/);
      if (h) {
        out.push('<div class="alx-ai-h">' + h[1] + '</div>');
        continue;
      }
      out.push('<p>' + ln + '</p>');
    }
    flush();
    return out.join('');
  }

  function friendlyError(raw) {
    var s = String(raw || 'خطای نامشخص');
    if (/ALX_FREEAI_KEY is not set/i.test(s)) {
      return 'کلید هوش مصنوعی روی سرور فعال نیست. کلید ALX_FREEAI_KEY یا ALX_NOVITA_KEY را در Settings → Project settings → Secrets ذخیره کنید و برنامه را دوباره بارگذاری کنید.';
    }
    if (/Failed to fetch|NetworkError|Load failed/i.test(s)) {
      return 'ارتباط با سرویس هوش مصنوعی برقرار نشد. لطفاً دوباره تلاش کنید.';
    }
    if (/empty reply from AI provider|empty reply|empty content|reasoning-only|پاسخی از سرویس هوش مصنوعی دریافت نشد/i.test(s)) {
      return 'پاسخ آماده نشد. لطفاً یک بار دیگر پرسش خود را بفرستید.';
    }
    return s;
  }

  function loadTransCache() {
    try {
      var v = JSON.parse(localStorage.getItem(TRANS_KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch (e) {
      return {};
    }
  }
  function saveTransCache(c) {
    try {
      var keys = Object.keys(c);
      if (keys.length > 120) keys.slice(0, keys.length - 120).forEach(function (k) { delete c[k]; });
      localStorage.setItem(TRANS_KEY, JSON.stringify(c));
    } catch (e) { /* ignore quota */ }
  }

  function api(payload) {
    return fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.text().then(function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (e) { /* ignore */ }
        if (!j) throw new Error('پاسخ نامعتبر از سرور (HTTP ' + r.status + ')');
        if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
        return j;
      });
    });
  }

  // Streaming variant of /api/ai/chat. The server sends SSE events:
  //   event: delta  data: {text}
  //   event: done   data: {ok, model, provider, reply, followups}
  //   event: error  data: {ok:false, status, error, model}
  function apiStream(payload, onDelta, onStage) {
    var body = {};
    for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
    body.stream = true;
    return fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' },
      body: JSON.stringify(body)
    }).then(function (res) {
      var ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || ct.indexOf('text/event-stream') < 0) {
        return res.text().then(function (txt) {
          var j = null;
          try { j = JSON.parse(txt); } catch (e) { /* ignore */ }
          if (j && j.error) throw new Error(j.error);
          if (!res.ok) throw new Error('پاسخ نامعتبر از سرور (HTTP ' + res.status + ')');
          if (j && j.reply) {
            if (onDelta) onDelta(j.reply, j.reply);
            return { ok: true, model: j.model, provider: j.provider, reply: j.reply, followups: j.followups || [] };
          }
          throw new Error('پاسخ نامعتبر از سرور (HTTP ' + res.status + ')');
        });
      }
      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = '';
      var full = '';
      var done = null;
      var errMsg = '';
      function consume() {
        var idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          var block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          var evName = 'message';
          var datas = [];
          var lines = block.split(/\r?\n/);
          for (var li = 0; li < lines.length; li++) {
            var ln = lines[li];
            if (ln.indexOf('event:') === 0) evName = ln.slice(6).trim();
            else if (ln.indexOf('data:') === 0) datas.push(ln.slice(5).trim());
          }
          if (!datas.length) continue;
          var j = null;
          try { j = JSON.parse(datas.join('\n')); } catch (e) { continue; }
          if (evName === 'delta' && typeof j.text === 'string' && j.text) {
            full += j.text;
            if (onDelta) onDelta(j.text, full);
          } else if (evName === 'stage') {
            if (onStage) onStage(j);
          } else if (evName === 'done') {
            done = j;
          } else if (evName === 'error') {
            errMsg = j.error || 'خطای سرویس هوش مصنوعی';
          }
        }
      }
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) { consume(); return; }
          buf += dec.decode(r.value, { stream: true });
          consume();
          return pump();
        });
      }
      return pump().then(function () {
        if (buf) { buf += '\n\n'; consume(); }
        if (done) {
          if (done.ok) return done;
          throw new Error(done.error || errMsg || 'خطای سرویس هوش مصنوعی');
        }
        if (errMsg) throw new Error(errMsg);
        if (full) return { ok: true, model: AI_MODEL, reply: full, followups: [] };
        throw new Error('پاسخی از سرویس هوش مصنوعی دریافت نشد.');
      });
    });
  }

  // ------------------------------------------------------------------ UI markup
  var fab = document.createElement('button');
  fab.id = 'alxAiFab';
  fab.type = 'button';
  fab.setAttribute('aria-label', 'باز کردن دستیار هوشمند');
  fab.innerHTML = '<span class="spark">✦</span><span>دستیار هوشمند</span><span class="dot" aria-hidden="true"></span>';
  document.body.appendChild(fab);

  var panel = document.createElement('section');
  panel.id = 'alxAiPanel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-label', 'دستیار هوشمند آلومینیوم');
  panel.innerHTML = [
    '<div class="aih">',
          '  <div class="ttl"><b>دستیار بازار آلومینیوم</b><small>شواهد بازار، پیش‌بینی و حاشیهٔ تبدیل</small></div>',
    '  <button type="button" id="alxAiNew" aria-label="گفتگوی جدید" title="گفتگوی جدید">+</button>',
    '  <button type="button" id="alxAiFs" aria-label="تمام‌صفحه" title="تمام‌صفحه"> ( ) </button>',
    '  <button type="button" id="alxAiClose" aria-label="بستن دستیار">✕</button>',
    '</div>',
    '<div class="chips"><button type="button" data-ai-chip="forecast">پیش‌بینی لندن</button><button type="button" data-ai-chip="procurement">ریسک خرید</button><button type="button" data-ai-chip="sources">اعتبار داده</button></div>',
    '<details class="alx-opts" id="alxAiOpts">',
    '  <summary>گزینه‌ها و عملیات</summary>',
    '  <div class="alx-optlist">',
    '    <button type="button" data-ai-chip="market">تحلیل یکپارچهٔ بازار</button>',
    '    <button type="button" data-ai-chip="news">خلاصه و تحلیل خبرها</button>',
    '    <button type="button" data-ai-chip="summary">خلاصهٔ تصویری بازار</button>',
    '    <button type="button" data-ai-chip="briefDay">خلاصهٔ روزانه</button>',
    '    <button type="button" data-ai-chip="briefWeek">خلاصهٔ هفتگی</button>',
    '    <button type="button" data-ai-chip="chart">نمودار هوشمند</button>',
    '    <button type="button" data-ai-chip="mindmap">نقشهٔ ذهنی</button>',
    '    <button type="button" data-ai-chip="data">وضعیت داده‌ها</button>',
    '    <button type="button" data-ai-chip="scenarioTree">درخت سناریو</button>',
    '    <button type="button" data-ai-chip="mindmap6">نقشهٔ ذهنی ۶ شاخه</button>',
    '    <button type="button" data-ai-chip="timeline">خط زمانی رویدادها</button>',
    '    <button type="button" data-ai-chip="flowchart">فلوچارت پایش و تصمیم</button>',
    '    <button type="button" data-ai-chip="newsnetwork">نقشهٔ شبکهٔ اخبار</button>',
    '  </div>',
    '</details>',
    '<div id="alxAiMsgs" aria-live="polite"></div>',
    '<div class="aif"><label for="alxAiMode">حالت پاسخ </label><select id="alxAiMode"><option value="agent">مستند به دادهٔ ترمینال</option><option value="chat">گفت‌وگوی مدل زبانی</option></select></div>',
    '<div class="aiin">',
    '  <textarea id="alxAiInput" rows="1" aria-label="پرسش از دستیار" placeholder="سؤال خود را بنویسید… (مثلاً: اثر افزایش قیمت آلومینا بر حاشیهٔ ذوب چقدر است؟)"></textarea>',
    '  <button type="button" id="alxAiSend">ارسال</button>',
    '</div>',
    '<div class="aif"><a href="/agent.html">میز عامل بازار و جزئیات شواهد</a></div>'
  ].join('\n');
  document.body.appendChild(panel);

  var msgsEl = panel.querySelector('#alxAiMsgs');
  var inputEl = panel.querySelector('#alxAiInput');
  var sendBtn = panel.querySelector('#alxAiSend');

  function scrollBottom() {
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  function addMessage(role, content, meta) {
    var el = document.createElement('div');
    el.className = 'msg ' + role + (meta && meta.pending ? ' pending' : '');
    if (meta && meta.pending) {
      el.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>';
    } else if (role === 'user') {
      el.textContent = content;
    } else {
      el.innerHTML = md(content) + (meta && meta.model ? '<span class="meta">' + esc(meta.model) + '</span>' : '');
    }
    msgsEl.appendChild(el);
    scrollBottom();
    return el;
  }

  function welcome() {
    if (messages.length || msgsEl.childElementCount) return;
    addMessage(
      'assistant',
      'دربارهٔ روند لندن و شانگهای، اعتبار پیش‌بینی، خبرهای مؤثر یا حاشیهٔ تبدیل بپرسید. در حالت مستند، دستیار قیمت‌ها و نتایج را از گزارش عامل می‌خواند.'
    );
  }

  function openPanel() {
    panel.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    welcome();
    setTimeout(function () { inputEl.focus(); }, 30);
  }
  function closePanel() {
    panel.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
  }
  fab.setAttribute('aria-expanded', 'false');
  fab.addEventListener('click', function () {
    if (panel.hidden) openPanel();
    else closePanel();
  });
  panel.querySelector('#alxAiClose').addEventListener('click', closePanel);
  var newBtn = panel.querySelector('#alxAiNew');
  if (newBtn) newBtn.addEventListener('click', function () {
    messages = [];
    msgsEl.innerHTML = '';
    welcome();
  });
  var fsBtn = panel.querySelector('#alxAiFs');
  if (fsBtn) fsBtn.addEventListener('click', function () {
    panel.classList.toggle('fs');
    fsBtn.textContent = panel.classList.contains('fs') ? '✕' : ' ( ) ';
  });
  // new visualization chips handlers are added in the main chip dispatcher below
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !panel.hidden && document.activeElement && document.activeElement.closest && document.activeElement.closest('#alxAiPanel')) closePanel();
  });

  function setBusy(on) {
    busy = on;
    sendBtn.disabled = on;
    var chips = panel.querySelectorAll('[data-ai-chip]');
    for (var i = 0; i < chips.length; i++) chips[i].disabled = on && chips[i].getAttribute('data-ai-chip') !== 'clear';
  }

  function history() {
    return messages.filter(function (m) { return m.role === 'user' || m.role === 'assistant'; }).slice(-8);
  }

  function clearFollowups() {
    var old = msgsEl.querySelectorAll('.alx-ai-fu');
    for (var i = 0; i < old.length; i++) old[i].remove();
  }

  function showFollowups(afterEl, list) {
    clearFollowups();
    if (!list || !list.length) return;
    var box = document.createElement('div');
    box.className = 'fu alx-ai-fu';
    box.setAttribute('aria-label', 'پرسش‌های بعدی پیشنهادی');
    for (var i = 0; i < list.length; i++) {
      (function (q) {
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('data-ai-followup', q);
        b.textContent = '↪ ' + q;
        b.title = 'پرسیدن این پرسش از دستیار';
        b.addEventListener('click', function () {
          if (busy) return;
          runTask(panel.querySelector('#alxAiMode').value, q, q);
        });
        box.appendChild(b);
      })(String(list[i]));
    }
    if (afterEl && afterEl.parentNode === msgsEl) afterEl.insertAdjacentElement('afterend', box);
    else msgsEl.appendChild(box);
  }

  function terminalStatus(focus) {
    var lines = ['| شاخص | آخرین مقدار | ۷ روز | ۳۰ روز | منبع و تاریخ |', '|---|---|---|---|---|'];
    var missing = [];
    function percent(value) {
      return Number.isFinite(value) ? value.toFixed(2) + '٪' : '—';
    }
    function append(row) {
      if (!Number.isFinite(row.latest)) {
        missing.push(row.label + ' · ' + (row.note || 'داده ندارد'));
        return;
      }
      var source = (row.src || '—') + (row.delayed ? ' (تأخیری)' : '') + ' ' + String(row.asOf || '').slice(0, 10);
      lines.push('| ' + [row.label, row.latest + ' ' + row.unit, percent(row.change7), percent(row.change30), source].join(' | ') + ' |');
    }
    focus.rows.forEach(function (row) {
      append(row);
      if (row.extra) append(row.extra);
    });
    lines.push('', 'همهٔ مقادیر از مانیتور زندهٔ ترمینال خوانده شده‌اند.');
    return { reply: lines.join('\n'), model: 'ALX · مانیتور بازار' };
  }

  // ------------------------------------------------------------------ stage timeline (minimal horizontal)
  var AI_STAGES = ['دریافت داده', 'بررسی منابع', 'تحلیل', 'نگارش پاسخ'];
  function timelineHtml(active, done) {
    var h = '<div class="alx-tl" role="status" aria-label="مرحلهٔ کار دستیار">';
    for (var i = 0; i < AI_STAGES.length; i++) {
      var st = done ? 'done' : (i < active ? 'done' : (i === active ? 'active' : ''));
      h += '<div class="alx-tl-step ' + st + '" data-step="' + i + '"><span class="alx-tl-dot"></span><span class="alx-tl-lab">' + esc(AI_STAGES[i]) + '</span></div>';
      if (i < AI_STAGES.length - 1) h += '<span class="alx-tl-link ' + ((done || i < active) ? 'done' : '') + '"></span>';
    }
    h += '</div>';
    return h;
  }
  function aiMsgShell(pending) {
    pending.innerHTML = '';
    var tl = document.createElement('div'); tl.className = 'alx-tl-box';
    var ans = document.createElement('div'); ans.className = 'alx-ans';
    var det = document.createElement('div'); det.className = 'alx-det';
    pending.appendChild(tl); pending.appendChild(ans); pending.appendChild(det);
    var st = { idx: 0, timer: 0, tl: tl, ans: ans, det: det };
    function render() { tl.innerHTML = timelineHtml(st.idx, false); }
    render();
    st.timer = setInterval(function () { if (st.idx < 2) { st.idx++; render(); } }, 1400);
    st.setStage = function (i) { i = Math.max(0, Math.min(3, Number(i) || 0)); if (i > st.idx) { st.idx = i; render(); } };
    st.setAnswer = function (html) { ans.innerHTML = html; };
    st.finish = function (opts, keepAnswer) {
      opts = opts || {};
      if (st.timer) { clearInterval(st.timer); st.timer = 0; }
      tl.innerHTML = timelineHtml(AI_STAGES.length - 1, true);
      if (!keepAnswer) ans.innerHTML = md(String(opts.reply || '').trim());
      var html = '';
      var srcs = Array.isArray(opts.sources) ? opts.sources : [];
      if (srcs.length) {
        html += '<details class="alx-ai-dd"><summary>منابع و مراجع (' + srcs.length + ')</summary><ul>';
        for (var i = 0; i < srcs.length; i++) {
          var s = srcs[i] || {};
          html += '<li>' + esc(String(s.title || s.url || '')) + (s.url ? ' <a href="' + esc(String(s.url)) + '" target="_blank" rel="noopener">' + esc(String(s.url).replace(/^https?:\/\//, '').slice(0, 52)) + '</a>' : '') + (s.provider ? '<span class="alx-src-tag">' + esc(String(s.provider)) + '</span>' : '') + '</li>';
        }
        html += '</ul></details>';
      }
      var proc = Array.isArray(opts.process) ? opts.process : [];
      if (proc.length) {
        html += '<details class="alx-ai-dd"><summary>فرایند تحلیل</summary><ol>';
        for (var j = 0; j < proc.length; j++) html += '<li>' + esc(String(proc[j])) + '</li>';
        html += '</ol></details>';
      }
      if (opts.meta) html += '<span class="meta">' + esc(String(opts.meta)) + '</span>';
      det.innerHTML = html;
    };
    return st;
  }

  function runTask(task, label, prompt, news, extra) {
    if (busy) return;
    openPanel();
    clearFollowups();
    setBusy(true);
    messages.push({ role: 'user', content: label });
    addMessage('user', label);
    var pending = addMessage('assistant', '', { pending: true });
    var payload = { task: task, prompt: prompt || '' };
    if (task === 'chat' || task === 'agent') payload.history = history().slice(0, -1);
    if (news) payload.news = news;
    if (extra) {
      for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k) && extra[k] !== undefined && extra[k] !== null) payload[k] = extra[k];
    }
    var shell = aiMsgShell(pending);
    var painted = '';
    var paintTimer = 0;
    function paint(text, streaming) {
      pending.className = 'msg assistant' + (streaming ? ' streaming' : '');
      shell.setAnswer(md(text));
      scrollBottom();
    }
    function onDelta(_chunk, full) {
      painted = full;
      shell.setStage(3);
      if (paintTimer) return;
      paintTimer = setTimeout(function () {
        paintTimer = 0;
        if (painted) paint(painted, true);
      }, 60);
    }
    function onStage(j) { if (j && typeof j.idx === 'number') shell.setStage(j.idx); }
    var response = task === 'data' ? fetchFocus().then(terminalStatus)
      : task === 'agent' ? api(payload) : apiStream(payload, onDelta, onStage);
    response
      .then(function (j) {
        if (paintTimer) { clearTimeout(paintTimer); paintTimer = 0; }
        var reply = String(j.reply || painted || '').trim() || 'پاسخی دریافت نشد.';
        messages.push({ role: 'assistant', content: reply });
        pending.className = 'msg assistant';
        shell.finish({ reply: reply, sources: j.sources, process: j.process, meta: j.model || AI_MODEL });
        var mdl = panel.querySelector('#alxAiModel');
        if (mdl && j.model) mdl.textContent = j.model;
        scrollBottom();
        showFollowups(pending, j.followups || []);
      })
      .catch(function (e) {
        if (paintTimer) { clearTimeout(paintTimer); paintTimer = 0; }
        if (shell.timer) { clearInterval(shell.timer); shell.timer = 0; }
        pending.className = 'msg error';
        pending.textContent = friendlyError(e.message);
        scrollBottom();
      })
      .then(function () {
        setBusy(false);
      });
  }

  sendBtn.addEventListener('click', function () {
    var text = (inputEl.value || '').trim();
    if (!text || busy) return;
    inputEl.value = '';
    inputEl.style.height = '';
    runTask(panel.querySelector('#alxAiMode').value, text, text);
  });
  inputEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendBtn.click();
    }
  });
  inputEl.addEventListener('input', function () {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(120, inputEl.scrollHeight) + 'px';
  });

  panel.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-ai-chip]') : null;
    if (!b) return;
    var k = b.getAttribute('data-ai-chip');
    if (k === 'clear') {
      messages = [];
      msgsEl.innerHTML = '';
      welcome();
      return;
    }
    if (k === 'forecast') runTask('agent', 'پیش‌بینی لندن', 'پیش‌بینی یک ماهه لندن');
    else if (k === 'procurement') runTask('agent', 'ریسک خرید و تولید', 'ریسک خرید آلومینا و حاشیهٔ تبدیل در ایران');
    else if (k === 'sources') runTask('agent', 'اعتبار داده‌ها', 'کیفیت داده و منابع بورس لندن و شانگهای');
    else if (k === 'market') runTask('agent', 'تحلیل یکپارچهٔ وضعیت بازار', 'روند بازار لندن و شانگهای');
    else if (k === 'news') runTask('agent', 'خلاصه و تحلیل آخرین خبرها', 'خبرها و رویدادهای مؤثر بازار');
    else if (k === 'summary') runVizSummary();
    else if (k === 'briefDay') runBrief('day');
    else if (k === 'briefWeek') runBrief('week');
    else if (k === 'chart') runViz('chart', 'نمودار هوشمند از داده‌های زنده', 'مقایسهٔ تغییر ۳۰ روزهٔ شاخص‌های متصل و مهم‌ترین یافته‌ها را به‌صورت نمودار نشان بده.');
    else if (k === 'mindmap') runViz('mindmap', 'نقشهٔ ذهنی بازار آلومینیوم', 'تصویر کلی بازار آلومینیوم و محرک‌های اصلی آن را با داده‌های زنده و اخیر نشان بده.');
    else if (k === 'scenarioTree') runScenarioTree();
    else if (k === 'mindmap6') runMindmap6();
    else if (k === 'timeline') runTimeline();
    else if (k === 'flowchart') runFlowchart();
    else if (k === 'newsnetwork') runNewsNetwork();
    else if (k === 'data') {
      runTask('data', 'وضعیت داده‌های ترمینال');
    }
  });

  // ------------------------------------------------------------------ AI chart & mind map (JSON -> SVG -> PNG)
  function vizX(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function vizIso(s) {
    return String(s == null ? '' : s).replace(/([+\-−]?[0-9۰-۹][0-9۰-۹.,:\/+\-–]*[%٪]?|[A-Za-z][A-Za-z0-9._\/+\-]*)/g, '\u2066$1\u2069');
  }
  function vizNum(n) {
    if (!isFinite(n)) return '—';
    var a = Math.abs(n);
    var d = a >= 1 ? 2 : 3;
    try { return Number(n).toLocaleString('en-US', { maximumFractionDigits: d }); } catch (e) { return String(n); }
  }
  function vizChartSvg(spec) {
    var W = 680, col = ['#155f4e', '#c98a1b', '#2b7bb9'];
    var kind = spec.kind === 'line' ? 'line' : 'bar';
    var labels = (spec.labels || []).map(String);
    var series = (spec.series || []).filter(function (s) { return s && s.values && s.values.length; });
    if (!labels.length || !series.length) {
      return '<svg xmlns="http://www.w3.org/2000/svg" width="680" height="120" viewBox="0 0 680 120" font-family="Vazirmatn, Tahoma, sans-serif" direction="rtl"><rect width="100%" height="100%" fill="#fffef9"/><text x="664" y="60" text-anchor="end" font-size="12" fill="#813e30">دادهٔ کافی برای نمودار نیست.</text></svg>';
    }
    var all = [];
    series.forEach(function (s) { s.values.forEach(function (v) { if (isFinite(+v)) all.push(+v); }); });
    var mn = Math.min.apply(null, all.concat([0])), mx = Math.max.apply(null, all.concat([0]));
    if (mn === mx) { if (mn === 0) mx = 1; else { mn -= Math.abs(mn) * 0.1 || 1; mx += Math.abs(mx) * 0.1 || 1; } }
    var pad = (mx - mn) * 0.06; mn -= pad; mx += pad;
    var body = [];
    var top = 86;
    for (var si = 0; si < series.length; si++) {
      var lx0 = W - 18 - si * 170;
      body.push('<rect x="' + (lx0 - 10) + '" y="56" width="10" height="10" rx="2" fill="' + col[si % col.length] + '"/>');
      body.push('<text x="' + (lx0 - 16) + '" y="65" text-anchor="start" font-size="10.5" fill="#1f3c34">' + vizX(vizIso(series[si].name || '')) + '</text>');
    }
    var H;
    if (kind === 'bar') {
      var rowH = series.length > 1 ? 46 : 32;
      H = top + labels.length * rowH + 34;
      var labelW = 180, plotL = 46, plotR = W - 16 - labelW - 44;
      var bx = function (v) { return plotL + ((v - mn) / (mx - mn)) * (plotR - plotL); };
      var zeroX = bx(0);
      for (var t = 0; t <= 4; t++) {
        var tv = mn + (mx - mn) * t / 4, tx = bx(tv);
        body.push('<line x1="' + tx.toFixed(1) + '" y1="' + (top - 8) + '" x2="' + tx.toFixed(1) + '" y2="' + (top + labels.length * rowH) + '" stroke="#e2ebdd" stroke-width="1"/>');
        body.push('<text x="' + tx.toFixed(1) + '" y="' + (top + labels.length * rowH + 18) + '" text-anchor="middle" font-size="9.5" fill="#536d61" direction="ltr">' + vizNum(tv) + '</text>');
      }
      body.push('<line x1="' + zeroX.toFixed(1) + '" y1="' + (top - 8) + '" x2="' + zeroX.toFixed(1) + '" y2="' + (top + labels.length * rowH) + '" stroke="#9fb3a8" stroke-width="1.2"/>');
      for (var i = 0; i < labels.length; i++) {
        var cy = top + i * rowH + rowH / 2;
        var lab = labels[i].length > 28 ? labels[i].slice(0, 27) + '…' : labels[i];
        body.push('<text x="' + (W - 16) + '" y="' + (cy + 4) + '" text-anchor="start" font-size="11" fill="#1f3c34">' + vizX(vizIso(lab)) + '</text>');
        var bw = Math.max(8, (rowH - 12) / series.length - 3);
        var startY = cy - (series.length * (bw + 3) - 3) / 2;
        for (var j = 0; j < series.length; j++) {
          var v = +series[j].values[i];
          var x0 = Math.min(zeroX, bx(v)), w = Math.max(1.5, Math.abs(bx(v) - zeroX));
          var y = startY + j * (bw + 3);
          body.push('<rect x="' + x0.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + bw.toFixed(1) + '" rx="2" fill="' + col[j % col.length] + '"/>');
          var tx2 = v >= 0 ? bx(v) + 4 : bx(v) - 4;
          body.push('<text x="' + tx2.toFixed(1) + '" y="' + (y + bw / 2 + 3.5).toFixed(1) + '" text-anchor="' + (v >= 0 ? 'start' : 'end') + '" font-size="10" fill="#1f3c34" direction="ltr">' + vizNum(v) + '</text>');
        }
      }
    } else {
      H = 340;
      var topL = 82, left = 60, right = 20, bottom = 46;
      var plotL2 = left, plotR2 = W - right, plotT = topL, plotB = H - bottom;
      var lx = function (i) { return labels.length === 1 ? (plotL2 + plotR2) / 2 : plotL2 + (i / (labels.length - 1)) * (plotR2 - plotL2); };
      var ly = function (v) { return plotT + (1 - (v - mn) / (mx - mn)) * (plotB - plotT); };
      for (var t2 = 0; t2 <= 4; t2++) {
        var v2 = mn + (mx - mn) * t2 / 4, y2 = ly(v2);
        body.push('<line x1="' + plotL2 + '" y1="' + y2.toFixed(1) + '" x2="' + plotR2 + '" y2="' + y2.toFixed(1) + '" stroke="#e2ebdd" stroke-width="1"/>');
        body.push('<text x="' + (plotL2 - 8) + '" y="' + (y2 + 3.5).toFixed(1) + '" text-anchor="end" font-size="9.5" fill="#536d61" direction="ltr">' + vizNum(v2) + '</text>');
      }
      var step = Math.max(1, Math.ceil((labels.length - 1) / 5));
      var shortLab = function (raw) {
        raw = String(raw);
        if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.slice(5);
        return raw.length > 12 ? raw.slice(0, 11) + '…' : raw;
      };
      for (var xi = 0; xi < labels.length; xi += step) {
        body.push('<text x="' + lx(xi).toFixed(1) + '" y="' + (H - 18) + '" text-anchor="middle" font-size="9.5" fill="#536d61" direction="ltr">' + vizX(shortLab(labels[xi])) + '</text>');
      }
      if ((labels.length - 1) % step !== 0) {
        body.push('<text x="' + lx(labels.length - 1).toFixed(1) + '" y="' + (H - 18) + '" text-anchor="middle" font-size="9.5" fill="#536d61" direction="ltr">' + vizX(shortLab(labels[labels.length - 1])) + '</text>');
      }
      for (var s2 = 0; s2 < series.length; s2++) {
        var pts = [];
        for (var p = 0; p < labels.length; p++) {
          var val = +series[s2].values[p];
          if (isFinite(val)) pts.push(lx(p).toFixed(1) + ',' + ly(val).toFixed(1));
        }
        if (!pts.length) continue;
        var cc = col[s2 % col.length];
        body.push('<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + cc + '" stroke-width="2" stroke-linejoin="round"/>');
        for (var q = 0; q < pts.length; q++) {
          var xy = pts[q].split(',');
          body.push('<circle cx="' + xy[0] + '" cy="' + xy[1] + '" r="2.4" fill="' + cc + '"/>');
        }
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="Vazirmatn, Tahoma, Segoe UI, sans-serif" direction="rtl">' +
      '<rect width="100%" height="100%" fill="#fffef9"/>' +
      '<text x="' + (W - 16) + '" y="26" text-anchor="start" font-size="15" font-weight="700" fill="#123d36">' + vizX(vizIso(spec.title || 'نمودار')) + '</text>' +
      (spec.subtitle ? '<text x="' + (W - 16) + '" y="43" text-anchor="start" font-size="10.5" fill="#536d61">' + vizX(vizIso(spec.subtitle)) + '</text>' : '') +
      '<line x1="16" y1="74" x2="' + (W - 16) + '" y2="74" stroke="#e2ebdd" stroke-width="1"/>' +
      body.join('') + '</svg>';
  }

  function vizWrapLines(text, maxChars) {
    var words = String(text || '').trim().split(/\s+/).filter(Boolean);
    var lines = [], cur = '', truncated = false;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      var cand = cur ? cur + ' ' + w : w;
      if (cand.length <= maxChars) { cur = cand; continue; }
      if (lines.length >= 1) { truncated = true; break; }
      if (cur) lines.push(cur);
      if (w.length > maxChars) { cur = w.slice(0, Math.max(1, maxChars - 1)) + '…'; truncated = true; }
      else cur = w;
    }
    if (cur) lines.push(cur);
    if (truncated && lines.length) {
      var last = lines[lines.length - 1];
      if (last.slice(-1) !== '…') lines[lines.length - 1] = last.slice(0, Math.max(1, maxChars - 1)) + '…';
    }
    return lines.length ? lines.slice(0, 2) : [''];
  }

  function vizMindmapSvg(spec) {
    var W = 680, col = ['#155f4e', '#c98a1b', '#2b7bb9', '#8e5aa8', '#b5562f', '#2f7d6b'];
    var widths = [180, 170, 200];
    var rights = [W - 14, W - 236, W - 452];
    var clean = function (node) {
      var o = { label: String((node && node.label) || '').trim() || '—', children: [] };
      if (node && Array.isArray(node.children)) {
        o.children = node.children.slice(0, 6).map(function (c) {
          return { label: String((c && c.label) || '').trim() || '—', children: [] };
        });
      }
      return o;
    };
    var root = { label: String(spec.title || 'نقشهٔ ذهنی').trim() || 'نقشهٔ ذهنی', children: [] };
    root.children = (Array.isArray(spec.children) ? spec.children : []).slice(0, 6).map(clean);
    var top = 42, leafH = 34, padBottom = 22;
    var yCursor = top + leafH / 2;
    var assign = function (node, depth) {
      node.depth = depth;
      var kids = node.children || [];
      if (!kids.length || depth >= 2) { node.cy = yCursor; yCursor += leafH; return node.cy; }
      var ys = kids.map(function (k) { return assign(k, depth + 1); });
      node.cy = (ys[0] + ys[ys.length - 1]) / 2;
      return node.cy;
    };
    assign(root, 0);
    var H = Math.max(220, Math.ceil(yCursor + padBottom));
    var links = [], boxes = [];
    var draw = function (node, parent, color) {
      var depth = node.depth, wr = widths[depth], xr = rights[depth], x = xr - wr;
      if (parent) {
        var px = rights[parent.depth] - widths[parent.depth], py = parent.cy;
        links.push('<path d="M ' + px.toFixed(1) + ' ' + py.toFixed(1) + ' C ' + (px - 26).toFixed(1) + ' ' + py.toFixed(1) + ', ' + (xr + 26).toFixed(1) + ' ' + node.cy.toFixed(1) + ', ' + xr.toFixed(1) + ' ' + node.cy.toFixed(1) + '" fill="none" stroke="' + color + '" stroke-width="1.5" opacity="0.65"/>');
      }
      var maxChars = Math.max(8, Math.floor((wr - 16) / 6.6));
      var lines = vizWrapLines(node.label, maxChars);
      var bh = lines.length > 1 ? 38 : 26;
      var fill = depth === 0 ? '#155f4e' : depth === 1 ? '#edf2e7' : '#fffef9';
      var stroke = depth === 0 ? '#0f4a3b' : depth === 1 ? color : '#c9d7c9';
      var tc = depth === 0 ? '#ffffff' : '#1f3c34';
      var fw = depth === 0 ? '700' : '500';
      var y = node.cy - bh / 2;
      boxes.push('<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + wr + '" height="' + bh + '" rx="8" fill="' + fill + '" stroke="' + stroke + '" stroke-width="1.2"/>');
      var cx = x + wr / 2;
      if (lines.length > 1) {
        boxes.push('<text x="' + cx.toFixed(1) + '" y="' + (node.cy - 3).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="' + fw + '" fill="' + tc + '">' + vizX(vizIso(lines[0])) + '</text>');
        boxes.push('<text x="' + cx.toFixed(1) + '" y="' + (node.cy + 10).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="' + fw + '" fill="' + tc + '">' + vizX(vizIso(lines[1])) + '</text>');
      } else {
        boxes.push('<text x="' + cx.toFixed(1) + '" y="' + (node.cy + 4).toFixed(1) + '" text-anchor="middle" font-size="11" font-weight="' + fw + '" fill="' + tc + '">' + vizX(vizIso(lines[0])) + '</text>');
      }
      var kids = node.children || [];
      for (var i = 0; i < kids.length; i++) draw(kids[i], node, depth === 0 ? col[i % col.length] : color);
    };
    draw(root, null, col[0]);
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="Vazirmatn, Tahoma, Segoe UI, sans-serif" direction="rtl">' +
      '<rect width="100%" height="100%" fill="#fffef9"/>' +
      '<text x="' + (W - 14) + '" y="22" text-anchor="start" font-size="10.5" fill="#536d61">نقشهٔ ذهنی · دادهٔ زندهٔ ترمینال</text>' +
      links.join('') + boxes.join('') + '</svg>';
  }

  function vizFilename(spec, kind) {
    var s = String((spec && spec.title) || kind).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return s || kind;
  }
  function vizDownloadSvg(svgEl, name) {
    var s = new XMLSerializer().serializeToString(svgEl);
    if (s.indexOf('xmlns=') < 0) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    var blob = new Blob([s], { type: 'image/svg+xml;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name + '.svg';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 600);
  }
  function vizDownloadPng(svgEl, name) {
    var w = parseFloat(svgEl.getAttribute('width')) || 680;
    var h = parseFloat(svgEl.getAttribute('height')) || 360;
    var clone = svgEl.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    var s = new XMLSerializer().serializeToString(clone);
    var img = new Image();
    img.onload = function () {
      var scale = 2;
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fffef9';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      try {
        canvas.toBlob(function (blob) {
          if (!blob) return;
          var url = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = url;
          a.download = name + '.png';
          document.body.appendChild(a);
          a.click();
          setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 600);
        }, 'image/png');
      } catch (e) { /* ignore canvas errors */ }
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  }
  function vizCard(kind, spec) {
    var card = document.createElement('div');
    card.className = 'alx-viz';
    var box = document.createElement('div');
    box.className = 'viz-box';
    box.innerHTML = kind === 'chart' ? vizChartSvg(spec) : vizMindmapSvg(spec);
    card.appendChild(box);
    var svgEl = box.querySelector('svg');
    var tools = document.createElement('div');
    tools.className = 'viz-tools';
    var name = vizFilename(spec, kind);
    var b1 = document.createElement('button');
    b1.type = 'button';
    b1.textContent = '⬇ دانلود PNG';
    b1.title = 'ذخیرهٔ تصویر PNG';
    b1.addEventListener('click', function () { vizDownloadPng(svgEl, name); });
    var b2 = document.createElement('button');
    b2.type = 'button';
    b2.textContent = '⬇ دانلود SVG';
    b2.title = 'ذخیرهٔ فایل برداری SVG';
    b2.addEventListener('click', function () { vizDownloadSvg(svgEl, name); });
    tools.appendChild(b1);
    tools.appendChild(b2);
    card.appendChild(tools);
    try { card.appendChild(badgeStrip(kind === 'chart' ? '' : 'lme_3m', kind === 'chart' ? spec : null)); } catch (e) { /* badges are optional */ }
    return card;
  }
  function runViz(task, label, prompt) {
    if (busy) return;
    openPanel();
    clearFollowups();
    setBusy(true);
    messages.push({ role: 'user', content: label });
    addMessage('user', label);
    var pending = addMessage('assistant', '', { pending: true });
    var shell = aiMsgShell(pending);
    api({ task: task, prompt: prompt || '' })
      .then(function (j) {
        var spec = task === 'chart' ? j.chart : j.mindmap;
        if (!spec) throw new Error(j.error || 'خروجی تصویری دریافت نشد.');
        pending.className = 'msg assistant vizmsg';
        shell.finish({ sources: j.sources, process: j.process, meta: j.fallback ? 'دادهٔ زندهٔ ترمینال (پشتوانه)' : (j.model || AI_MODEL) }, true);
        shell.ans.innerHTML = '';
        shell.ans.appendChild(vizCard(task, spec));
        var note = String(spec.note || '').trim();
        if (note) {
          var p = document.createElement('div');
          p.className = 'viz-note';
          p.innerHTML = md(note);
          shell.ans.appendChild(p);
        }
        messages.push({ role: 'assistant', content: (task === 'chart' ? '[نمودار] ' : '[نقشهٔ ذهنی] ') + String(spec.title || '') + (note ? ' — ' + note : '') });
        scrollBottom();
        showFollowups(pending, task === 'chart'
          ? ['تحلیل یکپارچهٔ بازار را بده', 'دلیل بیشترین تغییر ۳۰ روزه چیست؟']
          : ['تحلیل یکپارچهٔ بازار را بده', 'وضعیت داده‌های ترمینال را بگو']);
      })
      .catch(function (e) {
        if (shell.timer) { clearInterval(shell.timer); shell.timer = 0; }
        pending.className = 'msg error';
        pending.textContent = friendlyError(e.message);
        scrollBottom();
      })
      .then(function () { setBusy(false); });
  }
  function runVizSummary() {
    if (busy) return;
    openPanel();
    clearFollowups();
    setBusy(true);
    var label = 'خلاصهٔ تصویری بازار';
    messages.push({ role: 'user', content: label });
    addMessage('user', label);
    var pending = addMessage('assistant', '', { pending: true });
    var shell = aiMsgShell(pending);
    api({ task: 'summary' })
      .then(function (j) {
        var chart = j.chart, map = j.mindmap;
        if (!chart || !map) throw new Error(j.error || 'خروجی تصویری دریافت نشد.');
        pending.className = 'msg assistant vizmsg';
        shell.finish({ sources: j.sources, process: j.process, meta: j.fallback ? 'دادهٔ زندهٔ ترمینال (پشتوانه)' : (j.model || AI_MODEL) }, true);
        shell.ans.innerHTML = '';
        var parts = [];
        [['chart', chart], ['mindmap', map]].forEach(function (pair) {
          var kind = pair[0], spec = pair[1];
          shell.ans.appendChild(vizCard(kind, spec));
          var note = String(spec.note || '').trim();
          if (note) {
            var p = document.createElement('div');
            p.className = 'viz-note';
            p.innerHTML = md(note);
            shell.ans.appendChild(p);
          }
          parts.push((kind === 'chart' ? '[نمودار] ' : '[نقشهٔ ذهنی] ') + String(spec.title || '') + (note ? ' — ' + note : ''));
        });
        messages.push({ role: 'assistant', content: parts.join('\n') });
        scrollBottom();
        showFollowups(pending, ['تحلیل یکپارچهٔ بازار را بده', 'نمودار خطی روند ۳۰ روزهٔ LME 3M را بده']);
      })
      .catch(function (e) {
        if (shell.timer) { clearInterval(shell.timer); shell.timer = 0; }
        pending.className = 'msg error';
        pending.textContent = friendlyError(e.message);
        scrollBottom();
      })
      .then(function () { setBusy(false); });
  }

  // ------------------------------------------------------------------ new visualizations (scenario tree, mindmap 6, timeline, flowchart, news network)
  function fetchFocus() {
    return fetch('/api/focus', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function fetchNews() {
    return fetch('/api/news?limit=60', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function vizWrap(label, inner) {
    openPanel();
    clearFollowups();
    setBusy(true);
    messages.push({ role: 'user', content: label });
    addMessage('user', label);
    var pending = addMessage('assistant', '', { pending: true });
    return { pending: pending };
  }
  function wireDrilldown(root) {
    if (!root) return;
    var nodes = root.querySelectorAll('[data-explain]');
    for (var i = 0; i < nodes.length; i++) {
      (function (el) {
        el.style.cursor = 'pointer';
        el.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var type = el.getAttribute('data-explain');
          if (type === 'key') {
            if (window.__alxExplainKey) window.__alxExplainKey(el.getAttribute('data-key'), el.getAttribute('data-label'));
          } else if (type === 'news') {
            if (window.__alxExplainNews) window.__alxExplainNews(el.getAttribute('data-title'));
          } else if (type === 'topic') {
            if (window.__alxExplainTopic) window.__alxExplainTopic(el.getAttribute('data-topic'));
          }
        });
      })(nodes[i]);
    }
  }
  function finishViz(pending, html, msg) {
    pending.className = 'msg assistant vizmsg';
    pending.innerHTML = timelineHtml(AI_STAGES.length - 1, true) + '<div class="alx-ans">' + html + '</div>';
    wireDrilldown(pending);
    messages.push({ role: 'assistant', content: msg || '[تصویری]' });
    scrollBottom();
    setBusy(false);
  }
  function failViz(pending, e) {
    pending.className = 'msg error';
    pending.textContent = friendlyError(e && e.message ? e.message : String(e));
    scrollBottom();
    setBusy(false);
  }

  function svgEl(tag) { return document.createElementNS('http://www.w3.org/2000/svg', tag); }
  function svgText(x, y, txt, opts) {
    var t = svgEl('text');
    t.setAttribute('x', x); t.setAttribute('y', y);
    t.setAttribute('font-size', (opts && opts.size) || 11);
    t.setAttribute('fill', (opts && opts.color) || '#1f3c34');
    if (opts && opts.anchor) t.setAttribute('text-anchor', opts.anchor);
    t.textContent = txt;
    return t;
  }
  function svgRect(x, y, w, h, fill, stroke) {
    var r = svgEl('rect');
    r.setAttribute('x', x); r.setAttribute('y', y); r.setAttribute('width', w); r.setAttribute('height', h);
    r.setAttribute('rx', 8); r.setAttribute('fill', fill || '#fffef9');
    if (stroke) r.setAttribute('stroke', stroke);
    return r;
  }

  function runScenarioTree() {
    var ctx = vizWrap('درخت سناریو', '');
    var pending = ctx.pending;
    fetchFocus().then(function (f) {
      var rows = (f && f.rows) || [];
      var ok = rows.filter(function (r) { return r.status === 'ok'; });
      var byKey = {}; ok.forEach(function (r) { byKey[r.key] = r; });
      var lme = byKey['lme_3m'] || byKey['LME_3M'];
      var base = (lme && lme.latest != null) ? lme.latest : '—';
      var c7 = (lme && lme.change7 != null) ? lme.change7 : 0;
      var svg = svgEl('svg');
      svg.setAttribute('viewBox', '0 0 520 300'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '300');
      // root
      var rrect = svgRect(210, 10, 100, 32, '#175d51');
      rrect.setAttribute('data-explain', 'topic'); rrect.setAttribute('data-topic', 'بازار آلومینیوم');
      svg.appendChild(rrect);
      var rt = svgText(260, 30, 'بازار آلومینیوم', { size: 12, color: '#fff', anchor: 'middle' }); svg.appendChild(rt);
      // branches
      var branches = [
        { x: 60, label: 'پایه (Base)', cond: 'LME=' + base, out: 'حاشیه حفظ', color: '#2b7bb9' },
        { x: 210, label: 'صعودی (Bull)', cond: 'LME>' + base + ' & 7d>0', out: 'حاشیه بهبود', color: '#12855b' },
        { x: 360, label: 'نزولی (Bear)', cond: 'LME<' + base + ' & 7d<0', out: 'افت حاشیه', color: '#c8433a' }
      ];
      branches.forEach(function (b) {
        // line from root
        var line = svgEl('line');
        line.setAttribute('x1', 260); line.setAttribute('y1', 42); line.setAttribute('x2', b.x + 50); line.setAttribute('y2', 90);
        line.setAttribute('stroke', '#999'); line.setAttribute('stroke-width', 1.5);
        svg.appendChild(line);
        var brect = svgRect(b.x, 90, 100, 30, b.color);
        brect.setAttribute('data-explain', 'topic'); brect.setAttribute('data-topic', b.label);
        svg.appendChild(brect);
        svg.appendChild(svgText(b.x + 50, 110, b.label, { size: 11, color: '#fff', anchor: 'middle' }));
        svg.appendChild(svgText(b.x + 50, 135, b.cond, { size: 9, anchor: 'middle' }));
        svg.appendChild(svgText(b.x + 50, 150, '→ ' + b.out, { size: 9, anchor: 'middle' }));
      });
      var note = document.createElement('div'); note.className = 'viz-note';
      note.textContent = 'شاخص‌های فعال: ' + ok.length + ' · LME 3M تغییر ۷ روزه: ' + c7 + '٪';
      var wrap = document.createElement('div'); wrap.className = 'alx-viz';
      var title = document.createElement('div'); title.style.fontWeight = '800'; title.style.marginBottom = '6px'; title.textContent = 'درخت سناریو (پایه / صعودی / نزولی)';
      wrap.appendChild(title); wrap.appendChild(svg); wrap.appendChild(note);
      finishViz(pending, wrap.outerHTML, '[درخت سناریو] پایه/صعودی/نزولی');
    }).catch(function (e) { failViz(pending, e); });
  }

  function runMindmap6() {
    var ctx = vizWrap('نقشهٔ ذهنی ۶ شاخه', '');
    var pending = ctx.pending;
    Promise.all([fetchFocus(), fetchNews()]).then(function (res) {
      var f = res[0];
      var rows = (f && f.rows) || [];
      var ok = rows.filter(function (r) { return r.status === 'ok'; });
      var byKey = {}; ok.forEach(function (r) { byKey[r.key] = r; });
      var branches = [
        { label: 'عرضه', keys: ['lme_stock', 'shfe_ao', 'shfe_ao_offer'] },
        { label: 'تقاضا', keys: ['lme_3m', 'lme_cash'] },
        { label: 'انرژی', keys: [] },
        { label: 'سیاست', keys: [] },
        { label: 'ارز', keys: ['us_rate', 'ust10'] },
        { label: 'ریسک', keys: [] }
      ];
      var svg = svgEl('svg');
      svg.setAttribute('viewBox', '0 0 600 420'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '420');
      // root center
      var rrect = svgRect(250, 185, 100, 34, '#175d51');
      rrect.setAttribute('data-explain', 'topic'); rrect.setAttribute('data-topic', 'بازار آلومینیوم');
      svg.appendChild(rrect);
      svg.appendChild(svgText(300, 207, 'بازار آلومینیوم', { size: 12, color: '#fff', anchor: 'middle' }));
      var cx = 300, cy = 202;
      var radius = 150;
      branches.forEach(function (b, i) {
        var ang = (i / branches.length) * Math.PI * 2 - Math.PI / 2;
        var bx = cx + Math.cos(ang) * radius;
        var by = cy + Math.sin(ang) * radius;
        // line
        var ln = svgEl('line'); ln.setAttribute('x1', cx); ln.setAttribute('y1', cy); ln.setAttribute('x2', bx); ln.setAttribute('y2', by);
        ln.setAttribute('stroke', '#999'); ln.setAttribute('stroke-width', 1.5); svg.appendChild(ln);
        var brect = svgRect(bx - 45, by - 14, 90, 28, '#2b7bb9');
        brect.setAttribute('data-explain', 'topic'); brect.setAttribute('data-topic', b.label);
        svg.appendChild(brect);
        svg.appendChild(svgText(bx, by + 4, b.label, { size: 11, color: '#fff', anchor: 'middle' }));
        // sub-branches
        var subs = b.keys.length ? b.keys : ['در حال رصد'];
        subs.slice(0, 4).forEach(function (k, j) {
          var r = (k === 'در حال رصد') ? null : byKey[k];
          var txt = r ? (r.label + ': ' + r.latest) : 'در حال رصد';
          var sAng = ang + (j - (subs.length - 1) / 2) * 0.25;
          var sx = bx + Math.cos(sAng) * 70;
          var sy = by + Math.sin(sAng) * 70;
          var sl = svgEl('line'); sl.setAttribute('x1', bx); sl.setAttribute('y1', by); sl.setAttribute('x2', sx); sl.setAttribute('y2', sy);
          sl.setAttribute('stroke', '#ccc'); sl.setAttribute('stroke-width', 1); svg.appendChild(sl);
          var nodeFill = r ? '#edf2e7' : '#f6e2dc';
          var srect = svgRect(sx - 40, sy - 11, 80, 22, nodeFill, '#999');
          if (r) { srect.setAttribute('data-explain', 'key'); srect.setAttribute('data-key', r.key); srect.setAttribute('data-label', r.label); }
          else { srect.setAttribute('data-explain', 'topic'); srect.setAttribute('data-topic', b.label); }
          svg.appendChild(srect);
          svg.appendChild(svgText(sx, sy + 3, String(txt).slice(0, 16), { size: 9, anchor: 'middle' }));
        });
      });
      var note = document.createElement('div'); note.className = 'viz-note';
      note.textContent = 'شاخص‌های فعال: ' + ok.length + ' · شاخه‌های در حال رصد.';
      var wrap = document.createElement('div'); wrap.className = 'alx-viz';
      var title = document.createElement('div'); title.style.fontWeight = '800'; title.style.marginBottom = '6px'; title.textContent = 'نقشهٔ ذهنی — ریشه: بازار آلومینیوم';
      wrap.appendChild(title); wrap.appendChild(svg); wrap.appendChild(note);
      finishViz(pending, wrap.outerHTML, '[نقشهٔ ذهنی ۶ شاخه]');
    }).catch(function (e) { failViz(pending, e); });
  }

  function runTimeline() {
    var ctx = vizWrap('خط زمانی رویدادها', '');
    var pending = ctx.pending;
    fetchNews().then(function (d) {
      var items = (d && d.items) || [];
      var svgH = Math.max(120, items.slice(0, 16).length * 46 + 20);
      var svg = svgEl('svg');
      svg.setAttribute('viewBox', '0 0 520 ' + svgH); svg.setAttribute('width', '100%'); svg.setAttribute('height', svgH);
      // vertical line
      var vl = svgEl('line'); vl.setAttribute('x1', 24); vl.setAttribute('y1', 10); vl.setAttribute('x2', 24); vl.setAttribute('y2', svgH - 10);
      vl.setAttribute('stroke', '#175d51'); vl.setAttribute('stroke-width', 2); svg.appendChild(vl);
      items.slice(0, 16).forEach(function (it, i) {
        var y = 20 + i * 46;
        var dot = svgEl('circle'); dot.setAttribute('cx', 24); dot.setAttribute('cy', y); dot.setAttribute('r', 5); dot.setAttribute('fill', '#175d51'); svg.appendChild(dot);
        var when = it.t ? new Date(it.t).toISOString().slice(0, 10) : '';
        var ttl = svgText(36, y - 2, (when || '—') + ' · ' + String(it.title || '').slice(0, 46), { size: 10 });
        ttl.setAttribute('data-explain', 'news'); ttl.setAttribute('data-title', it.title || '');
        svg.appendChild(ttl);
        svg.appendChild(svgText(36, y + 12, String(it.src || ''), { size: 9, color: '#536d61' }));
      });
      if (!items.length) svg.appendChild(svgText(36, 30, 'خبری یافت نشد.', { size: 11 }));
      var wrap = document.createElement('div'); wrap.className = 'alx-viz';
      var title = document.createElement('div'); title.style.fontWeight = '800'; title.style.marginBottom = '6px'; title.textContent = 'خط زمانی رویدادها';
      wrap.appendChild(title); wrap.appendChild(svg);
      finishViz(pending, wrap.outerHTML, '[خط زمانی رویدادها]');
    }).catch(function (e) { failViz(pending, e); });
  }

  function runFlowchart() {
    var ctx = vizWrap('فلوچارت پایش و تصمیم', '');
    var pending = ctx.pending;
    fetchFocus().then(function (f) {
      var rows = (f && f.rows) || [];
      var ok = rows.filter(function (r) { return r.status === 'ok'; });
      var svg = svgEl('svg');
      svg.setAttribute('viewBox', '0 0 520 360'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '360');
      var steps = [
        { y: 20, text: 'پایش: LME 3M، آلومینا، ارز، موجودی', fill: '#175d51', color: '#fff' },
        { y: 90, text: 'تغییر ۷ روزه > +۲٪؟', fill: '#c98a1b', color: '#fff', diamond: true },
        { y: 170, text: 'بله → بررسی تقاضا و حاشیه', fill: '#12855b', color: '#fff' },
        { y: 230, text: 'خیر → بررسی عرضه و ریسک', fill: '#c8433a', color: '#fff' },
        { y: 300, text: 'واگرایی منبع (DIV) → تأیید منبع دوم', fill: '#2b7bb9', color: '#fff' }
      ];
      steps.forEach(function (s, i) {
        if (s.diamond) {
          var pts = (260) + ',' + (s.y) + ' ' + (310) + ',' + (s.y + 25) + ' ' + (260) + ',' + (s.y + 50) + ' ' + (210) + ',' + (s.y + 25);
          var poly = svgEl('polygon'); poly.setAttribute('points', pts); poly.setAttribute('fill', s.fill);
          poly.setAttribute('data-explain', 'topic'); poly.setAttribute('data-topic', s.text);
          svg.appendChild(poly);
        } else {
          var fcRect = svgRect(160, s.y, 200, 32, s.fill);
          fcRect.setAttribute('data-explain', 'topic'); fcRect.setAttribute('data-topic', s.text);
          svg.appendChild(fcRect);
        }
        svg.appendChild(svgText(260, s.y + 20, s.text, { size: 10, color: s.color, anchor: 'middle' }));
        if (i < steps.length - 1) {
          var al = svgEl('line'); al.setAttribute('x1', 260); al.setAttribute('y1', s.y + (s.diamond ? 50 : 32)); al.setAttribute('x2', 260); al.setAttribute('y2', steps[i + 1].y);
          al.setAttribute('stroke', '#999'); al.setAttribute('stroke-width', 1.5); al.setAttribute('marker-end', 'url(#arrow)'); svg.appendChild(al);
        }
      });
      // arrow marker
      var defs = svgEl('defs');
      var marker = svgEl('marker'); marker.setAttribute('id', 'arrow'); marker.setAttribute('markerWidth', '10'); marker.setAttribute('markerHeight', '10'); marker.setAttribute('refX', '5'); marker.setAttribute('refY', '5'); marker.setAttribute('orient', 'auto');
      var mp = svgEl('path'); mp.setAttribute('d', 'M0,0 L10,5 L0,10 z'); mp.setAttribute('fill', '#999'); marker.appendChild(mp); defs.appendChild(marker); svg.appendChild(defs);
      var note = document.createElement('div'); note.className = 'viz-note';
      note.textContent = 'شاخص‌های فعال: ' + ok.length;
      var wrap = document.createElement('div'); wrap.className = 'alx-viz';
      var title = document.createElement('div'); title.style.fontWeight = '800'; title.style.marginBottom = '6px'; title.textContent = 'فلوچارت پایش و تصمیم';
      wrap.appendChild(title); wrap.appendChild(svg); wrap.appendChild(note);
      finishViz(pending, wrap.outerHTML, '[فلوچارت پایش و تصمیم]');
    }).catch(function (e) { failViz(pending, e); });
  }

  function runNewsNetwork() {
    var ctx = vizWrap('نقشهٔ شبکهٔ اخبار', '');
    var pending = ctx.pending;
    Promise.all([fetchFocus(), fetchNews()]).then(function (res) {
      var f = res[0], n = res[1];
      var items = (n && n.items) || [];
      var rows = (f && f.rows) || [];
      var ok = rows.filter(function (r) { return r.status === 'ok'; });
      var svg = svgEl('svg');
      svg.setAttribute('viewBox', '0 0 560 400'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '400');
      // topics center column
      var topicKeys = {
        'عرضه': ['supply','export','smelter','production','inventory','stock','عرضه','تولید','صادرات','موجودی'],
        'تقاضا': ['demand','import','consumption','demand','تقاضا','واردات','مصرف'],
        'انرژی': ['energy','power','electricity','gas','coal','انرژی','برق','گاز','ذغال'],
        'سیاست': ['policy','tariff','sanction','trade','tax','سیاست','تعرفه','تحریم','تجارت'],
        'ارز': ['fx','currency','dollar','yuan','exchange','rate','ارز','دلار','یوان','نرخ'],
        'ریسک': ['risk','war','geopolitic','crisis','risk','ریسک','جنگ','بحران']
      };
      var topics = ['عرضه', 'تقاضا', 'انرژی', 'سیاست', 'ارز', 'ریسک'];
      function topicOf(title) {
        var t = String(title || '').toLowerCase();
        for (var k in topicKeys) {
          var words = topicKeys[k];
          for (var w = 0; w < words.length; w++) {
            if (t.indexOf(words[w].toLowerCase()) >= 0) return k;
          }
        }
        return 'ریسک';
      }
      // map topic -> focus indicator key
      var topicIndicator = {
        'عرضه': 'lme_stock',
        'تقاضا': 'lme_3m',
        'انرژی': null,
        'سیاست': null,
        'ارز': 'us_rate',
        'ریسک': 'lme_cash'
      };
      // news nodes left
      var newsSlice = items.slice(0, 8);
      newsSlice.forEach(function (it, i) {
        var y = 20 + i * 44;
        var nrect = svgRect(10, y, 160, 24, '#edf2e7', '#999');
        nrect.setAttribute('data-explain', 'news'); nrect.setAttribute('data-title', it.title || '');
        svg.appendChild(nrect);
        svg.appendChild(svgText(90, y + 16, String(it.title || '').slice(0, 24), { size: 9, anchor: 'middle' }));
        var tp = topicOf(it.title);
        var ti = topics.indexOf(tp);
        if (ti < 0) ti = 0;
        var ty = 20 + ti * 52 + 12;
        var ln = svgEl('line'); ln.setAttribute('x1', 170); ln.setAttribute('y1', y + 12); ln.setAttribute('x2', 220); ln.setAttribute('y2', ty);
        ln.setAttribute('stroke', '#ccc'); ln.setAttribute('stroke-width', 1); svg.appendChild(ln);
      });
      // topic nodes middle
      topics.forEach(function (tp, i) {
        var y = 20 + i * 52;
        var trect = svgRect(220, y, 90, 24, '#c98a1b');
        trect.setAttribute('data-explain', 'topic'); trect.setAttribute('data-topic', tp);
        svg.appendChild(trect);
        svg.appendChild(svgText(265, y + 16, tp, { size: 10, color: '#fff', anchor: 'middle' }));
        // line to indicator if exists
        var indKey = topicIndicator[tp];
        var r = indKey ? (ok.filter(function (x) { return x.key === indKey; })[0]) : null;
        if (r) {
          var iy = y + 12;
          var ln2 = svgEl('line'); ln2.setAttribute('x1', 310); ln2.setAttribute('y1', iy); ln2.setAttribute('x2', 370); ln2.setAttribute('y2', iy);
          ln2.setAttribute('stroke', '#ccc'); ln2.setAttribute('stroke-width', 1); svg.appendChild(ln2);
          var irect = svgRect(370, y, 170, 24, '#175d51');
          irect.setAttribute('data-explain', 'key'); irect.setAttribute('data-key', r.key); irect.setAttribute('data-label', r.label);
          svg.appendChild(irect);
          svg.appendChild(svgText(455, y + 16, String(r.label + ': ' + r.latest).slice(0, 26), { size: 9, color: '#fff', anchor: 'middle' }));
        } else {
          svg.appendChild(svgText(330, y + 16, 'بدون شاخص متصل', { size: 9, color: '#536d61' }));
        }
      });
      var note = document.createElement('div'); note.className = 'viz-note';
      note.textContent = 'اخبار: ' + items.length + ' · شاخص‌های فعال: ' + ok.length;
      var wrap = document.createElement('div'); wrap.className = 'alx-viz';
      var title = document.createElement('div'); title.style.fontWeight = '800'; title.style.marginBottom = '6px'; title.textContent = 'نقشهٔ شبکهٔ اخبار (خبر → موضوع → شاخص)';
      wrap.appendChild(title); wrap.appendChild(svg); wrap.appendChild(note);
      finishViz(pending, wrap.outerHTML, '[نقشهٔ شبکهٔ اخبار]');
    }).catch(function (e) { failViz(pending, e); });
  }

  // ------------------------------------------------------------------ market panel shortcut
  var focusObserver = null;
  function enhanceFocus() {
    var bar = document.querySelector('#alxF .fh .fa');
    if (!bar) return;
    if (!bar.querySelector('#alxAiFocusBtn')) {
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'alxAiFocusBtn';
      b.textContent = '✦ تحلیل هوشمند';
      b.title = 'تحلیل یکپارچهٔ شاخص‌های همین جدول با هوش مصنوعی';
      b.addEventListener('click', function () {
        runTask('market', 'تحلیل یکپارچهٔ شاخص‌های مانیتور بازار', '');
      });
      bar.insertBefore(b, bar.firstChild);
    }
    if (!bar.querySelector('#alxAiCmpBtn')) {
      var cb = document.createElement('button');
      cb.type = 'button';
      cb.id = 'alxAiCmpBtn';
      cb.textContent = 'مقایسه (۰)';
      cb.title = 'مقایسهٔ نرمال‌شدهٔ شاخص‌های انتخاب‌شده با هوش مصنوعی';
      cb.disabled = true;
      cb.addEventListener('click', function () { openCompareFromSelection(); });
      bar.insertBefore(cb, document.getElementById('alxAiFocusBtn'));
      updateCmpBtn();
    }
    var host = document.getElementById('alxF');
    if (host && !document.getElementById('alxAnoms')) {
      var rank = host.querySelector('.rank');
      var box = document.createElement('div');
      box.id = 'alxAnoms';
      box.className = 'alx-insights alx-smart';
      box.innerHTML = '<div class="alx-ins-h"><b>ناهنجاری‌های زندهٔ بازار (AI)</b><span><small id="alxAnomMeta">در حال بررسی دادهٔ زنده…</small> <button type="button" id="alxAnomR">به‌روزرسانی</button></span></div><div id="alxAnomList"></div>';
      if (rank && rank.parentNode === host) host.insertBefore(box, rank.nextSibling);
      else host.appendChild(box);
      var rbtn = document.getElementById('alxAnomR');
      if (rbtn) rbtn.addEventListener('click', loadAnomalies);
      loadAnomalies();
    }
    var note = document.getElementById('alxFnote');
    if (note && note.getAttribute('data-ai-hint') !== '1') {
      note.setAttribute('data-ai-hint', '1');
      note.insertAdjacentHTML('beforeend', '<span class="alx-hint">روی هر ردیف بزنید تا دکمهٔ «توضیح بده» ظاهر شود؛ برای مقایسه، چند ردیف را تیک بزنید. روی هر نقطهٔ نمودار بزنید تا «چرا این‌جا؟» را ببینید.</span>');
    }
  }

  // ------------------------------------------------------------------ explain row / chart point
  function focusRowsList() {
    try {
      if (typeof ALXF !== 'undefined' && ALXF.data && ALXF.data.rows) return ALXF.data.rows;
    } catch (e) { /* ignore */ }
    return [];
  }

  function focusRowLabel(key) {
    var rows = focusRowsList();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].key) === String(key)) return String(rows[i].label || key);
    }
    var el = null;
    try { el = document.querySelector('#alxTb [data-k="' + String(key).replace(/"/g, '\\"') + '"]'); } catch (e) { /* ignore */ }
    var tr = el && el.closest ? el.closest('tr') : null;
    var td = tr ? tr.querySelector('td') : null;
    if (td) {
      var clone = td.cloneNode(true);
      var bs = clone.querySelectorAll('button');
      for (var j = 0; j < bs.length; j++) bs[j].remove();
      return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return String(key || '');
  }

  function explainRow(key, id, label) {
    var nm = label || focusRowLabel(key) || key || id || 'شاخص';
    var extra = { target: 'row' };
    if (key) extra.key = key;
    if (id) extra.id = id;
    runTask('explain', 'توضیح شاخص: ' + nm, '', null, extra);
  }

  function explainPoint(key, id, date, label, win) {
    var nm = label || focusRowLabel(key) || key || id || 'شاخص';
    var extra = { target: 'point', date: date, window: win || 30 };
    if (key) extra.key = key;
    if (id) extra.id = id;
    runTask('explain', 'توضیح نقطهٔ نمودار: ' + nm + ' — ' + date, '', null, extra);
  }

  // Global bridge so SVG nodes rendered via innerHTML can trigger explain.
  try { window.__alxExplainKey = function (key, label) {
    var nm = label || key || 'شاخص';
    function fallback() {
      runTask('chat', 'توضیح شاخص: ' + nm, 'شاخص «' + nm + '» را بر پایهٔ دادهٔ زندهٔ ترمینال توضیح بده: وضعیت فعلی، علت تغییرات، مقایسه با دیگر شاخص‌ها، منبع و تازگی داده، و معنای آن برای بازار آلومینیوم.');
    }
    var rows = focusRowsList();
    function handle(rs) {
      var row = null;
      for (var i = 0; i < (rs || []).length; i++) { if (String(rs[i].key) === String(key)) { row = rs[i]; break; } }
      if (row && String(row.status) === 'ok') { explainRow(key, null, label || (row.label || key)); }
      else { fallback(); }
    }
    if (rows && rows.length) { handle(rows); }
    else {
      fetch('/api/focus', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (f) { handle((f && f.rows) || []); }).catch(fallback);
    }
  }; } catch (e) { /* ignore */ }
  try { window.__alxExplainNews = function (title) {
    var t = String(title || '').trim();
    var label = t ? ('توضیح رویداد/خبر: ' + t) : 'توضیح رویداد';
    var prompt = t
      ? ('خبر/رویداد: «' + t + '». این رویداد را بر پایهٔ دادهٔ زندهٔ ترمینال و آخرین خبرها توضیح بده: پیامد احتمالی بر بازار آلومینیوم/آلومینا، شاخص‌های مرتبط، و موارد نیازمند پایش. فقط از داده‌های ارائه‌شده استفاده کن.')
      : 'یکی از رویدادهای/خبرهای اخیر را بر پایهٔ دادهٔ زندهٔ ترمینال توضیح بده.';
    runTask('chat', label, prompt);
  }; } catch (e) { /* ignore */ }
  try { window.__alxExplainTopic = function (topic) {
    var tp = String(topic || '').trim();
    var label = tp ? ('توضیح موضوع: ' + tp) : 'توضیح موضوع';
    var prompt = tp
      ? ('موضوع «' + tp + '» را بر پایهٔ دادهٔ زندهٔ ترمینال توضیح بده: وضعیت مرتبط در شاخص‌ها، محرک‌ها، ریسک‌ها، و موارد نیازمند پایش. فقط از داده‌های ارائه‌شده استفاده کن.')
      : 'یکی از موضوعات بازار آلومینیوم را بر پایهٔ دادهٔ زندهٔ ترمینال توضیح بده.';
    runTask('chat', label, prompt);
  }; } catch (e) { /* ignore */ }

  // Adds a small AI button to each connected row of the focus monitor (#alxF).
  function enhanceFocusRows() {
    var tb = document.getElementById('alxTb');
    if (!tb) return;
    var trs = tb.querySelectorAll('tr');
    for (var i = 0; i < trs.length; i++) {
      var tr = trs[i];
      if (tr.classList.contains('sub') || tr.classList.contains('off')) continue;
      if (tr.querySelector('.alx-ai-rowbtn')) continue;
      var keyEl = tr.querySelector('.big[data-k]') || tr.querySelector('[data-k]');
      if (!keyEl) continue;
      var key = keyEl.getAttribute('data-k') || '';
      if (!key) continue;
      var td = tr.querySelector('td');
      if (!td) continue;
      var label = '';
      if (td.firstChild && td.firstChild.nodeType === 3) label = String(td.firstChild.textContent || '').trim();
      if (!label) label = focusRowLabel(key);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'alx-ai-rowbtn';
      btn.setAttribute('data-ai-row', key);
      btn.setAttribute('data-ai-label', label);
      btn.title = 'توضیح این شاخص با هوش مصنوعی بر پایهٔ دادهٔ زنده';
      btn.textContent = 'توضیح بده';
      td.appendChild(btn);
      if (!tr.querySelector('.alx-cmp-chk')) {
        var chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.className = 'alx-cmp-chk';
        chk.setAttribute('data-k', key);
        chk.setAttribute('data-label', label);
        chk.title = 'انتخاب برای مقایسه';
        chk.checked = !!cmpSel[key];
        td.insertBefore(chk, td.firstChild);
      }
    }
  }

  // Adds a small AI button to each row of the WEI market monitor (#weiTable).
  function enhanceWeiRows() {
    var tb = document.getElementById('weiTable');
    if (!tb) return;
    var trs = tb.querySelectorAll('tbody tr[data-row]');
    for (var i = 0; i < trs.length; i++) {
      var tr = trs[i];
      if (tr.querySelector('.alx-ai-rowbtn')) continue;
      var id = tr.getAttribute('data-row') || '';
      var cell = tr.querySelector('td.sym');
      if (!id || !cell) continue;
      var shortEl = cell.querySelector('b');
      var smallEl = cell.querySelector('small');
      var label = ((shortEl ? shortEl.textContent : '') + (smallEl ? ' — ' + smallEl.textContent : '')).trim() || id;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'alx-ai-rowbtn';
      btn.setAttribute('data-ai-row-instrument', id);
      btn.setAttribute('data-ai-label', label);
      btn.title = 'توضیح این شاخص با هوش مصنوعی بر پایهٔ دادهٔ زنده';
      btn.textContent = '✦';
      cell.appendChild(btn);
    }
  }

  // GP chart: the hover tooltip holds the nearest date, so read it on click.
  function explainGpPoint() {
    var wrap = document.getElementById('gpChart');
    var sel = document.getElementById('gpSel');
    var id = sel ? sel.value : '';
    if (!wrap || !id) return;
    var tip = wrap.querySelector('.t-tip');
    var b = tip ? tip.querySelector('b') : null;
    var txt = b ? String(b.textContent || '').trim() : '';
    var titleEl = document.getElementById('gpTitle');
    var label = String((titleEl && titleEl.textContent) || '').replace(/^GP\s*⟩\s*/, '').trim() || id;
    if (/^\d{4}-\d{2}-\d{2}$/.test(txt)) explainPoint('', id, txt, label, 30);
    else explainRow('', id, label);
  }

  // Capture phase: handles AI buttons before the dashboard's own row/chart click handlers.
  document.addEventListener(
    'click',
    function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      var rb = t.closest('.alx-ai-rowbtn');
      if (rb) {
        e.preventDefault();
        e.stopPropagation();
        var fk = rb.getAttribute('data-ai-row');
        var fi = rb.getAttribute('data-ai-row-instrument');
        if (fk) explainRow(fk, '', rb.getAttribute('data-ai-label') || '');
        else if (fi) explainRow('', fi, rb.getAttribute('data-ai-label') || '');
        return;
      }
      var pt = t.closest('[data-pt-k]');
      if (pt) {
        e.preventDefault();
        e.stopPropagation();
        var key = pt.getAttribute('data-pt-k') || '';
        var date = pt.getAttribute('data-pt-d') || '';
        var win = 30;
        try {
          if (typeof ALXF !== 'undefined' && ALXF.sel) win = ALXF.sel.win === 7 ? 7 : 30;
        } catch (err) { /* ignore */ }
        if (key && date) {
          var rect = pt.getBoundingClientRect();
          showWhyBtn(rect.left + rect.width / 2, rect.top, function () { explainPoint(key, '', date, focusRowLabel(key), win); });
        }
        return;
      }
      if (t.closest('#gpChart .ov')) {
        showWhyBtn(e.clientX || 120, e.clientY || 120, function () { explainGpPoint(); });
      }
    },
    true
  );

  // ------------------------------------------------------------------ news enhancements
  var newsRegistry = {};
  var newsObserver = null;
  var articleCache = {};
  var translateAllBusy = false;

  function findNewsItemByTitle(title) {
    try {
      var list = window.ALX_UI && typeof window.ALX_UI.getNews === 'function' ? window.ALX_UI.getNews() : [];
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].title || '').trim() === title) return list[i];
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function showTrans(item, text, isErr) {
    var old = item.querySelector(':scope > .alx-ai-trans');
    if (old) old.remove();
    var box = document.createElement('div');
    box.className = 'alx-ai-trans' + (isErr ? ' err' : '');
    if (isErr) box.textContent = text;
    else box.innerHTML = md(text);
    var tools = item.querySelector(':scope > .alx-ai-tools');
    if (tools && tools.parentNode === item) item.insertBefore(box, tools.nextSibling);
    else item.appendChild(box);
  }

  function newsUrlOf(item, reg) {
    if (reg && /^https?:\/\//i.test(String(reg.url || ''))) return String(reg.url);
    var a = item.querySelector('a[href]');
    if (a && /^https?:\/\//i.test(a.href)) return a.href;
    return '';
  }

  function placeNewsBox(item, box) {
    var tools = item.querySelector(':scope > .alx-ai-tools');
    if (tools && tools.parentNode === item) item.insertBefore(box, tools.nextSibling);
    else item.appendChild(box);
  }

  function renderArticleBox(item, data) {
    var old = item.querySelector(':scope > .alx-ai-article');
    if (old) old.remove();
    var box = document.createElement('div');
    box.className = 'alx-ai-article';
    var srcLabel = ({ firecrawl: 'Firecrawl', tavily: 'Tavily', direct: 'دریافت مستقیم', none: '—' })[data.source] || '—';
    var meta = document.createElement('span');
    meta.className = 'alx-ai-meta';
    meta.textContent = 'متن کامل خبر · ' + srcLabel + ' · ' + (data.chars || String(data.text || '').length) + ' نویسه' + (data.truncated ? ' · کوتاه‌شده' : '');
    box.appendChild(meta);
    var pre = document.createElement('div');
    pre.className = 'alx-ai-arttext';
    pre.textContent = String(data.text || '');
    box.appendChild(pre);
    if (data.translation) {
      var tmeta = document.createElement('span');
      tmeta.className = 'alx-ai-meta';
      tmeta.textContent = 'ترجمهٔ فارسی متن کامل · ' + String(data.model || 'دستیار هوشمند') + (data.provider ? ' · ' + data.provider : '');
      box.appendChild(tmeta);
      var tr = document.createElement('div');
      tr.className = 'alx-ai-arttrans';
      tr.textContent = String(data.translation);
      box.appendChild(tr);
    } else {
      var tb = document.createElement('button');
      tb.type = 'button';
      tb.setAttribute('data-ai-act', 'article-translate');
      tb.textContent = 'ترجمه متن کامل';
      box.appendChild(tb);
    }
    placeNewsBox(item, box);
  }

  function showArticleError(item, msg) {
    var old = item.querySelector(':scope > .alx-ai-article');
    if (old) old.remove();
    var box = document.createElement('div');
    box.className = 'alx-ai-article err';
    box.textContent = msg;
    placeNewsBox(item, box);
  }

  async function loadArticle(item, translate, btn) {
    if (!item) return;
    var title = item.getAttribute('data-ai-title') || '';
    if (!title) return;
    var reg = newsRegistry[title] || { title: title, summary: '', src: '', url: '' };
    var url = newsUrlOf(item, reg);
    if (!url) {
      showArticleError(item, 'پیوند این خبر ثبت نشده است؛ متن کامل در دسترس نیست.');
      return;
    }
    var cached = articleCache[url];
    if (cached && (!translate || cached.translation)) {
      renderArticleBox(item, cached);
      return;
    }
    if (btn) {
      if (btn.classList.contains('busy')) return;
      btn.classList.add('busy');
      btn.disabled = true;
    }
    var oldText = btn ? btn.textContent : '';
    if (btn) btn.textContent = translate ? 'در حال ترجمه…' : 'در حال دریافت…';
    try {
      var response = await fetch('/api/news/article', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url, title: title, translate: !!translate })
      });
      var j = null;
      try { j = await response.json(); } catch (e) { j = null; }
      if (!j) throw new Error('پاسخ نامعتبر از سرور (HTTP ' + response.status + ')');
      if (!response.ok) throw new Error(j.error || j.detail || ('HTTP ' + response.status));
      if (cached) j = Object.assign({}, cached, j);
      articleCache[url] = j;
      renderArticleBox(item, j);
    } catch (e) {
      showArticleError(item, friendlyError(e.message));
    } finally {
      if (btn) {
        btn.classList.remove('busy');
        btn.disabled = false;
        btn.textContent = oldText || (translate ? 'ترجمه متن کامل' : 'متن کامل');
      }
    }
  }

  function ensureTranslateAll() {
    if (document.getElementById('alxAiTranslateAll')) return;
    var list = document.getElementById('newsList');
    if (!list || !list.parentNode) return;
    var tools = list.parentNode.querySelector('.t-tools');
    if (!tools) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'alxAiTranslateAll';
    btn.title = 'ترجمهٔ همهٔ خبرهای استخراج‌شده با هوش مصنوعی';
    btn.textContent = 'ترجمه همه';
    btn.addEventListener('click', function () { translateAllNews(btn); });
    tools.insertBefore(btn, tools.firstChild);
  }

  async function translateOneNews(item, reg, title) {
    var cache = loadTransCache();
    if (cache[title]) {
      showTrans(item, cache[title], false);
      return { ok: true, cached: true };
    }
    var lastError = null;
    for (var attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await new Promise(function (r) { setTimeout(r, 900); });
      try {
        var j = await api({ task: 'translate', news: [{ title: reg.title, summary: reg.summary || '', src: reg.src || '' }] });
        var reply = String(j.reply || '').trim();
        if (!reply) throw new Error('پاسخی دریافت نشد.');
        cache = loadTransCache();
        cache[title] = reply;
        saveTransCache(cache);
        showTrans(item, reply, false);
        return { ok: true };
      } catch (e) {
        lastError = e;
        if (/ALX_FREEAI_KEY is not set/.test(String(e.message || ''))) break;
      }
    }
    return { ok: false, error: lastError };
  }

  async function translateAllNews(btn) {
    if (translateAllBusy) return;
    var list = document.getElementById('newsList');
    if (!list) return;
    var nodes = list.querySelectorAll('.news-item');
    var items = [];
    for (var n = 0; n < nodes.length; n++) {
      var t = nodes[n].getAttribute('data-ai-title') || '';
      if (t) items.push({ el: nodes[n], title: t, reg: newsRegistry[t] || { title: t, summary: '', src: '' } });
    }
    if (!items.length) return;
    translateAllBusy = true;
    btn.disabled = true;
    var total = items.length, done = 0, ok = 0, failed = 0, lastErr = '', stop = false, cursor = 0;
    async function worker() {
      while (!stop && cursor < items.length) {
        var it = items[cursor++];
        btn.textContent = 'ترجمه ' + Math.min(done + 1, total) + ' از ' + total + '…';
        var res = await translateOneNews(it.el, it.reg, it.title);
        done++;
        if (res.ok) ok++;
        else {
          failed++;
          lastErr = friendlyError(res.error && res.error.message ? res.error.message : String(res.error));
          showTrans(it.el, lastErr, true);
          if (/ALX_FREEAI_KEY is not set|کلید هوش مصنوعی/.test(String(res.error && res.error.message ? res.error.message : ''))) stop = true;
        }
        btn.textContent = 'ترجمه ' + Math.min(done, total) + ' از ' + total + '…';
      }
    }
    await Promise.all([worker(), worker()]);
    btn.textContent = failed ? 'ترجمه همه (' + ok + ' موفق، ' + failed + ' ناموفق)' : 'ترجمه همه';
    btn.title = failed ? lastErr : 'ترجمهٔ همهٔ خبرهای استخراج‌شده با هوش مصنوعی';
    btn.disabled = false;
    translateAllBusy = false;
  }

  async function translateNews(btn) {
    var item = btn.closest('.news-item');
    if (!item) return;
    var title = item.getAttribute('data-ai-title') || '';
    if (!title) return;
    var reg = newsRegistry[title] || { title: title, summary: '', src: '' };
    var cache = loadTransCache();
    var cached = cache[title];
    if (cached) {
      showTrans(item, cached, false);
      return;
    }
    if (btn.classList.contains('busy')) return;
    btn.classList.add('busy');
    btn.disabled = true;
    var oldText = btn.textContent;
    btn.textContent = 'در حال ترجمه…';
    try {
      var j = await api({ task: 'translate', news: [{ title: reg.title, summary: reg.summary || '', src: reg.src || '' }] });
      var reply = String(j.reply || '').trim();
      if (!reply) throw new Error('پاسخی دریافت نشد.');
      cache[title] = reply;
      saveTransCache(cache);
      showTrans(item, reply, false);
    } catch (e) {
      showTrans(item, friendlyError(e.message), true);
    } finally {
      btn.classList.remove('busy');
      btn.disabled = false;
      btn.textContent = oldText;
    }
  }

  function analyzeNews(btn) {
    var item = btn.closest('.news-item');
    if (!item) return;
    var title = item.getAttribute('data-ai-title') || '';
    if (!title) return;
    var reg = newsRegistry[title] || { title: title, summary: '', src: '' };
    var prompt = 'خبر زیر را از دید بازار آلومینیوم و آلومینا تحلیل کن؛ پیامدهای احتمالی، بازیگران اثرپذیر و ریسک‌ها را توضیح بده:\nعنوان: ' + reg.title + (reg.summary ? '\nخلاصه: ' + reg.summary : '');
    runTask('chat', 'تحلیل خبر: ' + title, prompt);
  }

  function enhanceNews() {
    var list = document.getElementById('newsList');
    if (!list) return;
    ensureTranslateAll();
    var items = list.querySelectorAll('.news-item');
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item.getAttribute('data-ai-done') === '1') continue;
      var titleEl = null;
      for (var c = 0; c < item.children.length; c++) {
        var ch = item.children[c];
        if ((ch.tagName === 'A' || ch.tagName === 'SPAN') && !ch.classList.contains('tag')) {
          titleEl = ch;
          break;
        }
      }
      if (!titleEl) continue;
      var title = (titleEl.textContent || '').trim();
      if (!title) continue;
      item.setAttribute('data-ai-done', '1');
      item.setAttribute('data-ai-title', title);
      var srcEl = item.querySelector('small');
      var regItem = findNewsItemByTitle(title);
      var linkEl = item.querySelector('a[href]');
      var regUrl = regItem && /^https?:\/\//i.test(String(regItem.url || '')) ? String(regItem.url) :
        (linkEl && /^https?:\/\//i.test(linkEl.href) ? linkEl.href : '');
      newsRegistry[title] = {
        title: title,
        summary: regItem ? String(regItem.sum || regItem.summary || '') : '',
        src: regItem ? String(regItem.src || '') : (srcEl ? (srcEl.firstChild && srcEl.firstChild.textContent || '').trim() : ''),
        url: regUrl
      };
      var tools = document.createElement('span');
      tools.className = 'alx-ai-tools';
      var tr = document.createElement('button');
      tr.type = 'button';
      tr.setAttribute('data-ai-act', 'translate');
      tr.title = 'ترجمهٔ فارسی و پیامد بازار';
      tr.textContent = 'ترجمه';
      var ar = document.createElement('button');
      ar.type = 'button';
      ar.setAttribute('data-ai-act', 'article');
      ar.title = 'استخراج و نمایش متن کامل خبر';
      ar.textContent = 'متن کامل';
      var an = document.createElement('button');
      an.type = 'button';
      an.setAttribute('data-ai-act', 'analyze');
      an.title = 'تحلیل خبر با دستیار هوشمند';
      an.textContent = 'تحلیل';
      tools.appendChild(tr);
      tools.appendChild(ar);
      tools.appendChild(an);
      var small = item.querySelector('small');
      if (small && small.parentNode === item) small.appendChild(tools);
      else item.appendChild(tools);
      var cache = loadTransCache();
      if (cache[title]) showTrans(item, cache[title], false);
      if (regUrl && articleCache[regUrl]) renderArticleBox(item, articleCache[regUrl]);
    }
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-ai-act]') : null;
    if (!btn) return;
    var act = btn.getAttribute('data-ai-act');
    if (act === 'translate') translateNews(btn);
    else if (act === 'article') loadArticle(btn.closest('.news-item'), false, btn);
    else if (act === 'article-translate') loadArticle(btn.closest('.news-item'), true, btn);
    else if (act === 'analyze') analyzeNews(btn);
  });

  // ------------------------------------------------------------------ smart data interaction (rows, points, anomalies, compare, margin, brief)
  var cmpSel = {};
  var whyBtnEl = null;
  var lastAnomalies = [];
  var CMP_COLORS = ['#155f4e', '#c98a1b', '#2b7bb9', '#8e5aa8', '#b5562f', '#2f7d6b', '#7a8b2f', '#b03060'];
  var ANOM_TAGS = { jump: 'پرش قیمت', corr: 'شکست همبستگی', div: 'DIV واگرایی منابع' };
  var WF_LABELS = ['قیمت مرجع', 'پریمیوم/دیسکانت', 'مخارج فروش', 'آلومینا', 'برق', 'آند', 'سایر تولید', 'مالی', 'اعتبار جانبی', 'حاشیه'];

  function liveFocus() {
    try { if (typeof ALXF !== 'undefined' && ALXF.data) return ALXF.data; } catch (e) { /* ignore */ }
    return null;
  }
  function fmtAge(iso) {
    var t = Date.parse(String(iso || ''));
    if (!isFinite(t)) return '—';
    var mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (mins < 1) return 'همین حالا';
    if (mins < 60) return mins + ' دقیقه پیش';
    var h = Math.round(mins / 60);
    if (h < 24) return h + ' ساعت پیش';
    return Math.round(h / 24) + ' روز پیش';
  }
  function sparkInner(values, w, h) {
    var vs = [];
    for (var i = 0; i < (values || []).length; i++) { var v = Number(values[i]); if (isFinite(v)) vs.push(v); }
    if (vs.length < 2) return '';
    var mn = Math.min.apply(null, vs), mx = Math.max.apply(null, vs), sp = mx - mn || 1, pts = [];
    for (var j = 0; j < vs.length; j++) {
      var x = 1 + (j / (vs.length - 1)) * (w - 2);
      var y = h - 1 - ((vs[j] - mn) / sp) * (h - 2);
      pts.push(x.toFixed(1) + ',' + y.toFixed(1));
    }
    return '<polyline points="' + pts.join(' ') + '" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"></polyline>';
  }
  function trendPct(values) {
    var vs = [];
    for (var i = 0; i < (values || []).length; i++) { var v = Number(values[i]); if (isFinite(v)) vs.push(v); }
    if (vs.length < 2 || !(vs[0] > 0)) return NaN;
    return ((vs[vs.length - 1] - vs[0]) / vs[0]) * 100;
  }
  function focusStats() {
    var f = liveFocus(), rows = (f && f.rows) || [], ok = 0;
    for (var i = 0; i < rows.length; i++) if (rows[i].status === 'ok') ok++;
    return { rows: rows, ok: ok, total: rows.length, gen: (f && f.generatedAt) || '' };
  }
  // Visual AI badge strip: mini sparkline + trend color + data freshness + data quality.
  function badgeStrip(key, chartSpec) {
    var el = document.createElement('span');
    el.className = 'alx-badges';
    var st = focusStats(), rows = st.rows, row = null, i, j;
    if (key) { for (i = 0; i < rows.length; i++) if (String(rows[i].key) === key && rows[i].status === 'ok') { row = rows[i]; break; } }
    if (!row) { for (j = 0; j < rows.length; j++) if (String(rows[j].key) === 'lme_3m' && rows[j].status === 'ok') { row = rows[j]; break; } }
    if (!row) { for (i = 0; i < rows.length; i++) if (rows[i].status === 'ok') { row = rows[i]; break; } }
    var vals = null, lab = '';
    if (chartSpec && chartSpec.series && chartSpec.series[0] && chartSpec.series[0].values && chartSpec.series[0].values.length > 1) {
      vals = chartSpec.series[0].values; lab = chartSpec.series[0].name || chartSpec.title || '';
    } else if (row && row.series30 && row.series30.length > 1) {
      vals = row.series30.map(function (p) { return +p[1]; }); lab = row.label || '';
    }
    var html = '';
    if (vals) {
      var tr = trendPct(vals);
      if (isFinite(tr)) html += '<span class="alx-bd ' + (tr >= 0 ? 'up' : 'dn') + '"><svg class="alx-sp" viewBox="0 0 44 14" preserveAspectRatio="none">' + sparkInner(vals, 44, 14) + '</svg>' + esc(String(lab).slice(0, 26)) + ' · ' + (tr > 0 ? '+' : '') + tr.toFixed(1) + '٪</span>';
    }
    if (row) html += '<span class="alx-bd">تازگی: ' + esc(String(row.src || '—')) + ' · ' + fmtAge(row.asOf) + '</span>';
    else html += '<span class="alx-bd">تازگی داده: ' + (st.gen ? fmtAge(st.gen) : '—') + '</span>';
    if (st.total) html += '<span class="alx-bd">کیفیت داده: ' + st.ok + '/' + st.total + ' متصل</span>';
    el.innerHTML = html;
    return el;
  }

  // Floating «چرا این‌جا؟» button next to a clicked chart point.
  function hideWhyBtn() { if (whyBtnEl && whyBtnEl.parentNode) whyBtnEl.parentNode.removeChild(whyBtnEl); whyBtnEl = null; }
  function showWhyBtn(x, y, cb) {
    hideWhyBtn();
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'alx-why-btn';
    b.textContent = 'چرا این‌جا؟';
    b.style.left = Math.max(8, Math.min((window.innerWidth || 1000) - 120, x - 40)) + 'px';
    b.style.top = Math.max(8, Math.min((window.innerHeight || 700) - 44, y - 38)) + 'px';
    b.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); hideWhyBtn(); cb(); });
    document.body.appendChild(b);
    whyBtnEl = b;
    setTimeout(function () {
      function onDoc(ev) {
        if (whyBtnEl && ev.target && ev.target.closest && ev.target.closest('.alx-why-btn')) return;
        hideWhyBtn();
        document.removeEventListener('click', onDoc, true);
      }
      document.addEventListener('click', onDoc, true);
    }, 0);
  }

  // Focus rows: click a row to reveal its «توضیح بده» button; tick rows to compare them.
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var tb = document.getElementById('alxTb');
    if (!tb || !tb.contains(t)) return;
    if (t.closest('button,a,input,[data-k],.alx-ai-rowbtn,.alx-cmp-chk')) return;
    var tr = t.closest('tr');
    if (!tr || tr.classList.contains('sub') || tr.classList.contains('off')) return;
    var was = tr.classList.contains('alx-row-sel');
    var sel = tb.querySelectorAll('tr.alx-row-sel');
    for (var i = 0; i < sel.length; i++) sel[i].classList.remove('alx-row-sel');
    if (!was) tr.classList.add('alx-row-sel');
  }, true);
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.classList || !t.classList.contains('alx-cmp-chk')) return;
    var k = t.getAttribute('data-k');
    if (!k) return;
    if (t.checked) cmpSel[k] = true; else delete cmpSel[k];
    updateCmpBtn();
  });
  function cmpKeys() {
    var out = [];
    for (var k in cmpSel) if (Object.prototype.hasOwnProperty.call(cmpSel, k) && cmpSel[k]) out.push(k);
    return out;
  }
  function updateCmpBtn() {
    var b = document.getElementById('alxAiCmpBtn');
    if (!b) return;
    var n = cmpKeys().length;
    b.textContent = 'مقایسه (' + n + ')';
    b.disabled = n < 2;
  }

  // Live anomalies from /api/anomalies, each with an AI probable-cause button.
  function loadAnomalies() {
    var list = document.getElementById('alxAnomList');
    if (!list) return;
    fetch('/api/anomalies', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      lastAnomalies = (j && j.anomalies) || [];
      renderAnomalies();
    }).catch(function (e) {
      var meta = document.getElementById('alxAnomMeta');
      if (meta) meta.textContent = 'دریافت ناهنجاری‌ها ناموفق: ' + (e && e.message ? e.message : 'خطا');
    });
  }
  function renderAnomalies() {
    var list = document.getElementById('alxAnomList'), meta = document.getElementById('alxAnomMeta');
    if (!list) return;
    if (meta) meta.textContent = (lastAnomalies.length ? lastAnomalies.length + ' مورد' : 'موردی نیست') + ' · بررسی ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    if (!lastAnomalies.length) {
      list.innerHTML = '<small>ناهنجاری فعالی در دادهٔ زنده پیدا نشد (پرش قیمت، شکست همبستگی، واگرایی منابع).</small>';
      return;
    }
    var html = '';
    for (var i = 0; i < lastAnomalies.length; i++) {
      var a = lastAnomalies[i];
      html += '<div class="alx-an"><div class="alx-an-main"><b><span class="tag ' + esc(a.kind) + '">' + esc(ANOM_TAGS[a.kind] || a.kind) + '</span>' + esc(a.title || '') + '</b><small>' + esc(a.detail || '') + '</small></div>' +
        '<button type="button" data-alx-anom="' + i + '">توضیح علت احتمالی</button><div class="alx-an-out" data-alx-anom-out="' + i + '"></div></div>';
    }
    list.innerHTML = html;
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-alx-anom]') : null;
    if (!b) return;
    var idx = parseInt(b.getAttribute('data-alx-anom'), 10);
    var a = lastAnomalies[idx];
    if (!a || b.disabled) return;
    var out = document.querySelector('[data-alx-anom-out="' + idx + '"]');
    if (!out) return;
    b.disabled = true;
    var old = b.textContent;
    b.textContent = 'در حال تحلیل…';
    out.classList.add('on');
    out.innerHTML = '<small>در حال تحلیل با ' + esc(AI_MODEL) + '…</small>';
    api({ task: 'anomaly', id: a.id, key: a.key, kind: a.kind, date: a.date || '', key2: a.key2 || '' }).then(function (j) {
      out.innerHTML = '';
      out.appendChild(badgeStrip(a.key, null));
      var d = document.createElement('div');
      d.innerHTML = md(j.reply || '');
      out.appendChild(d);
    }).catch(function (err) {
      out.innerHTML = '<small>' + esc(friendlyError(err.message)) + '</small>';
    }).then(function () { b.disabled = false; b.textContent = old; });
  });

  // Normalized comparison chart: % change of each series from its first point.
  function normChartSvg(list) {
    var W = 760, H = 300, L = 54, R = 22, T = 16, B = 32;
    var all = [], tMin = Infinity, tMax = -Infinity, prepped = [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i], base = s.pts.length ? s.pts[0][1] : 0;
      if (!(base > 0)) continue;
      var vals = s.pts.map(function (p) { return ((p[1] / base) - 1) * 100; });
      prepped.push({ label: s.label, color: s.color, pts: s.pts, vals: vals });
      for (var k = 0; k < s.pts.length; k++) {
        var tt = Date.parse(s.pts[k][0]);
        if (isFinite(tt)) { if (tt < tMin) tMin = tt; if (tt > tMax) tMax = tt; }
        if (isFinite(vals[k])) all.push(vals[k]);
      }
    }
    if (!prepped.length || !isFinite(tMin) || !isFinite(tMax) || !(tMax > tMin)) return '<div class="note">دادهٔ کافی برای نمودار مقایسه نیست.</div>';
    var mn = Math.min.apply(null, all.concat([0])), mx = Math.max.apply(null, all.concat([0]));
    if (mn === mx) { mn -= 1; mx += 1; }
    var pad = (mx - mn) * 0.1; mn -= pad; mx += pad;
    var X = function (t) { return L + ((t - tMin) / (tMax - tMin)) * (W - L - R); };
    var Y = function (v) { return T + (1 - (v - mn) / (mx - mn)) * (H - T - B); };
    var g = [];
    for (var gi = 0; gi <= 4; gi++) {
      var gv = mn + (mx - mn) * gi / 4, gy = Y(gv);
      g.push('<line x1="' + L + '" y1="' + gy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(1) + '" stroke="#e2ebdd" stroke-width="1"></line>');
      g.push('<text x="' + (L - 7) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="10" fill="#536d61" direction="ltr">' + (gv > 0 ? '+' : '') + gv.toFixed(1) + '٪</text>');
    }
    if (mn < 0 && mx > 0) g.push('<line x1="' + L + '" y1="' + Y(0).toFixed(1) + '" x2="' + (W - R) + '" y2="' + Y(0).toFixed(1) + '" stroke="#9fb3a8" stroke-width="1" stroke-dasharray="4 4"></line>');
    for (var di = 0; di <= 4; di++) {
      var dt = tMin + (tMax - tMin) * di / 4;
      g.push('<text x="' + X(dt).toFixed(1) + '" y="' + (H - 9) + '" text-anchor="' + (di === 0 ? 'start' : di === 4 ? 'end' : 'middle') + '" font-size="10" fill="#536d61" direction="ltr">' + new Date(dt).toISOString().slice(5, 10) + '</text>');
    }
    for (var pi = 0; pi < prepped.length; pi++) {
      var sp = prepped[pi], xy = [];
      for (var qi = 0; qi < sp.pts.length; qi++) {
        var tx = Date.parse(sp.pts[qi][0]);
        if (isFinite(tx) && isFinite(sp.vals[qi])) xy.push([X(tx), Y(sp.vals[qi])]);
      }
      if (xy.length < 2) continue;
      g.push('<polyline points="' + xy.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '" fill="none" stroke="' + sp.color + '" stroke-width="2" stroke-linejoin="round"></polyline>');
      var end = xy[xy.length - 1], lastV = sp.vals[sp.vals.length - 1];
      g.push('<circle cx="' + end[0].toFixed(1) + '" cy="' + end[1].toFixed(1) + '" r="3" fill="' + sp.color + '"></circle>');
      g.push('<text x="' + (end[0] + 6).toFixed(1) + '" y="' + (end[1] + 3.5).toFixed(1) + '" font-size="10.5" font-weight="700" fill="' + sp.color + '" direction="ltr">' + (lastV > 0 ? '+' : '') + lastV.toFixed(1) + '٪</text>');
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="نمودار مقایسهٔ نرمال‌شده">' + g.join('') + '</svg>';
  }
  function ensureCompareModal() {
    var m = document.getElementById('alxCompare');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'alxCompare';
    m.hidden = true;
    m.innerHTML = '<div class="cx" role="dialog" aria-modal="true"><div class="cx-h"><div><b>مقایسهٔ نرمال‌شدهٔ شاخص‌ها</b><small>درصد تغییر هر شاخص از اولین نقطهٔ بازهٔ ۳۰ روزه · خط‌چین نقطهٔ صفر</small></div><button type="button" id="alxCompareX">بستن</button></div><div id="alxCompareBadges"></div><div class="cx-chart" id="alxCompareChart"></div><div class="cx-leg" id="alxCompareLeg"></div><div class="cx-ai" id="alxCompareAi"></div></div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) closeCompare(); });
    var x = m.querySelector('#alxCompareX');
    if (x) x.addEventListener('click', closeCompare);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !m.hidden) closeCompare(); });
    return m;
  }
  function closeCompare() { var m = document.getElementById('alxCompare'); if (m) m.hidden = true; }
  function openCompareFromSelection() {
    var keys = cmpKeys();
    if (keys.length >= 2) openCompare(keys);
  }
  function openCompare(keys) {
    var rows = (liveFocus() && liveFocus().rows) || [], list = [];
    for (var i = 0; i < keys.length; i++) {
      var r = rows.filter(function (x) { return String(x.key) === String(keys[i]); })[0];
      if (r && r.status === 'ok' && r.series30 && r.series30.length > 1) {
        list.push({ key: r.key, label: r.label, unit: r.unit, color: CMP_COLORS[list.length % CMP_COLORS.length], pts: r.series30.map(function (p) { return [String(p[0]).slice(0, 10), +p[1]]; }), row: r });
      }
    }
    if (list.length < 2) return;
    var m = ensureCompareModal();
    m.hidden = false;
    var badges = m.querySelector('#alxCompareBadges');
    badges.innerHTML = '';
    badges.appendChild(badgeStrip(list[0].key, null));
    m.querySelector('#alxCompareChart').innerHTML = normChartSvg(list);
    m.querySelector('#alxCompareLeg').innerHTML = list.map(function (s) {
      var c7 = s.row.change7, c30 = s.row.change30;
      return '<span class="alx-bd"><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + s.color + '"></i>' + esc(s.label) + ' · ۷ روزه ' + (c7 === null || c7 === undefined ? '—' : (c7 > 0 ? '+' : '') + c7 + '٪') + ' · ۳۰ روزه ' + (c30 === null || c30 === undefined ? '—' : (c30 > 0 ? '+' : '') + c30 + '٪') + '</span>';
    }).join('');
    var aiBox = m.querySelector('#alxCompareAi');
    aiBox.innerHTML = '<small>در حال تحلیل دلیل واگرایی با ' + esc(AI_MODEL) + '…</small>';
    api({ task: 'compare', keys: list.map(function (s) { return s.key; }) }).then(function (j) {
      aiBox.innerHTML = '<b style="font-size:12px">دلیل واگرایی / هم‌جهتی (AI)</b>';
      aiBox.appendChild(badgeStrip(list[0].key, null));
      var d = document.createElement('div');
      d.innerHTML = md(j.reply || '');
      aiBox.appendChild(d);
    }).catch(function (err) {
      aiBox.innerHTML = '<small>' + esc(friendlyError(err.message)) + '</small>';
    });
  }

  // ------------------------------------------------------------------ daily / weekly automatic brief
  var BRIEF_KEY = 'alx.ai.briefs.v1';
  function saveBrief(entry) {
    try {
      var a = JSON.parse(localStorage.getItem(BRIEF_KEY) || '[]');
      if (!Array.isArray(a)) a = [];
      a.unshift(entry);
      localStorage.setItem(BRIEF_KEY, JSON.stringify(a.slice(0, 20)));
      return true;
    } catch (e) { return false; }
  }
  function downloadText(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 600);
  }
  function briefHtml(period, text, model) {
    return '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>خلاصهٔ ' + (period === 'week' ? 'هفتگی' : 'روزانه') + ' بازار آلومینیوم</title>' +
      '<style>body{font-family:Vazirmatn,Tahoma,sans-serif;line-height:1.95;max-width:860px;margin:24px auto;padding:0 16px;color:#1f3c34;background:#fffef9}table{width:100%;border-collapse:collapse;font-size:12.5px;margin:8px 0}td,th{border:1px solid #c9d7c9;padding:4px 7px;text-align:right}th{background:#edf2e7}h1{font-size:19px}small{color:#536d61}</style></head><body>' + md(text) + '<hr><small>تولید با ' + esc(model || AI_MODEL) + ' · ' + esc(new Date().toISOString()) + ' · دادهٔ زندهٔ ترمینال آلومینیوم</small></body></html>';
  }
  function runBrief(period) {
    if (busy) return;
    openPanel();
    clearFollowups();
    setBusy(true);
    var week = period === 'week';
    var label = week ? 'خلاصهٔ هفتگی خودکار بازار و اخبار' : 'خلاصهٔ روزانهٔ خودکار بازار و اخبار';
    messages.push({ role: 'user', content: label });
    addMessage('user', label);
    var pending = addMessage('assistant', '', { pending: true });
    var shell = aiMsgShell(pending);
    var painted = '', paintTimer = 0;
    function paint(text, streaming) {
      pending.className = 'msg assistant' + (streaming ? ' streaming' : '');
      shell.setAnswer(md(text));
      scrollBottom();
    }
    apiStream({ task: 'brief', period: week ? 'week' : 'day' }, function (_chunk, full) {
      painted = full;
      shell.setStage(3);
      if (paintTimer) return;
      paintTimer = setTimeout(function () { paintTimer = 0; if (painted) paint(painted, true); }, 80);
    }, function (j) { if (j && typeof j.idx === 'number') shell.setStage(j.idx); }).then(function (j) {
      if (paintTimer) { clearTimeout(paintTimer); paintTimer = 0; }
      var reply = String(j.reply || painted || '').trim() || 'پاسخی دریافت نشد.';
      messages.push({ role: 'assistant', content: reply });
      pending.className = 'msg assistant';
      shell.finish({ reply: reply, sources: j.sources, process: j.process, meta: j.model || AI_MODEL });
      var meta = shell.det.querySelector('.meta');
      if (meta && meta.parentNode) meta.parentNode.insertBefore(badgeStrip('', null), meta);
      else shell.det.appendChild(badgeStrip('', null));
      var entry = { ts: new Date().toISOString(), period: week ? 'week' : 'day', model: j.model || AI_MODEL, text: reply };
      var bar = document.createElement('div');
      bar.className = 'alx-brief-actions';
      var bSave = document.createElement('button');
      bSave.type = 'button';
      bSave.textContent = 'ذخیره';
      bSave.addEventListener('click', function () {
        if (saveBrief(entry)) { bSave.textContent = 'ذخیره شد ✓'; bSave.disabled = true; }
        else bSave.textContent = 'ذخیره ناموفق';
      });
      var bMd = document.createElement('button');
      bMd.type = 'button';
      bMd.textContent = '⬇ دانلود Markdown';
      bMd.addEventListener('click', function () {
        downloadText('brief-' + entry.period + '-' + entry.ts.slice(0, 10) + '.md', '# خلاصهٔ ' + (week ? 'هفتگی' : 'روزانه') + ' بازار آلومینیوم — ' + entry.ts.slice(0, 10) + '\n\n' + reply + '\n\n---\nمدل: ' + entry.model + '\n', 'text/markdown;charset=utf-8');
      });
      var bHtml = document.createElement('button');
      bHtml.type = 'button';
      bHtml.textContent = '⬇ دانلود HTML';
      bHtml.addEventListener('click', function () {
        downloadText('brief-' + entry.period + '-' + entry.ts.slice(0, 10) + '.html', briefHtml(entry.period, reply, entry.model), 'text/html;charset=utf-8');
      });
      bar.appendChild(bSave); bar.appendChild(bMd); bar.appendChild(bHtml);
      pending.appendChild(bar);
      scrollBottom();
      showFollowups(pending, j.followups || []);
    }).catch(function (e) {
      if (paintTimer) { clearTimeout(paintTimer); paintTimer = 0; }
      if (shell.timer) { clearInterval(shell.timer); shell.timer = 0; }
      pending.className = 'msg error';
      pending.textContent = friendlyError(e.message);
      scrollBottom();
    }).then(function () { setBusy(false); });
  }

  // ------------------------------------------------------------------ observers
  function startObservers() {
    var newsList = document.getElementById('newsList');
    if (newsList && typeof MutationObserver !== 'undefined') {
      newsObserver = new MutationObserver(function () {
        clearTimeout(newsObserver.__t);
        newsObserver.__t = setTimeout(enhanceNews, 60);
      });
      newsObserver.observe(newsList, { childList: true, subtree: true });
    }
    enhanceNews();

    if (typeof MutationObserver !== 'undefined') {
      var pending = 0;
      focusObserver = new MutationObserver(function () {
        if (pending) return;
        pending = setTimeout(function () { pending = 0; enhanceFocus(); }, 200);
      });
      focusObserver.observe(document.body, { childList: true, subtree: true });
    }
    enhanceFocus();
    enhanceFocusRows();
    enhanceWeiRows();
    enhanceSections();
    setInterval(function () { enhanceNews(); enhanceFocus(); enhanceFocusRows(); enhanceWeiRows(); enhanceSections(); }, 4000);
    setInterval(function () { loadAnomalies(); }, 60000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObservers);
  else startObservers();

  window.ALX_AI = {
    open: openPanel,
    close: closePanel,
    ask: function (prompt) { runTask('chat', String(prompt), String(prompt)); },
    market: function () { runTask('agent', 'تحلیل یکپارچهٔ وضعیت بازار', 'روند بازار لندن و شانگهای'); },
    news: function () { runTask('news', 'خلاصه و تحلیل یکپارچهٔ آخرین خبر‌ها', ''); },
    explainRow: function (key, id) { explainRow(key, '', id || ''); },
    explainPoint: function (key, date, id, win) { explainPoint(key, '', date, '', win || 30); },
    chart: function (prompt) { runViz('chart', 'نمودار هوشمند از داده‌های زنده', prompt || 'مقایسهٔ تغییر ۳۰ روزهٔ شاخص‌های متصل و مهم‌ترین یافته‌ها را به‌صورت نمودار نشان بده.'); },
    mindmap: function (prompt) { runViz('mindmap', 'نقشهٔ ذهنی بازار آلومینیوم', prompt || 'تصویر کلی بازار آلومینیوم و محرک‌های اصلی آن را با داده‌های زنده و اخیر نشان بده.'); },
    summary: function () { runVizSummary(); },
    brief: function (period) { runBrief(period === 'week' ? 'week' : 'day'); },
    analyzeChina: function () { runTask('chat', 'تحلیل هوشمند قیمت‌های تأییدشدهٔ چین', 'قیمت‌های تأییدشدهٔ شرکت‌ها و شاخص‌های چین را تحلیل کن و پیامد آن برای بازار آلومینا و آلومینیوم را بگو. فقط از داده‌های ارائه‌شده استفاده کن.'); },
    analyzeInsight: function () { runTask('chat', 'تفسیر خروجی موتور تحلیل', 'بر پایهٔ خروجی موتور تحلیل، چشم‌انداز و ریسک‌های بازار را تحلیل کن. فقط از اعداد ارائه‌شده استفاده کن.'); }
  };
})();

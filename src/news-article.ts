// Full-text extraction and AI translation for individual news links.
// Shared by the Node gateway (server.ts) and the deployed Worker (sites/app.ts).
// Uses Firecrawl/Tavily when their keys exist, then falls back to a direct HTML fetch,
// so extracting and translating a full news text works even without research keys.
// Only fetch/URL/Map/AbortSignal are used (no Node built-ins).
import {
  AI_MODEL,
  aiConfigured,
  aiRespond,
  aiTarget,
  buildFullTextTranslateInput,
  type AiEnv,
} from './ai.ts';
import { researchExtract, type WebIntelEnv } from './web-intel.ts';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

export type ArticleSource = 'firecrawl' | 'tavily' | 'direct' | 'none';

export interface NewsArticle {
  ok: boolean;
  url: string;
  resolvedUrl?: string;
  title: string;
  text: string;
  chars: number;
  truncated: boolean;
  source: ArticleSource;
  errors: string[];
  fetchedAt: string;
}

export interface ExtractArticleOptions {
  title?: string;
  maxChars?: number;
  fetchDirect?: boolean;
}

export interface NewsArticleRequest {
  url?: unknown;
  title?: unknown;
  translate?: unknown;
  maxChars?: unknown;
}

export interface NewsArticleResponse {
  status: number;
  body: Record<string, unknown>;
}

const DEFAULT_MAX_CHARS = 12_000;
const ARTICLE_TTL = 20 * 60_000;
const ARTICLE_CACHE_MAX = 40;
const TRANSLATION_TTL = 30 * 60_000;
const TRANSLATION_CACHE_MAX = 30;
const TRANSLATE_CHUNK_CHARS = 3200;
const TRANSLATE_MAX_CHARS = 12_000;

interface CachedArticle {
  at: number;
  value: NewsArticle;
}

const articleCache = new Map<string, CachedArticle>();

interface ArticleTranslation {
  ok: boolean;
  status: number;
  model: string;
  provider: string;
  translation?: string;
  error?: string;
  chunks: number;
}

interface CachedTranslation {
  at: number;
  value: ArticleTranslation;
}

const translationCache = new Map<string, CachedTranslation>();

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function privateHost(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^\[?f[cd][0-9a-f]{2}:/i.test(h)
  );
}

// Accepts only public http/https URLs. Blocks local/private hosts to avoid SSRF.
export function publicHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 2000) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (privateHost(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', deg: '°',
  euro: '€', pound: '£', yen: '¥', times: '×', middot: '·', bull: '•',
  eacute: 'é', egrave: 'è', agrave: 'à', auml: 'ä', ouml: 'ö', uuml: 'ü', ccedil: 'ç',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1]?.toLowerCase() === 'x'
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10);
      if (!Number.isFinite(code) || code < 32 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function visibleLength(html: string): number {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
}

function pageTitle(html: string): string {
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (t && t[1]) {
    const s = decodeEntities(t[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (s) return s.slice(0, 240);
  }
  const metas = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metas) {
    if (/property=["']og:title["']/i.test(tag)) {
      const c = tag.match(/content=["']([^"']+)["']/i);
      if (c && c[1]) return decodeEntities(c[1]).replace(/\s+/g, ' ').trim().slice(0, 240);
    }
  }
  return '';
}

export function htmlToText(html: string): string {
  let s = String(html || '').replace(/<!--[\s\S]*?-->/g, ' ');
  const article = s.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  if (article && article[1] && visibleLength(article[1]) > 600) {
    s = article[1];
  } else {
    const main = s.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    if (main && main[1] && visibleLength(main[1]) > 600) s = main[1];
  }
  s = s
    .replace(/<(script|style|noscript|svg|template|iframe|nav|footer|header|aside|form|button|select|option)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|section|article|li|ul|ol|h[1-6]|blockquote|tr|table|figure|figcaption|pre|dt|dd)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  const lines = s.replace(/\r/g, '').split('\n').map((line) => line.replace(/[ \t\f\v\u00a0]+/g, ' ').trim());
  const out: string[] = [];
  for (const line of lines) {
    if (!line) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    if (line.length < 2) continue;
    if (/^(تبلیغات|advertisement|subscribe|newsletter|cookies?|اشتراک|تبلیغ)$/i.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function cleanMarkdown(md: string): string {
  return String(md || '')
    .replace(/\r/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[>\s]*>\s?/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeArticleText(text: string): string {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Mozilla Readability (the engine behind Firefox Reader View) extracts the main article body
// from the page DOM using linkedom, so it runs unchanged in Node and in the Cloudflare Worker.
function readableArticle(html: string): { title: string; text: string } | null {
  try {
    const { document } = parseHTML(html) as unknown as { document: Document };
    const parsed = new Readability(document as unknown as Document, {
      charThreshold: 180,
      keepClasses: false,
    }).parse();
    const text = normalizeArticleText(String(parsed?.textContent || ''));
    if (!text || text.length < 120) return null;
    return { title: String(parsed?.title || '').trim().slice(0, 240), text };
  } catch {
    return null;
  }
}

// Many news sites embed the full body in schema.org JSON-LD (NewsArticle.articleBody).
// Use it when it is more complete than the DOM readability result.
function jsonLdArticleBody(html: string): { title: string; text: string } | null {
  const scripts = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  let best: { title: string; text: string } | null = null;
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    const body = obj.articleBody;
    if (typeof body === 'string' && body.trim().length >= 300) {
      const text = normalizeArticleText(body);
      if (!best || text.length > best.text.length) {
        const headline = typeof obj.headline === 'string'
          ? obj.headline
          : typeof obj.name === 'string' ? obj.name : '';
        best = { title: headline.trim().slice(0, 240), text };
      }
    }
    if (obj['@graph']) visit(obj['@graph']);
  };
  for (const tag of scripts) {
    const inner = tag.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    if (!inner) continue;
    try {
      visit(JSON.parse(inner));
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return best;
}

function clampText(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  let cut = text.slice(0, maxChars);
  const lastPara = cut.lastIndexOf('\n\n');
  if (lastPara > maxChars * 0.6) {
    cut = cut.slice(0, lastPara);
  } else {
    const lastSpace = cut.lastIndexOf(' ');
    if (lastSpace > maxChars * 0.8) cut = cut.slice(0, lastSpace);
  }
  return { text: cut.trim() + ' …', truncated: true };
}

const READER_UA = 'Mozilla/5.0 (compatible; ALXTerminalNewsReader/1.0)';

function isGoogleNewsArticle(url: string): boolean {
  try {
    const u = new URL(url);
    return /(^|\.)news\.google\.com$/i.test(u.hostname) && /\/articles\//.test(u.pathname);
  } catch {
    return false;
  }
}

// Google News RSS links point to a JavaScript page, not the publisher. Resolve the
// real article URL through Google's public redirect endpoint, then extract that page.
async function resolveGoogleNews(url: string): Promise<string | null> {
  const idMatch = new URL(url).pathname.match(/\/articles\/([^/?#]+)/);
  if (!idMatch) return null;
  const articleId = idMatch[1];
  const browserUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const base = `https://news.google.com/rss/articles/${articleId}`;
  const variants = [
    `${base}?hl=en-US&gl=US&ceid=US:en`,
    base,
    url,
    `https://news.google.com/articles/${articleId}?hl=en-US&gl=US&ceid=US:en`,
  ];
  let html = '';
  const statuses: string[] = [];
  for (const variant of variants) {
    try {
      const pageRes = await fetch(variant, {
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000),
        headers: {
          'user-agent': browserUa,
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5',
          'accept-language': 'en-US,en;q=0.9',
        },
      });
      statuses.push(String(pageRes.status));
      if (!pageRes.ok) continue;
      const body = await pageRes.text();
      if (/data-n-a-sg=["']/.test(body)) {
        html = body;
        break;
      }
    } catch {
      statuses.push('err');
    }
  }
  if (!html) throw new Error('صفحهٔ گوگل‌نیوز در دسترس نیست (HTTP ' + statuses.join('/') + ')');
  const ts = html.match(/data-n-a-ts="(\d+)"/)?.[1];
  const sg = html.match(/data-n-a-sg="([^"]+)"/)?.[1];
  if (!ts || !sg) throw new Error('توکن صفحهٔ گوگل‌نیوز پیدا نشد.');
  const inner = [
    'garturlreq',
    [['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1], 'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0],
    articleId,
    ts,
    sg,
  ];
  const fReq = JSON.stringify([[['Fbv4je', JSON.stringify(inner), null, 'generic']]]);
  const r = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
    method: 'POST',
    signal: AbortSignal.timeout(12_000),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'user-agent': browserUa,
    },
    body: 'f.req=' + encodeURIComponent(fReq),
  });
  if (!r.ok) throw new Error('batchexecute HTTP ' + r.status);
  const text = await r.text();
  const idx = text.indexOf('garturlres');
  if (idx < 0) return null;
  const unescaped = text.slice(idx, idx + 1200).replace(/\\"/g, '"').replace(/\\\//g, '/').replace(/\\\\/g, '\\');
  const found = unescaped.match(/https?:\/\/[^"\s\\]+/)?.[0];
  return found ? publicHttpUrl(found) : null;
}

async function fetchDirect(url: string): Promise<{ text: string; title: string } | null> {
  const r = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(12_000),
    headers: {
      'user-agent': READER_UA,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
      'accept-language': 'en-US,en;q=0.8,fa;q=0.6',
    },
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const ct = (r.headers.get('content-type') || '').toLowerCase();
  if (ct && !ct.includes('html') && !ct.includes('text/plain') && !ct.includes('xml')) {
    throw new Error('نوع محتوای صفحه پشتیبانی نمی‌شود: ' + ct.slice(0, 40));
  }
  const full = await r.text();
  if (!full || !full.trim()) return null;
  const raw = full.length > 2_000_000 ? full.slice(0, 2_000_000) : full;
  if (ct.includes('text/plain') || !/<[a-z][\s\S]*>/i.test(raw)) {
    return {
      text: raw.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(),
      title: '',
    };
  }
  const readable = readableArticle(raw);
  const jsonLd = jsonLdArticleBody(raw);
  let best: { title: string; text: string } | null = readable;
  if (jsonLd && (!best || jsonLd.text.length > best.text.length * 1.1)) {
    best = { title: jsonLd.title || (best ? best.title : '') || pageTitle(raw), text: jsonLd.text };
  }
  if (best) return { text: best.text, title: best.title || pageTitle(raw) };
  return { text: htmlToText(raw), title: pageTitle(raw) };
}

export async function extractNewsArticle(
  rawUrl: string,
  env: WebIntelEnv,
  opts: ExtractArticleOptions = {},
): Promise<NewsArticle> {
  const now = Date.now();
  const maxChars = clampInt(opts.maxChars, 2000, 20_000, DEFAULT_MAX_CHARS);
  const base: NewsArticle = {
    ok: false,
    url: rawUrl,
    title: String(opts.title || '').trim().slice(0, 300),
    text: '',
    chars: 0,
    truncated: false,
    source: 'none',
    errors: [],
    fetchedAt: new Date(now).toISOString(),
  };
  const url = publicHttpUrl(rawUrl);
  if (!url) {
    base.errors.push('نشانی خبر معتبر نیست.');
    return base;
  }
  base.url = url;

  const cached = articleCache.get(url);
  if (cached && now - cached.at < ARTICLE_TTL) {
    return { ...cached.value, title: base.title || cached.value.title };
  }

  const errors: string[] = [];
  let title = base.title;
  let text = '';
  let source: ArticleSource = 'none';
  let target = url;

  if (isGoogleNewsArticle(url)) {
    try {
      const resolved = await resolveGoogleNews(url);
      if (resolved) target = resolved;
      else errors.push('نشانی مقصد خبر از صفحهٔ گوگل‌نیوز به‌دست نیامد.');
    } catch (e) {
      errors.push('باز کردن نشانی گوگل‌نیوز: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  const hasKeys = Boolean((env?.FIRECRAWL_API_KEY || '').trim() || (env?.TAVILY_API_KEY || '').trim());
  if (hasKeys) {
    try {
      const ext = await researchExtract(env, { urls: [target], limit: 1, maxChars });
      const doc = ext.documents[0];
      if (doc && String(doc.markdown || '').trim()) {
        text = cleanMarkdown(String(doc.markdown));
        if (!title) title = cleanMarkdown(String(doc.title || '')).slice(0, 240);
        source = doc.via === 'tavily' ? 'tavily' : 'firecrawl';
      }
      if (!text) errors.push(...ext.errors.map(String));
    } catch (e) {
      errors.push('research extract: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  if (!text && opts.fetchDirect !== false) {
    try {
      const direct = await fetchDirect(target);
      if (direct && direct.text && direct.text.length >= 80) {
        text = direct.text;
        if (!title && direct.title) title = direct.title;
        source = 'direct';
      } else if (direct) {
        errors.push('متن قابل استفاده در صفحه پیدا نشد.');
      }
    } catch (e) {
      errors.push('دریافت مستقیم: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  if (!text) {
    base.errors = errors;
    return base;
  }

  const limited = clampText(text, maxChars);
  const article: NewsArticle = {
    ok: true,
    url,
    ...(target !== url ? { resolvedUrl: target } : {}),
    title: title.slice(0, 240),
    text: limited.text,
    chars: limited.text.length,
    truncated: limited.truncated,
    source,
    errors,
    fetchedAt: new Date(now).toISOString(),
  };
  articleCache.set(url, { at: now, value: article });
  if (articleCache.size > ARTICLE_CACHE_MAX) {
    const oldest = articleCache.keys().next().value;
    if (oldest) articleCache.delete(oldest);
  }
  return article;
}

// Splits long article text into model-sized chunks at paragraph/sentence boundaries.
export function splitForTranslation(text: string, maxChars = TRANSLATE_CHUNK_CHARS): string[] {
  const safeMax = Math.max(500, Math.round(maxChars));
  const paragraphs = String(text || '')
    .replace(/\r/g, '')
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const pieces: string[] = [];
  for (const p of paragraphs) {
    if (p.length <= safeMax) {
      pieces.push(p);
      continue;
    }
    const sentences = p.match(/[^.!?؟۔]+[.!?؟۔]*\s*/g) || [p];
    let buf = '';
    for (const s of sentences) {
      if (s.length > safeMax) {
        if (buf.trim()) {
          pieces.push(buf.trim());
          buf = '';
        }
        for (let i = 0; i < s.length; i += safeMax) pieces.push(s.slice(i, i + safeMax).trim());
        continue;
      }
      if (buf.length + s.length > safeMax && buf.trim()) {
        pieces.push(buf.trim());
        buf = '';
      }
      buf += s;
    }
    if (buf.trim()) pieces.push(buf.trim());
  }
  const chunks: string[] = [];
  let cur = '';
  for (const p of pieces) {
    if (cur && cur.length + p.length + 2 > safeMax) {
      chunks.push(cur);
      cur = '';
    }
    cur = cur ? cur + '\n\n' + p : p;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

export async function translateNewsArticle(
  env: AiEnv,
  article: { url: string; title: string; text: string },
): Promise<ArticleTranslation> {
  const now = Date.now();
  if (!aiConfigured(env)) {
    return {
      ok: false,
      status: 503,
      model: AI_MODEL,
      provider: aiTarget(env).base,
      error: 'ALX_FREEAI_KEY is not set',
      chunks: 0,
    };
  }
  const cached = translationCache.get(article.url);
  if (cached && now - cached.at < TRANSLATION_TTL) return cached.value;

  const chunks = splitForTranslation(article.text.slice(0, TRANSLATE_MAX_CHARS), TRANSLATE_CHUNK_CHARS);
  if (!chunks.length) {
    return {
      ok: false,
      status: 422,
      model: AI_MODEL,
      provider: aiTarget(env).base,
      error: 'متنی برای ترجمه وجود ندارد.',
      chunks: 0,
    };
  }
  const parts: string[] = [];
  let model = AI_MODEL;
  let provider = aiTarget(env).base;
  for (let i = 0; i < chunks.length; i++) {
    const out = await aiRespond(env, buildFullTextTranslateInput(chunks[i], i === 0 ? article.title : ''), 2200);
    if (!out.ok) {
      return {
        ok: false,
        status: out.status || 502,
        model: out.model || model,
        provider: out.provider || provider,
        error: out.error || 'AI request failed',
        chunks: chunks.length,
      };
    }
    model = out.model;
    provider = out.provider;
    const part = String(out.reply || '').trim();
    if (part) parts.push(part);
  }
  if (!parts.length) {
    return {
      ok: false,
      status: 502,
      model,
      provider,
      error: 'پاسخی از سرویس هوش مصنوعی دریافت نشد.',
      chunks: chunks.length,
    };
  }
  const value: ArticleTranslation = {
    ok: true,
    status: 200,
    model,
    provider,
    translation: parts.join('\n\n'),
    chunks: chunks.length,
  };
  translationCache.set(article.url, { at: now, value });
  if (translationCache.size > TRANSLATION_CACHE_MAX) {
    const oldest = translationCache.keys().next().value;
    if (oldest) translationCache.delete(oldest);
  }
  return value;
}

// Shared request handler for POST /api/news/article (Node + Worker).
export async function handleNewsArticleRequest(
  input: NewsArticleRequest,
  env: { research: WebIntelEnv; ai: AiEnv },
): Promise<NewsArticleResponse> {
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
  if (!rawUrl) return { status: 400, body: { ok: false, detail: 'url is required' } };
  const article = await extractNewsArticle(rawUrl, env.research, {
    title: typeof input.title === 'string' ? input.title : '',
    maxChars: Number.isFinite(Number(input.maxChars)) ? Number(input.maxChars) : undefined,
  });
  if (!article.ok) {
    return { status: 422, body: { ...article, detail: 'متن کامل خبر استخراج نشد.' } };
  }
  const wantTranslate = input.translate === true || input.translate === '1' || input.translate === 'true';
  if (!wantTranslate) return { status: 200, body: { ...article } };

  const tr = await translateNewsArticle(env.ai, article);
  if (!tr.ok) {
    return {
      status: tr.status || 502,
      body: {
        ...article,
        translateOk: false,
        model: tr.model,
        provider: tr.provider,
        status: tr.status,
        error: tr.error || 'AI request failed',
      },
    };
  }
  return {
    status: 200,
    body: {
      ...article,
      translateOk: true,
      translation: tr.translation,
      model: tr.model,
      provider: tr.provider,
      chunks: tr.chunks,
    },
  };
}

// Automatic web research for the AI assistant.
// When the platform's own live data is thin, the assistant searches the web with the
// already-configured providers (Tavily, Firecrawl, Exa) and feeds the results to the model.
// Keys are read only from the environment; nothing is hardcoded.

import { researchExtract, researchSearch, webIntelStatus, type WebIntelEnv } from './web-intel.ts';

export interface AiSource {
  title: string;
  url: string;
  provider?: string;
}

export interface AiResearchResult {
  context: string;
  sources: AiSource[];
  used: boolean;
  providers: string[];
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(fallback);
      }
    }, ms);
    p.then(
      (v) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(v);
        }
      },
      () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      },
    );
  });
}

const EMPTY: AiResearchResult = { context: '', sources: [], used: false, providers: [] };

// Runs a small web search + optional document extract. Always resolves; never throws.
export async function autoResearch(
  env: WebIntelEnv,
  query: string,
  opts: { limit?: number; maxDocs?: number } = {},
): Promise<AiResearchResult> {
  try {
    const status = webIntelStatus(env);
    if (!status.ready) return EMPTY;
    const readyProviders = (Object.keys(status.providers) as Array<keyof typeof status.providers>)
      .filter((k) => k !== 'twelvedata' && status.providers[k])
      .map((k) => (k === 'tavily' ? 'Tavily' : k === 'firecrawl' ? 'Firecrawl' : 'Exa'));
    const q = String(query || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    const searchQuery = q || 'aluminum alumina market prices news';
    const limit = Math.max(3, Math.min(opts.limit ?? 5, 10));

    const search = await withTimeout(
      researchSearch(env, searchQuery, { limit, topic: 'news' }),
      7000,
      null as Awaited<ReturnType<typeof researchSearch>> | null,
    );
    if (!search || !search.results || !search.results.length) return EMPTY;

    const hits = search.results.slice(0, limit);
    let docs: Array<{ url: string; title: string; markdown: string; via?: string }> = [];
    try {
      const topUrls = hits.slice(0, opts.maxDocs ?? 0).map((h) => h.url).filter(Boolean);
      if (topUrls.length) {
        const ext = await withTimeout(
          researchExtract(env, { urls: topUrls, limit: topUrls.length, maxChars: 2000 }),
          6000,
          null as Awaited<ReturnType<typeof researchExtract>> | null,
        );
        if (ext && Array.isArray(ext.documents)) {
          docs = ext.documents.map((d) => ({ url: d.url, title: d.title, markdown: d.markdown, via: d.via }));
        }
      }
    } catch {
      // search results alone are enough
    }

    const lines: string[] = [];
    lines.push(`نتایج جستجوی وب برای «${searchQuery}»:`);
    const sources: AiSource[] = [];
    const seen = new Set<string>();
    const addSource = (title: string, url: string, provider?: string) => {
      const clean = String(url || '').trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      sources.push({
        title: String(title || '').trim() || clean,
        url: clean,
        provider: provider ? String(provider) : undefined,
      });
    };

    for (const d of docs) {
      if (!d || !d.url) continue;
      addSource(d.title || d.url, d.url, d.via || 'web');
      const snippet = String(d.markdown || '')
        .replace(/[#>*`_\-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 700);
      lines.push(`- ${d.title || d.url} (${d.url}): ${snippet}`);
    }
    for (const h of hits) {
      const known = seen.has(h.url);
      addSource(h.title || h.url, h.url, h.provider || 'web');
      if (known) continue;
      const snippet = String(h.snippet || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 320);
      lines.push(`- ${h.title || h.url} (${h.url}): ${snippet}`);
    }

    return {
      context: lines.join('\n'),
      sources: sources.slice(0, 10),
      used: true,
      providers: readyProviders,
    };
  } catch {
    return EMPTY;
  }
}

// Builds a concise search query from the task and the user's prompt.
export function researchQueryFor(task: string, prompt: string, fallback = ''): string {
  const p = String(prompt || '').replace(/\s+/g, ' ').trim();
  const suffix: Record<string, string> = {
    news: 'اخبار بازار آلومینیوم و آلومینا',
    market: 'تحلیل بازار آلومینیوم و آلومینا',
    chat: '',
    explain: 'بازار آلومینیوم و آلومینا',
    brief: 'بازار آلومینیوم و آلومینا امروز',
  };
  const base = p || fallback || suffix[task] || 'بازار آلومینیوم و آلومینا';
  return base.slice(0, 280);
}

import { remember } from './redis.ts';

// Aggregate only route families. Never log preview URLs, slugs or visitors.
const totals = new Map<string, { count: number; totalMs: number }>();
let since = Date.now();
function recordSample(path: string, outcome: string, duration: number) {
  const segment = path.split('/')[2];
  const group = !segment ? 'home' : ['blog', 'work', 'about', 'works'].includes(segment) ? segment : 'other';
  const key = group + ':' + outcome;
  const row = totals.get(key) ?? { count: 0, totalMs: 0 };
  row.count++;
  row.totalMs += Math.round(duration);
  totals.set(key, row);
  if (Date.now() - since >= 15 * 60_000) {
    console.info('[html-cache]', JSON.stringify({ since, samples: Object.fromEntries(totals) }));
    totals.clear();
    since = Date.now();
  }
}

export function canCacheHtmlRequest(request: Request): boolean {
  const url = new URL(request.url);
  return request.method === 'GET' && /^\/(en|de)(\/|$)/.test(url.pathname) &&
    !/\.[a-z0-9]+$/i.test(url.pathname) &&
    [...url.searchParams.keys()].every(key => key === 'page') &&
    (!url.searchParams.has('page') || /^[1-9]\d{0,4}$/.test(url.searchParams.get('page')!)) &&
    !['cookie', 'authorization', 'range', 'if-none-match', 'if-modified-since'].some(key => request.headers.has(key)) &&
    !/no-cache|no-store/i.test(request.headers.get('cache-control') || '');
}

export async function renderCachedHtml(request: Request, render: () => Promise<Response>): Promise<Response> {
  if (process.env.HTML_CACHE_ENABLED !== 'true' || !canCacheHtmlRequest(request)) return render();
  let fetched = false;
  const start = performance.now();
  const url = new URL(request.url);
  const entry = await remember(`${process.env.RELEASE_ID || 'local'}:${url.pathname}${url.search}`, async () => {
    fetched = true;
    const response = await render();
    const body = await response.text();
    return { body, status: response.status, headers: [...response.headers], cacheable:
      response.status === 200 && Buffer.byteLength(body, 'utf8') <= 512 * 1024 &&
      response.headers.get('content-type')?.includes('text/html') &&
      !response.headers.has('set-cookie') && !response.headers.has('vary') &&
      !response.headers.has('cache-control') };
  }, { namespace: 'directus:html', ttl: 15, coalesce: false, cacheIf: entry => entry.cacheable === true });
  const response = new Response([204,205,304].includes(entry.status) ? null : entry.body, { status: entry.status, headers: entry.headers });
  response.headers.set('X-Ura-Cache', fetched ? 'MISS' : 'HIT');
  if (entry.cacheable) recordSample(url.pathname, fetched ? 'miss' : 'hit', performance.now() - start);
  return response;
}

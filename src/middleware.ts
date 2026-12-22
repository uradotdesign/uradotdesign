import { defineMiddleware } from 'astro:middleware';
import { previewSecret, publicDirectusUrl } from './lib/config';
import { runWithRequestCache } from './lib/request-cache';
import { renderCachedHtml } from './lib/html-cache';
import { withMediaIndex } from './lib/media';
import { getMediaIndex } from './lib/directus';

/**
 * Baseline security headers applied to every response.
 *
 * Note on CSP: the site renders trusted admin-authored `custom_code` (inline
 * HTML/JS) and uses inline bootstrap scripts. A full `script-src`/`style-src`
 * policy needs a nonce refactor and a contract for trusted custom content.
 * We enforce only the directives that add real protection without breaking
 * resource loading: clickjacking (`frame-ancestors`), plugin/object blocking,
 * and `base-uri` injection hardening. A full `script-src` policy can be layered
 * on later in report-only mode.
 *
 * Clickjacking: every page is same-origin-only EXCEPT valid Live Preview
 * requests (`?preview=<secret>`), which the Directus editor embeds in an
 * iframe from the trusted CMS origin. nginx no longer sets X-Frame-Options, so
 * this middleware is the single source of truth for the frame policy.
 */
const BASE_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'geolocation=(), microphone=(), camera=(), interest-cohort=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

// Trusted Directus admin origin (e.g. https://cms.ura.design), derived from the
// public CMS URL, allowed to embed Live Preview pages.
let CMS_ORIGIN = '';
try {
  CMS_ORIGIN = new URL(publicDirectusUrl).origin;
} catch {
  CMS_ORIGIN = '';
}

export const onRequest = defineMiddleware(async (context, next) => {
  // Detect language from path and store it for pages.
  const url = new URL(context.request.url);
  const langMatch = url.pathname.match(/^\/(en|de)(\/|$)/);
  context.locals.lang ??= (langMatch ? langMatch[1] : 'en') as 'en' | 'de';
  context.locals.originalUrl ??= url.href;
  if (['GET', 'HEAD'].includes(context.request.method) && /^\/(en|de)\//.test(url.pathname) && url.pathname.endsWith('/')) {
    url.pathname = url.pathname.replace(/\/+$/, '');
    return context.redirect(url.pathname + url.search, 308);
  }

  const isPreview =
    Boolean(previewSecret) && url.searchParams.get('preview') === previewSecret;

  // Share one in-memory memoization store across every Directus getter invoked
  // while rendering this request (layout + header + footer + page).
  const response = await renderCachedHtml(context.request, () => runWithRequestCache(async () => {
    if (!langMatch || !/^(GET|HEAD)$/.test(context.request.method) || /\.\w+$/.test(url.pathname)) return next();
    return withMediaIndex(await getMediaIndex(), next, context.locals.lang, isPreview);
  }));

  for (const [name, value] of Object.entries(BASE_SECURITY_HEADERS)) {
    response.headers.set(name, value);
  }

  if (isPreview) {
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  if (isPreview && CMS_ORIGIN) {
    // Allow the Directus editor (CMS origin) to embed the preview iframe.
    response.headers.set(
      'Content-Security-Policy',
      `frame-ancestors 'self' ${CMS_ORIGIN}; object-src 'none'; base-uri 'self'`
    );
    response.headers.delete('X-Frame-Options');
  } else {
    response.headers.set(
      'Content-Security-Policy',
      "frame-ancestors 'self'; object-src 'none'; base-uri 'self'"
    );
    response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  }

  // The shared Redis microcache above owns HTML freshness. Browsers and
  // downstream intermediaries revalidate instead of stacking another TTL. Skip
  // preview, API routes, non-200 responses, anything that sets cookies, and
  // any handler that already set its own Cache-Control (e.g. sitemap).
  const contentType = response.headers.get('content-type') || '';
  if (
    context.request.method === 'GET' &&
    response.status === 200 &&
    contentType.includes('text/html') &&
    !url.pathname.startsWith('/api/') &&
    !isPreview &&
    !response.headers.has('set-cookie') &&
    !response.headers.has('cache-control')
  ) {
    response.headers.set(
      'Cache-Control',
      'public, max-age=0, must-revalidate'
    );
  }

  return response;
});

/**
 * Levine's Law public hostname is this Reave service. Staff routes stay here.
 * The law-office pages still render in the Astro service, reached on the
 * project private network. A public redirect to that service loops, because
 * Railway routes the apex host back to whichever service owns the domain.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { installConfigSlug } from './installConfig';

/** Public pages this service renders from config/sites/levineslaw-content.json. */
const LAW_OFFICE_PAGES = new Set([
  '/',
  '/practice-areas',
  '/personal-bankruptcy',
  '/tax-relief',
  '/foreclosure',
  '/wage-garnishment',
  '/attorney-profile/barry-r-levine-esq',
  '/client-testimonials',
  '/podcast-episodes',
  '/contact-us',
  '/thank-you',
  '/terms-of-use',
  '/privacy-policy',
]);

const LAW_LEGACY_REDIRECTS: Record<string, string> = {
  '/contact': '/contact-us/',
  '/testimonials': '/client-testimonials/',
  '/privacy': '/privacy-policy/',
  '/terms': '/terms-of-use/',
  '/about': '/attorney-profile/barry-r-levine-esq/',
  '/podcast': '/podcast-episodes/',
  '/foreclosures': '/foreclosure/',
  '/blog': '/blogs/',
};

const STAFF_PREFIXES = [
  '/admin',
  '/__clerk',
  '/card',
  '/nfc',
  '/pet-tag',
  '/field',
  '/focus',
  '/dashboard',
  '/sign-in',
  '/sign-up',
  '/sign-out',
  '/carddav',
  '/deploy',
  '/go',
  '/doc',
  '/estimate',
  '/c',
];

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

export function clientSiteUpstream(): string {
  return (process.env.CLIENT_SITE_UPSTREAM?.trim() || 'http://levineslaw.railway.internal:4321').replace(
    /\/+$/,
    '',
  );
}

/** Reave's own public file. The node server usually serves this before middleware. */
function reaveHasStaticFile(pathname: string): boolean {
  const rel = pathname.replace(/^\/+/, '');
  if (!rel || rel.includes('..')) return false;
  const roots = [join(process.cwd(), 'dist', 'client'), join(process.cwd(), 'public')];
  return roots.some((root) => existsSync(join(root, rel)));
}

export function levinesLawLegacyRedirect(pathname: string): string | null {
  if (installConfigSlug() !== 'levineslaw') return null;
  const path = pathname.replace(/\/$/, '') || '/';
  return LAW_LEGACY_REDIRECTS[path] ?? null;
}

export function shouldProxyToClientSite(pathname: string): boolean {
  if (installConfigSlug() !== 'levineslaw') return false;
  const path = pathname.replace(/\/$/, '') || '/';
  if (LAW_OFFICE_PAGES.has(path)) return false;
  if (path === '/writers' || path.startsWith('/writers/')) return true;
  if (path === '/api/contact' || path.startsWith('/api/contact/')) return true;
  if (path === '/api/writers' || path.startsWith('/api/writers/')) return true;
  if (path === '/api' || path.startsWith('/api/')) return false;
  if (path.startsWith('/_') && !path.startsWith('/_astro')) return false;
  if (STAFF_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return false;
  if (reaveHasStaticFile(path)) return false;
  return true;
}

function publicHost(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwarded || request.headers.get('host')?.trim() || '';
  return host.split(':')[0] || 'levineslaw.com';
}

function rewriteLocation(location: string, request: Request, host: string): string {
  const incoming = new URL(request.url);
  let url: URL;
  try {
    url = new URL(location, incoming);
  } catch {
    return location;
  }
  let upstreamHost = '';
  try {
    upstreamHost = new URL(clientSiteUpstream()).host;
  } catch {
    upstreamHost = '';
  }
  const rewrite =
    url.host === upstreamHost ||
    url.hostname === 'levineslaw.railway.internal' ||
    url.hostname.endsWith('.up.railway.app');
  if (!rewrite) return url.toString();
  url.protocol = 'https:';
  url.host = host;
  return url.toString();
}

export async function proxyToClientSite(request: Request): Promise<Response> {
  const incoming = new URL(request.url);
  const host = publicHost(request);
  const target = new URL(incoming.pathname + incoming.search, `${clientSiteUpstream()}/`);
  const headers = new Headers();
  for (const [key, value] of request.headers) {
    const name = key.toLowerCase();
    if (HOP_BY_HOP.has(name) || name === 'x-forwarded-host' || name === 'x-forwarded-proto') continue;
    headers.append(key, value);
  }
  headers.set('X-Forwarded-Host', host);
  headers.set('X-Forwarded-Proto', 'https');

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.body) {
    init.body = request.body;
    Object.assign(init, { duplex: 'half' });
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, init);
  } catch (err) {
    console.error('[client-site-proxy] upstream failed', target.origin, err);
    return new Response('Website is unavailable', { status: 502 });
  }

  const out = new Headers(upstream.headers);
  out.delete('content-encoding');
  out.delete('content-length');
  out.delete('transfer-encoding');
  const location = out.get('location');
  if (location) {
    const next = rewriteLocation(location, request, host);
    const nextUrl = new URL(next, incoming);
    if (nextUrl.host === host && nextUrl.pathname === incoming.pathname && nextUrl.search === incoming.search) {
      console.error('[client-site-proxy] refused self-redirect', next);
      return new Response('Website redirect loop', { status: 502 });
    }
    out.set('location', next);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}

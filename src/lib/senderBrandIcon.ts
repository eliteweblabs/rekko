/**
 * Same-origin sender mark. Google's favicon service 404s (and the browser logs
 * it) for hosts it has never indexed. The inbox asks us instead; we return the
 * upstream image or a monogram, always 200.
 */

const HOSTNAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

const SIZES = new Set([16, 32, 64, 128]);

type CachedIcon = { body: ArrayBuffer; type: string; expires: number };

const cache = new Map<string, CachedIcon>();
const CACHE_MS = 24 * 60 * 60 * 1000;

export function senderBrandIconPath(domain: string, size = 64): string {
  const sz = SIZES.has(size) ? size : 64;
  return `/api/brand-icon?domain=${encodeURIComponent(domain)}&sz=${sz}`;
}

function monogram(host: string, size: number): Response {
  const letter = (host.replace(/[^a-z0-9]/gi, '')[0] || '?').toUpperCase();
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" rx="14" fill="#e7e5e4"/>` +
    `<text x="32" y="42" text-anchor="middle" font-family="system-ui,sans-serif" font-size="28" fill="#44403c">${letter}</text>` +
    `</svg>`;
  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

export async function senderBrandIconResponse(domainRaw: string, sizeRaw: number): Promise<Response> {
  const host = domainRaw.trim().toLowerCase().replace(/\.$/, '');
  const size = SIZES.has(sizeRaw) ? sizeRaw : 64;
  if (!HOSTNAME.test(host) || host.includes('..')) {
    return new Response('Bad domain', { status: 400 });
  }

  const key = `${host}:${size}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) {
    return new Response(hit.body.slice(0), {
      headers: {
        'Content-Type': hit.type,
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

  const upstream =
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=${size}`;
  try {
    const res = await fetch(upstream, {
      headers: { Accept: 'image/*', 'User-Agent': 'ReaveBrandIcon/1.0' },
      redirect: 'follow',
    });
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (res.ok && type.startsWith('image/')) {
      const body = await res.arrayBuffer();
      if (body.byteLength > 0 && body.byteLength < 500_000) {
        cache.set(key, { body, type, expires: Date.now() + CACHE_MS });
        return new Response(body.slice(0), {
          headers: {
            'Content-Type': type,
            'Cache-Control': 'public, max-age=86400',
          },
        });
      }
    }
  } catch {
    /* monogram below */
  }

  return monogram(host, size);
}

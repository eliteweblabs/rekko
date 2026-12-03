/**
 * Levine's Law public hostname is this Reave service. Public pages, blog
 * posts, videos, writers, and the contact form all render here.
 */

import { installConfigSlug } from './installConfig';

const LAW_LEGACY_REDIRECTS: Record<string, string> = {
  '/contact': '/contact-us/',
  '/testimonials': '/client-testimonials/',
  '/privacy': '/privacy-policy/',
  '/terms': '/terms-of-use/',
  '/about': '/attorney-profile/barry-r-levine-esq/',
  '/podcast': '/podcast-episodes/',
  '/videos': '/podcast-episodes/',
  '/foreclosures': '/foreclosure/',
  '/blog': '/blogs/',
};

/** Old WordPress paths. /blogs/{slug}/ was never canonical; posts live at /{slug}/. */
export function levinesLawLegacyRedirect(pathname: string): string | null {
  if (installConfigSlug() !== 'levineslaw') return null;
  const path = pathname.replace(/\/$/, '') || '/';
  const nestedBlog = path.match(/^\/blogs\/([^/]+)$/);
  if (nestedBlog?.[1]) return `/${nestedBlog[1]}/`;
  return LAW_LEGACY_REDIRECTS[path] ?? null;
}

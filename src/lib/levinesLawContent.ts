/**
 * Law-office public pages. Copy lives in config/sites/levineslaw-content.json
 * (the same document CMSpeak edits). This install renders it; rekko.studio
 * renders config/sites/reave-config.json the same way.
 *
 * Office street address and map links on the public site come from Admin → Company
 * (`company_config.address`), with JSON values as fallback when unset.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nativeMapsDirectionsUrl } from './calendarLinks';
import { getCompanyConfig, type CompanyConfig, type CompanyGeo } from './companyConfig';
import { parseUsAddressLocation } from './mapbox';
import { projectRoot } from './projectRoot';

export type LawNavItem = {
  href: string;
  label: string;
  children?: { href: string; label: string }[];
};

export type LawSite = {
  name: string;
  scriptLine: string;
  attorney: string;
  description: string;
  url: string;
  phone: string;
  phoneTel: string;
  callCta: string;
  addressLines: string[];
  addressOneLine: string;
  mapsOpenUrl: string;
  mapsEmbed: string;
  social: { facebook: string; linkedin: string; youtube: string };
  nav: LawNavItem[];
  matters: string[];
};

export type LawFaq = { q: string; a: string[] };

export type LawContent = {
  site: LawSite;
  hero: { headline: string };
  barryQuote: { eyebrow: string; text: string };
  welcome: {
    title: string;
    paragraphs: string[];
    covidTitle: string;
    covid: string;
    foreclosureTitle: string;
    foreclosure: string;
  };
  whyFile: { title: string; paragraphs: string[] };
  books: { title: string; href: string; image: string }[];
  practiceAreas: { href: string; title: string; blurb: string }[];
  testimonials: { quote: string; name: string }[];
  about: {
    title: string;
    intro: string[];
    education: string[];
    position: string;
    areas: string[];
    admissions: string[];
  };
  personalBankruptcy: {
    title: string;
    faqs: LawFaq[];
    stayCovers: string[];
    chapter11: { title: string; paragraphs: string[] };
  };
  taxRelief: {
    title: string;
    intro: string[];
    strugglingTitle: string;
    strugglingItems: string[];
    strugglingCta: string;
    solutionsTitle: string;
    solutionsIntro: string[];
    offerTitle: string;
    offer: string[];
    installmentTitle: string;
    installment: string[];
    penaltyTitle: string;
    penalty: string[];
    lawyersTitle: string;
    lawyers: string[];
    closeTitle: string;
    close: string;
  };
  foreclosure: { title: string; faqs: LawFaq[] };
  wageGarnishment: {
    title: string;
    faqs: LawFaq[];
    childSupport: string[];
    studentLoans: string[];
    unpaidTaxes: string[];
    multiple: string[];
    maximumTitle: string;
    maximum: string[];
    protectTitle: string;
    protect: string[];
  };
  podcast: {
    title: string;
    intro: string;
    episodes: { href: string; title: string; blurb: string }[];
  };
  terms: {
    title: string;
    sections: { title: string; paragraphs: string[]; bullets?: string[]; after?: string[] }[];
  };
  privacy: { title: string; paragraphs: string[] };
};

let cache: LawContent | null = null;

function readLawContentFile(): LawContent {
  if (cache) return cache;
  const file = join(projectRoot(), 'config/sites/levineslaw-content.json');
  cache = JSON.parse(readFileSync(file, 'utf8')) as LawContent;
  return cache;
}

/** Static marketing copy from JSON (address may still be overridden at render time). */
export function levinesLawContent(): LawContent {
  return readLawContentFile();
}

function lawOfficeAddressLines(oneLine: string): string[] {
  const raw = oneLine.trim();
  if (!raw) return [];
  const byNewline = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (byNewline.length >= 2) return byNewline.slice(0, 3);
  const parts = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length >= 3) return [parts[0], parts[1], parts.slice(2).join(', ')];
  if (parts.length === 2) return [parts[0], parts[1]];
  return [raw];
}

function mapsEmbedForAddress(address: string): string {
  const q = encodeURIComponent(address.trim());
  return `https://maps.google.com/maps?q=${q}&z=16&output=embed`;
}

function isUsableAdminOfficeAddress(address: string, geo?: CompanyGeo): boolean {
  const trimmed = address.trim();
  if (!trimmed) return false;
  if (geo && Number.isFinite(geo.lat) && Number.isFinite(geo.lng)) return true;
  if (parseUsAddressLocation(trimmed)) return true;
  return /\b\d{5}(-\d{4})?\b/.test(trimmed);
}

/** Office address + map links from Admin → Company, with JSON fallback. */
export function mergeLawSiteFromCompanyAdmin(
  site: LawSite,
  company: Pick<CompanyConfig, 'address' | 'geo'>,
  userAgent?: string | null,
): LawSite {
  const adminAddress = company.address?.trim();
  const adminOk = adminAddress ? isUsableAdminOfficeAddress(adminAddress, company.geo) : false;
  const addressOneLine = (adminOk ? adminAddress : site.addressOneLine || adminAddress || '').trim();
  if (!addressOneLine) return site;

  const addressLines = adminOk
    ? lawOfficeAddressLines(adminAddress!)
    : site.addressLines?.length
      ? site.addressLines
      : lawOfficeAddressLines(addressOneLine);

  // Never trust mapsOpenUrl from JSON (legacy geo: URIs break mobile Safari).
  const mapsOpenUrl = nativeMapsDirectionsUrl(addressOneLine, userAgent);
  const mapsEmbed = mapsEmbedForAddress(addressOneLine);

  return {
    ...site,
    addressOneLine,
    addressLines,
    mapsOpenUrl,
    mapsEmbed,
  };
}

/** Driving directions for a resolved law-site address (Apple Maps on Apple clients). */
export function levinesLawMapsHref(addressOneLine: string, userAgent?: string | null): string {
  const address = addressOneLine.trim();
  if (!address) return '';
  return nativeMapsDirectionsUrl(address, userAgent);
}

const contentRequestCache = new WeakMap<Request, Promise<LawContent>>();

/** Resolved site copy for public pages — merges Admin → Company office address. */
export async function getLevinesLawContent(request?: Request): Promise<LawContent> {
  if (request) {
    const existing = contentRequestCache.get(request);
    if (existing) return existing;
    const pending = (async () => {
      const base = readLawContentFile();
      const company = await getCompanyConfig(request);
      const ua = request.headers.get('user-agent');
      return {
        ...base,
        site: mergeLawSiteFromCompanyAdmin(
          base.site,
          { address: company.address, geo: company.geo },
          ua,
        ),
      };
    })();
    contentRequestCache.set(request, pending);
    return pending;
  }
  const base = readLawContentFile();
  const company = await getCompanyConfig();
  return {
    ...base,
    site: mergeLawSiteFromCompanyAdmin(
      base.site,
      { address: company.address, geo: company.geo },
      null,
    ),
  };
}

export type LawPostTeaser = {
  slug: string;
  title: string;
  excerpt: string;
  date: string;
};

export function listLevinesLawPosts(limit = 3): LawPostTeaser[] {
  const dir = join(projectRoot(), 'content/levineslaw/posts');
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const posts: LawPostTeaser[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      const raw = JSON.parse(readFileSync(join(dir, name), 'utf8')) as {
        slug?: string;
        title?: string;
        excerpt?: string;
        date?: string;
        published?: boolean;
      };
      if (raw.published === false || !raw.slug || !raw.title) continue;
      posts.push({
        slug: raw.slug,
        title: raw.title,
        excerpt: raw.excerpt ?? '',
        date: raw.date ?? '',
      });
    } catch {
      /* skip a bad post file */
    }
  }
  return posts
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, limit);
}

export function formatLawPostDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export type LawPost = LawPostTeaser & {
  bodyMarkdown: string;
  published: boolean;
  updatedAt: string;
};

function postsDir(): string {
  return join(projectRoot(), 'content/levineslaw/posts');
}

export function normalizeLawPostSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function readPostFile(name: string): LawPost | null {
  try {
    const raw = JSON.parse(readFileSync(join(postsDir(), name), 'utf8')) as Partial<LawPost>;
    const slug = normalizeLawPostSlug(raw.slug || name.replace(/\.json$/, ''));
    if (!slug || !raw.title) return null;
    return {
      slug,
      title: raw.title,
      excerpt: raw.excerpt ?? '',
      date: raw.date ?? '',
      bodyMarkdown: raw.bodyMarkdown ?? '',
      published: raw.published !== false,
      updatedAt: raw.updatedAt ?? raw.date ?? '',
    };
  } catch {
    return null;
  }
}

let publishedSlugCache: Set<string> | null = null;

export function knownLevinesLawPostSlugs(): Set<string> {
  if (publishedSlugCache) return publishedSlugCache;
  const slugs = new Set<string>();
  for (const post of listLevinesLawPosts(500)) slugs.add(post.slug);
  publishedSlugCache = slugs;
  return slugs;
}

function clearPostCache(): void {
  publishedSlugCache = null;
}

export function getLevinesLawPost(slug: string): LawPost | null {
  const normalized = normalizeLawPostSlug(slug);
  if (!normalized) return null;
  return readPostFile(`${normalized}.json`);
}

export function listAllLevinesLawPosts(): LawPost[] {
  let names: string[] = [];
  try {
    names = readdirSync(postsDir());
  } catch {
    return [];
  }
  const posts: LawPost[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const post = readPostFile(name);
    if (post) posts.push(post);
  }
  return posts.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

export function saveLevinesLawPost(input: Omit<LawPost, 'updatedAt'>): LawPost {
  const slug = normalizeLawPostSlug(input.slug);
  if (!slug || !input.title.trim() || !input.bodyMarkdown.trim()) {
    throw new Error('slug, title, and body are required');
  }
  const post: LawPost = {
    ...input,
    slug,
    title: input.title.trim(),
    excerpt: input.excerpt.trim() || input.title.trim(),
    bodyMarkdown: input.bodyMarkdown,
    published: input.published,
    date: input.date || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  mkdirSync(postsDir(), { recursive: true });
  writeFileSync(join(postsDir(), `${slug}.json`), JSON.stringify(post, null, 2));
  clearPostCache();
  return post;
}

export function deleteLevinesLawPost(slug: string): boolean {
  const normalized = normalizeLawPostSlug(slug);
  if (!normalized) return false;
  try {
    unlinkSync(join(postsDir(), `${normalized}.json`));
    clearPostCache();
    return true;
  } catch {
    return false;
  }
}

export function renameLevinesLawPostFile(fromSlug: string, toSlug: string): void {
  const from = normalizeLawPostSlug(fromSlug);
  const to = normalizeLawPostSlug(toSlug);
  if (!from || !to || from === to) return;
  renameSync(join(postsDir(), `${from}.json`), join(postsDir(), `${to}.json`));
  clearPostCache();
}

/** Stored posts are imported HTML. Drop scripts before rendering. */
export function renderLawPostHtml(body: string): string {
  return body
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*|[^\s>]+)/gi, '');
}

export type LawVideo = {
  slug: string;
  title: string;
  vimeoId: string | null;
};

export function listLevinesLawVideos(): LawVideo[] {
  try {
    const raw = JSON.parse(readFileSync(join(projectRoot(), 'content/levineslaw/videos.json'), 'utf8')) as LawVideo[];
    return Array.isArray(raw) ? raw.filter((video) => video.slug && video.title) : [];
  } catch {
    return [];
  }
}

export function getLevinesLawVideo(slug: string): LawVideo | null {
  const normalized = slug.trim().toLowerCase();
  return listLevinesLawVideos().find((video) => video.slug === normalized) ?? null;
}

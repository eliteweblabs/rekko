/**
 * Law-office public pages. Copy lives in config/sites/levineslaw-content.json
 * (the same document CMSpeak edits). This install renders it; rekko.studio
 * renders config/sites/reave-config.json the same way.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

export function levinesLawContent(): LawContent {
  if (cache) return cache;
  const file = join(projectRoot(), 'config/sites/levineslaw-content.json');
  cache = JSON.parse(readFileSync(file, 'utf8')) as LawContent;
  return cache;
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

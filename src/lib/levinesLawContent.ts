/**
 * Law-office public pages. Copy lives in config/sites/levineslaw-content.json
 * (the same document CMSpeak edits). This install renders it; rekko.studio
 * renders config/sites/reave-config.json the same way.
 */
import { readdirSync, readFileSync } from 'node:fs';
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

/**
 * Levine's Law post images — DevKinsta mirror → public static files (default) and/or
 * client Postgres media_library when LEVINES_DATABASE_PUBLIC_URL is set.
 *
 * Default (--static): copies bytes to public/sites/levineslaw/post-images/ and rewrites posts.
 * Hub .env.railway.postgres is rekko.studio — do NOT use it for levineslaw.com uploads.
 *
 *   npm run seed:levineslaw-post-media
 *   npm run seed:levineslaw-post-media -- --media-library   # client DB only
 *   LEVINES_DATABASE_PUBLIC_URL='postgresql://…' npm run seed:levineslaw-post-media -- --media-library
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const POSTS_DIR = join(ROOT, 'content/levineslaw/posts');
const PUBLIC_POST_IMAGES = join(ROOT, 'public/sites/levineslaw/post-images');
const PUBLIC_POST_IMAGES_URL = '/sites/levineslaw/post-images';
const UPLOADS_ROOT =
  process.env.LEVINES_WP_UPLOADS_ROOT?.trim() ||
  '/Users/4rgd/DevKinsta/public/httpslevineslawcom/wp-content/uploads';

type SeedItem = {
  slug: string;
  /** Path under wp-content/uploads */
  relative: string;
  /** Basename under public/sites/levineslaw/post-images/ */
  staticFile: string;
  alt: string;
  /** Match imported URLs whose basename (no size suffix) equals this key */
  contentKey: string;
  replace?: boolean;
};

const SEED: SeedItem[] = [
  {
    slug: 'levines-johnsonbox',
    relative: '2020/08/johnsonbox_img.png',
    staticFile: 'johnsonbox_img.png',
    alt: 'Barry Levine call to action',
    contentKey: 'johnsonbox_img',
  },
  {
    slug: 'levines-johnsonbox-1',
    relative: '2020/08/johnsonbox_img-1.png',
    staticFile: 'johnsonbox_img-1.png',
    alt: 'Barry Levine call to action',
    contentKey: 'johnsonbox_img-1',
  },
  {
    slug: 'levines-foreclosures',
    relative: '2022/05/foreclosures.jpg',
    staticFile: 'foreclosures.jpg',
    alt: 'Foreclosure',
    contentKey: 'foreclosures-1',
  },
  {
    slug: 'levines-balancing-personal-finances',
    relative: '2023/05/Balancing-Personal-Finances-Business-Challenges.jpg',
    staticFile: 'balancing-personal-finances.jpg',
    alt: 'Balancing personal finances and business challenges',
    contentKey: 'balancing-personal-finances-business-challenges',
  },
  {
    slug: 'levines-personal-vs-business-bankruptcy',
    relative: '2023/05/Understanding-The-Differences-Between-Personal-Business-Bankruptcy.jpg',
    staticFile: 'personal-vs-business-bankruptcy.jpg',
    alt: 'Personal versus business bankruptcy',
    contentKey: 'understanding-the-differences-between-personal-business-bankruptcy',
  },
  {
    slug: 'levines-filing-bankruptcy-faq',
    relative: '2023/06/Answers-To-Some-Common-Questions-About-Filing-For-Bankruptcy.jpg',
    staticFile: 'filing-bankruptcy-faq.jpg',
    alt: 'Common questions about filing for bankruptcy',
    contentKey: 'answers-to-some-common-questions-about-filing-for-bankruptcy',
  },
  {
    slug: 'levines-credit-card-business-finance',
    relative: '2023/06/Financing-A-Business-With-A-Credit-Card-Risks-And-Rewards.jpg',
    staticFile: 'credit-card-business.jpg',
    alt: 'Financing a business with a credit card',
    contentKey: 'financing-a-business-with-a-credit-card-risks-and-rewards',
  },
  {
    slug: 'levines-court-opinion-personal-finance',
    relative: '2023/07/Exploring-Court-Opinion-On-Personally-Financing-A-Business-1113027740.jpg',
    staticFile: 'court-opinion-personal-finance.jpg',
    alt: 'Court opinion on personally financing a business',
    contentKey: 'exploring-court-opinion-on-personally-financing-a-business-1113027740',
  },
  {
    slug: 'levines-personal-funds-business',
    relative:
      '2023/07/Using-Personal-Funds-To-Finance-A-Business-Navigating-The-Complexities-Of-Bankruptcy-And-Liability.jpg',
    staticFile: 'personal-funds-business.jpg',
    alt: 'Using personal funds to finance a business',
    contentKey:
      'using-personal-funds-to-finance-a-business-navigating-the-complexities-of-bankruptcy-and-liability',
  },
  {
    slug: 'levines-debt-consolidation-pitfalls',
    relative: '2024/01/Understanding-The-Pitfalls-Of-Debt-Consolidation-And-Settlement-730537759.jpg',
    staticFile: 'debt-consolidation-pitfalls.jpg',
    alt: 'Pitfalls of debt consolidation and settlement',
    contentKey: 'understanding-the-pitfalls-of-debt-consolidation-and-settlement-730537759',
  },
  {
    slug: 'levines-creditor-negotiations',
    relative: '2024/02/Navigating-Bankruptcy-Vs.-Creditor-Negotiations-With-Legal-Aid-550649596.jpg',
    staticFile: 'creditor-negotiations.jpg',
    alt: 'Bankruptcy versus creditor negotiations',
    contentKey: 'navigating-bankruptcy-vs.-creditor-negotiations-with-legal-aid-550649596',
  },
  {
    slug: 'levines-debt-consolidation-attorneys',
    relative:
      '2024/02/The-Role-Of-Attorneys-In-Navigating-Debt-Consolidation-And-Settlement-1414267418.jpg',
    staticFile: 'debt-consolidation-attorneys.jpg',
    alt: 'Attorneys and debt consolidation',
    contentKey: 'the-role-of-attorneys-in-navigating-debt-consolidation-and-settlement-1414267418',
  },
];

const CONTENT_KEY_TO_SLUG = new Map(SEED.map((item) => [item.contentKey.toLowerCase(), item.slug]));
const SLUG_TO_PUBLIC = new Map(
  SEED.map((item) => [item.slug, `${PUBLIC_POST_IMAGES_URL}/${item.staticFile}`]),
);

function mimeFor(filename: string): string | null {
  const name = filename.toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.gif')) return 'image/gif';
  return null;
}

function readDotEnvFile(): Record<string, string> {
  const envPath = join(ROOT, '.env');
  const out: Record<string, string> = {};
  if (!existsSync(envPath)) return out;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function readPostgresPublicEnv(): Record<string, string> {
  const envPath = join(ROOT, '.env.railway.postgres');
  const out: Record<string, string> = {};
  if (!existsSync(envPath)) return out;
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

function databaseUrl(): string {
  const fileEnv = readDotEnvFile();
  const postgresEnv = readPostgresPublicEnv();
  const onRailway = Boolean(process.env.RAILWAY_ENVIRONMENT?.trim());
  const candidates = onRailway
    ? [process.env.DATABASE_URL, fileEnv.DATABASE_URL]
    : [
        process.env.LEVINES_DATABASE_PUBLIC_URL,
        process.env.DATABASE_PUBLIC_URL,
        fileEnv.DATABASE_PUBLIC_URL,
        postgresEnv.DATABASE_PUBLIC_URL,
        process.env.DATABASE_URL,
        fileEnv.DATABASE_URL,
      ];
  for (const raw of candidates) {
    const url = raw?.trim();
    if (!url) continue;
    if (!onRailway && url.includes('.railway.internal')) continue;
    return url;
  }
  throw new Error(
    onRailway
      ? 'Set DATABASE_URL on the Railway service'
      : 'Set DATABASE_PUBLIC_URL or a public DATABASE_URL (not *.railway.internal)',
  );
}

function contentKeyFromUploadUrl(url: string): string | null {
  const match = url.match(/\/wp-content\/uploads\/[^\s"'<>]+/i);
  if (!match) return null;
  const segment = match[0].replace(/\\+$/g, '');
  const file = basename(segment);
  const withoutExt = file.replace(/\.[a-z0-9]+$/i, '');
  const withoutSize = withoutExt.replace(/-\d+x\d+$/i, '');
  return withoutSize.toLowerCase();
}

function publicUrlForSlug(slug: string, useMediaLibrary: boolean): string | null {
  if (useMediaLibrary) return `/api/media/${slug}`;
  return SLUG_TO_PUBLIC.get(slug) ?? null;
}

function publicUrlForKey(key: string, useMediaLibrary: boolean): string | null {
  const slug = CONTENT_KEY_TO_SLUG.get(key.toLowerCase());
  if (!slug) return null;
  return publicUrlForSlug(slug, useMediaLibrary);
}

function copyStaticPostImages(): void {
  mkdirSync(PUBLIC_POST_IMAGES, { recursive: true });
  for (const item of SEED) {
    const src = join(UPLOADS_ROOT, item.relative);
    const dest = join(PUBLIC_POST_IMAGES, item.staticFile);
    if (!existsSync(src)) {
      console.warn(`missing ${src}`);
      continue;
    }
    copyFileSync(src, dest);
    console.log(`static ${item.staticFile}`);
  }
}

function rewritePostBody(
  body: string,
  useMediaLibrary: boolean,
): { html: string; replaced: number; unknown: string[] } {
  const wpUrlRe =
    /https?:\/\/(?:www\.)?levineslaw\.com\/wp-content\/uploads\/[^\s"'<>]+/gi;
  const apiMediaRe = /\/api\/media\/(levines-[a-z0-9-]+)/gi;
  const unknown = new Set<string>();
  let replaced = 0;
  let html = body.replace(wpUrlRe, (url) => {
    const key = contentKeyFromUploadUrl(url);
    if (!key) return url;
    const next = publicUrlForKey(key, useMediaLibrary);
    if (!next) {
      unknown.add(key);
      return url;
    }
    replaced += 1;
    return next;
  });
  html = html.replace(apiMediaRe, (match, slug: string) => {
    const next = publicUrlForSlug(slug, useMediaLibrary);
    if (!next || next === match) return match;
    replaced += 1;
    return next;
  });
  return { html, replaced, unknown: [...unknown] };
}

async function uploadSeed(): Promise<void> {
  const url = databaseUrl();
  const ssl = /sslmode=(require|verify-full|verify-ca)/i.test(url)
    ? { rejectUnauthorized: false }
    : undefined;
  const pool = new pg.Pool({ connectionString: url, ssl, max: 2 });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS media_library (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      filename      TEXT NOT NULL,
      media_type    TEXT NOT NULL,
      size_bytes    BIGINT NOT NULL,
      data_base64   TEXT NOT NULL,
      alt_text      TEXT,
      uploaded_by   TEXT,
      slug          TEXT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE media_library ADD COLUMN IF NOT EXISTS slug TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS media_library_slug_uidx
      ON media_library (slug) WHERE slug IS NOT NULL AND btrim(slug) <> '';
  `);

  const { rows: existing } = await pool.query<{ id: string; slug: string | null }>(
    `SELECT id, slug FROM media_library WHERE slug IS NOT NULL`,
  );
  const bySlug = new Map(existing.map((r) => [r.slug as string, r.id]));

  let added = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;

  for (const item of SEED) {
    const abs = join(UPLOADS_ROOT, item.relative);
    if (!existsSync(abs)) {
      console.warn(`missing file ${abs}`);
      failed += 1;
      continue;
    }

    const filename = basename(item.relative);
    const mediaType = mimeFor(filename);
    if (!mediaType) {
      console.warn(`unsupported type ${item.relative}`);
      failed += 1;
      continue;
    }

    const buf = readFileSync(abs);
    const dataBase64 = buf.toString('base64');
    const existingId = bySlug.get(item.slug);

    if (existingId && !item.replace) {
      skipped += 1;
      continue;
    }

    if (existingId && item.replace) {
      await pool.query(
        `UPDATE media_library
         SET filename = $2, media_type = $3, size_bytes = $4, data_base64 = $5, alt_text = $6
         WHERE id = $1`,
        [existingId, filename, mediaType, buf.length, dataBase64, item.alt],
      );
      updated += 1;
      console.log(`replaced ${item.slug}`);
      continue;
    }

    try {
      await pool.query(
        `INSERT INTO media_library (filename, media_type, size_bytes, data_base64, alt_text, uploaded_by, slug)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [filename, mediaType, buf.length, dataBase64, item.alt, 'seed-levineslaw-post-media', item.slug],
      );
      added += 1;
      console.log(`added ${item.slug}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (message.includes('duplicate key') || message.includes('media_library_slug_uidx')) {
        skipped += 1;
        console.log(`skip exists ${item.slug}`);
      } else {
        console.error(`failed ${item.slug}:`, message);
        failed += 1;
      }
    }
  }

  await pool.end();
  console.log(`upload: added=${added} updated=${updated} skipped=${skipped} failed=${failed}`);
  if (failed) process.exitCode = 1;
}

function rewritePosts(useMediaLibrary: boolean): void {
  const files = readdirSync(POSTS_DIR).filter((f) => f.endsWith('.json'));
  let postsUpdated = 0;
  let urlReplaced = 0;
  const allUnknown = new Set<string>();

  for (const file of files) {
    const path = join(POSTS_DIR, file);
    const raw = JSON.parse(readFileSync(path, 'utf8')) as { bodyMarkdown?: string };
    const body = raw.bodyMarkdown ?? '';
    const hasLegacy =
      body.includes('wp-content/uploads') || body.includes('/api/media/levines-');
    if (!hasLegacy) continue;

    const { html, replaced, unknown } = rewritePostBody(body, useMediaLibrary);
    if (replaced === 0) continue;

    unknown.forEach((u) => allUnknown.add(u));
    raw.bodyMarkdown = html;
    writeFileSync(path, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
    postsUpdated += 1;
    urlReplaced += replaced;
    console.log(`rewrote ${file} (${replaced} URLs)`);
  }

  console.log(`rewrite: posts=${postsUpdated} urls=${urlReplaced}`);
  if (allUnknown.size) {
    console.warn('unmapped content keys:', [...allUnknown].sort().join(', '));
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  const useMediaLibrary = process.argv.includes('--media-library');
  const upload = !process.argv.includes('--rewrite-only') && useMediaLibrary;
  const rewrite = !process.argv.includes('--upload-only');
  const force = process.argv.includes('--force');

  if (force) {
    for (const item of SEED) item.replace = true;
  }

  if (!useMediaLibrary && !process.argv.includes('--upload-only')) {
    copyStaticPostImages();
  }
  if (upload) await uploadSeed();
  if (rewrite) rewritePosts(useMediaLibrary);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
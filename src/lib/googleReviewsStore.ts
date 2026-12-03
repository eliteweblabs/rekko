/**
 * Public Google™ Reviews — the listing is configured here.
 * Where the block appears stays in the front-end site JSON (`landing.googleReviews`).
 */
import pg from 'pg';
import { getPgPool } from './pgPool';
import { extractGooglePlaceId } from './onlineReviewsSync';

export type GoogleReviewsConfig = {
  googlePlaceId: string | null;
  googleMapsUrl: string | null;
  /** 1–5. Reviews below this are hidden. Google still returns at most five. */
  minRating: number;
  /** 1–5. */
  maxReviews: number;
  updatedAt: string | null;
};

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS google_reviews_config (
  id               INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  google_place_id  TEXT,
  google_maps_url  TEXT,
  min_rating       INT NOT NULL DEFAULT 1,
  max_reviews      INT NOT NULL DEFAULT 5,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

let _schemaReady: Promise<void> | null = null;

function defaultConfig(): GoogleReviewsConfig {
  return {
    googlePlaceId: null,
    googleMapsUrl: null,
    minRating: 1,
    maxReviews: 5,
    updatedAt: null,
  };
}

export function clampGoogleReviewBound(raw: unknown, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(5, Math.round(n)));
}

function cleanUrl(raw: string | null | undefined): string | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) return null;
  return value;
}

/** A pasted Place ID or Maps URL. Short links may not contain the id yet. */
export function parseGoogleReviewsPlaceInput(raw: string): {
  placeId: string | null;
  mapsUrl: string | null;
} {
  const value = String(raw ?? '').trim();
  if (!value) return { placeId: null, mapsUrl: null };
  return {
    placeId: extractGooglePlaceId(value),
    mapsUrl: cleanUrl(value),
  };
}

async function ensureSchema(): Promise<pg.Pool | null> {
  const pool = getPgPool();
  if (!pool) return null;
  if (!_schemaReady) {
    _schemaReady = pool
      .query(SCHEMA_SQL)
      .then(() => undefined)
      .catch((e) => {
        _schemaReady = null;
        throw e;
      });
  }
  await _schemaReady;
  return pool;
}

function rowToConfig(row: pg.QueryResultRow | undefined): GoogleReviewsConfig {
  if (!row) return defaultConfig();
  return {
    googlePlaceId: row.google_place_id ? String(row.google_place_id) : null,
    googleMapsUrl: row.google_maps_url ? String(row.google_maps_url) : null,
    minRating: clampGoogleReviewBound(row.min_rating, 1),
    maxReviews: clampGoogleReviewBound(row.max_reviews, 5),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function getGoogleReviewsConfig(): Promise<GoogleReviewsConfig> {
  const pool = await ensureSchema();
  if (!pool) return defaultConfig();

  await pool.query(
    `INSERT INTO google_reviews_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`,
  );
  const { rows } = await pool.query(
    `SELECT google_place_id, google_maps_url, min_rating, max_reviews, updated_at
     FROM google_reviews_config WHERE id = 1`,
  );
  return rowToConfig(rows[0]);
}

export async function saveGoogleReviewsConfig(patch: {
  placeInput?: string;
  mapsUrl?: string;
  minRating?: unknown;
  maxReviews?: unknown;
}): Promise<GoogleReviewsConfig> {
  const pool = await ensureSchema();
  if (!pool) throw new Error('Database not configured');

  await pool.query(
    `INSERT INTO google_reviews_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`,
  );
  const current = await getGoogleReviewsConfig();

  let googlePlaceId = current.googlePlaceId;
  let googleMapsUrl = current.googleMapsUrl;

  if (patch.placeInput !== undefined) {
    const parsed = parseGoogleReviewsPlaceInput(patch.placeInput);
    googlePlaceId = parsed.placeId;
    if (parsed.mapsUrl) googleMapsUrl = parsed.mapsUrl;
    else if (!String(patch.placeInput).trim()) googlePlaceId = null;
  }

  if (patch.mapsUrl !== undefined) {
    const explicit = cleanUrl(patch.mapsUrl);
    const fromPlace = patch.placeInput !== undefined ? cleanUrl(patch.placeInput) : null;
    googleMapsUrl = explicit || fromPlace;
    if (!googlePlaceId && googleMapsUrl) {
      googlePlaceId = extractGooglePlaceId(googleMapsUrl);
    }
  }

  const minRating =
    patch.minRating !== undefined
      ? clampGoogleReviewBound(patch.minRating, current.minRating)
      : current.minRating;
  const maxReviews =
    patch.maxReviews !== undefined
      ? clampGoogleReviewBound(patch.maxReviews, current.maxReviews)
      : current.maxReviews;

  await pool.query(
    `UPDATE google_reviews_config
     SET google_place_id = $1,
         google_maps_url = $2,
         min_rating = $3,
         max_reviews = $4,
         updated_at = now()
     WHERE id = 1`,
    [googlePlaceId, googleMapsUrl, minRating, maxReviews],
  );

  return getGoogleReviewsConfig();
}

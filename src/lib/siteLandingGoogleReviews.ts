/**
 * Google reviews for config-driven landing pages.
 *
 * The Google™ Reviews module (`google_reviews`) stores the listing in admin.
 * The front-end site JSON decides placement via `landing.googleReviews`.
 * Older sites that put `googlePlaceId` on `landing.reviews` keep loading live quotes.
 */
import { hasFeature } from './features';
import { isModuleRuntimeAllowed } from './deployModuleStatus';
import { searchPlaceDetails } from './googlePlaceDetails';
import { getGoogleMapsApiKey } from './googleMapsApiKey';
import {
  clampGoogleReviewBound,
  getGoogleReviewsConfig,
  type GoogleReviewsConfig,
} from './googleReviewsStore';
import { extractGooglePlaceId } from './onlineReviewsSync';
import type { SiteLandingConfig, SiteLandingReview } from './siteContent';

export type SiteLandingReviewsConfig = {
  heading: string;
  intro?: string;
  items?: SiteLandingReview[];
  googleMapsUrl?: string;
  googlePlaceId?: string;
  googlePlaceQuery?: string;
  minRating?: number;
  maxReviews?: number;
};

type GoogleReview = {
  rating?: number;
  text?: { text?: string };
  originalText?: { text?: string };
  authorAttribution?: { displayName?: string; uri?: string };
};

type PlaceReviewBundle = {
  placeId: string;
  name: string;
  rating: number | null;
  userRatingCount: number | null;
  mapsUri: string | null;
  reviews: GoogleReview[];
};

const CACHE_MS = 15 * 60 * 1000;
const reviewCache = new Map<string, { at: number; bundle: PlaceReviewBundle }>();

function starsForRating(rating: number | undefined): string {
  const n = Math.round(Number(rating) || 0);
  if (n <= 0) return '';
  return '★'.repeat(Math.max(1, Math.min(5, n)));
}

function cacheKey(placeId: string): string {
  return placeId.replace(/^places\//, '').trim();
}

async function fetchPlaceReviewBundle(
  placeId: string,
): Promise<{ ok: true; bundle: PlaceReviewBundle } | { ok: false; error: string }> {
  const id = cacheKey(placeId);
  if (!id) return { ok: false, error: 'Place ID is empty' };

  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return { ok: false, error: 'Set GOOGLE_MAPS_API_KEY or GOOGLE_PLACES_API_KEY' };
  }

  const cached = reviewCache.get(id);
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return { ok: true, bundle: cached.bundle };
  }

  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`, {
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'id,displayName,rating,userRatingCount,googleMapsUri,reviews',
      },
    });
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      displayName?: { text?: string };
      rating?: number;
      userRatingCount?: number;
      googleMapsUri?: string;
      reviews?: GoogleReview[];
      error?: { message?: string; status?: string };
    };
    if (!res.ok) {
      const message = data.error?.message || `Google Places returned ${res.status}`;
      return { ok: false, error: message };
    }
    const bundle: PlaceReviewBundle = {
      placeId: String(data.id || id).replace(/^places\//, ''),
      name: data.displayName?.text?.trim() || '',
      rating: Number.isFinite(Number(data.rating)) ? Number(data.rating) : null,
      userRatingCount: Number.isFinite(Number(data.userRatingCount))
        ? Number(data.userRatingCount)
        : null,
      mapsUri: data.googleMapsUri?.trim() || null,
      reviews: Array.isArray(data.reviews) ? data.reviews : [],
    };
    reviewCache.set(id, { at: Date.now(), bundle });
    return { ok: true, bundle };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not reach Google Places';
    return { ok: false, error: message };
  }
}

async function resolvePlaceId(config: SiteLandingReviewsConfig): Promise<string | null> {
  const explicit = config.googlePlaceId?.trim();
  if (explicit) return explicit.replace(/^places\//, '');

  const mapsUrl = config.googleMapsUrl?.trim();
  if (mapsUrl) {
    const direct = extractGooglePlaceId(mapsUrl);
    if (direct) return direct;
    try {
      const res = await fetch(mapsUrl, { redirect: 'follow' });
      const fromRedirect = extractGooglePlaceId(res.url);
      if (fromRedirect) return fromRedirect;
    } catch {
      /* fall through to text search */
    }
  }

  const query = config.googlePlaceQuery?.trim();
  if (!query) return null;

  const details = await searchPlaceDetails(query, {
    near: 'Western Massachusetts',
    locationBias: 'Longmeadow, MA',
  });
  return details?.placeId ?? null;
}

function mapGoogleReview(review: GoogleReview, mapsUrl?: string): SiteLandingReview | null {
  const quote = (review.text?.text || review.originalText?.text || '').trim();
  if (!quote) return null;
  const author = review.authorAttribution?.displayName?.trim() || 'Google reviewer';
  const href = review.authorAttribution?.uri?.trim() || mapsUrl?.trim() || undefined;
  return {
    quote,
    cite: author,
    stars: starsForRating(review.rating),
    href,
  };
}

function reviewDedupeKey(item: SiteLandingReview): string {
  return item.quote.trim().toLowerCase().slice(0, 120);
}

/** Live Google reviews first; static config fills gaps. Dedupes by quote prefix. */
function mergeLandingReviews(
  fallback: SiteLandingReview[],
  live: SiteLandingReview[],
  mapsUrl?: string,
): SiteLandingReview[] {
  const defaultHref = mapsUrl?.trim() || undefined;
  const withHref = (item: SiteLandingReview): SiteLandingReview => ({
    ...item,
    href: item.href?.trim() || defaultHref,
  });

  const seen = new Set<string>();
  const out: SiteLandingReview[] = [];

  for (const item of [...live.map(withHref), ...fallback.map(withHref)]) {
    const key = reviewDedupeKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }

  return out;
}

function selectLiveReviews(
  raw: GoogleReview[],
  mapsUrl: string | undefined,
  minRating: number,
  maxReviews: number,
): SiteLandingReview[] {
  return raw
    .filter((review) => {
      const rating = Number(review.rating);
      if (!Number.isFinite(rating)) return minRating <= 1;
      return rating >= minRating;
    })
    .slice(0, maxReviews)
    .map((review) => mapGoogleReview(review, mapsUrl))
    .filter((item): item is SiteLandingReview => item !== null);
}

/** Static config items supplement live Google reviews; both are shown when available. */
export async function loadSiteLandingReviews(
  config: SiteLandingReviewsConfig | undefined,
): Promise<{ heading: string; intro?: string; items: SiteLandingReview[]; mapsUrl?: string } | null> {
  if (!config?.heading) return null;

  const fallbackItems = config.items ?? [];
  const minRating = clampGoogleReviewBound(config.minRating, 1);
  const maxReviews = clampGoogleReviewBound(config.maxReviews, 5);
  let mapsUrl = config.googleMapsUrl?.trim() || undefined;

  let liveItems: SiteLandingReview[] = [];
  const placeId = await resolvePlaceId(config);
  if (placeId) {
    const fetched = await fetchPlaceReviewBundle(placeId);
    if (fetched.ok) {
      mapsUrl = mapsUrl || fetched.bundle.mapsUri || undefined;
      liveItems = selectLiveReviews(fetched.bundle.reviews, mapsUrl, minRating, maxReviews);
    }
  }

  const items = mergeLandingReviews(fallbackItems, liveItems, mapsUrl);
  if (items.length) {
    return {
      heading: config.heading,
      intro: config.intro,
      items,
      mapsUrl,
    };
  }

  if (fallbackItems.length) {
    return {
      heading: config.heading,
      intro: config.intro,
      items: mergeLandingReviews(fallbackItems, [], mapsUrl),
      mapsUrl,
    };
  }

  return mapsUrl
    ? { heading: config.heading, intro: config.intro, items: [], mapsUrl }
    : null;
}

export type GoogleReviewsPreview = {
  placeId: string;
  name: string;
  rating: number | null;
  userRatingCount: number | null;
  mapsUrl: string | null;
  reviews: SiteLandingReview[];
};

/** Admin “Check listing” — does not write config. */
export async function previewGoogleReviews(input: {
  googlePlaceId?: string | null;
  googleMapsUrl?: string | null;
  minRating?: unknown;
  maxReviews?: unknown;
}): Promise<{ ok: true; preview: GoogleReviewsPreview } | { ok: false; error: string }> {
  const config: SiteLandingReviewsConfig = {
    heading: 'Reviews',
    googlePlaceId: input.googlePlaceId?.trim() || undefined,
    googleMapsUrl: input.googleMapsUrl?.trim() || undefined,
    minRating: clampGoogleReviewBound(input.minRating, 1),
    maxReviews: clampGoogleReviewBound(input.maxReviews, 5),
  };
  const placeId = await resolvePlaceId(config);
  if (!placeId) {
    return { ok: false, error: 'Could not resolve a Google Place ID from that value.' };
  }
  const fetched = await fetchPlaceReviewBundle(placeId);
  if (!fetched.ok) return fetched;
  const mapsUrl = config.googleMapsUrl || fetched.bundle.mapsUri || undefined;
  return {
    ok: true,
    preview: {
      placeId: fetched.bundle.placeId,
      name: fetched.bundle.name,
      rating: fetched.bundle.rating,
      userRatingCount: fetched.bundle.userRatingCount,
      mapsUrl: mapsUrl ?? null,
      reviews: selectLiveReviews(
        fetched.bundle.reviews,
        mapsUrl,
        config.minRating ?? 1,
        config.maxReviews ?? 5,
      ),
    },
  };
}

function googleReviewsModuleOn(): boolean {
  return hasFeature('google_reviews') && isModuleRuntimeAllowed('google_reviews');
}

function placementFromLanding(
  landing: SiteLandingConfig,
): { heading?: string; intro?: string } | null {
  const raw = landing.googleReviews;
  if (raw === true) return {};
  if (raw && typeof raw === 'object') return raw;
  return null;
}

function reviewsUseGoogle(landing: SiteLandingConfig): boolean {
  const reviews = landing.reviews;
  return Boolean(
    reviews?.googlePlaceId?.trim() ||
      reviews?.googleMapsUrl?.trim() ||
      reviews?.googlePlaceQuery?.trim(),
  );
}

async function hydrateReviews(
  landing: SiteLandingConfig,
  source: SiteLandingReviewsConfig,
): Promise<SiteLandingConfig> {
  const loaded = await loadSiteLandingReviews(source);
  if (!loaded) return landing;
  return {
    ...landing,
    reviews: {
      ...landing.reviews,
      heading: loaded.heading,
      intro: loaded.intro,
      items: loaded.items,
      googleMapsUrl: loaded.mapsUrl || landing.reviews?.googleMapsUrl,
      googlePlaceId: source.googlePlaceId || landing.reviews?.googlePlaceId,
      googlePlaceQuery: landing.reviews?.googlePlaceQuery,
    },
  };
}

/**
 * Fill `landing.reviews` from the Google™ Reviews module when the site JSON places it.
 * Safe to call more than once. No-ops when the module is off and the JSON has no Google fields.
 */
export async function withPublicGoogleReviews(
  landing: SiteLandingConfig,
): Promise<SiteLandingConfig> {
  const placement = placementFromLanding(landing);
  const legacyGoogle = reviewsUseGoogle(landing);
  const moduleOn = googleReviewsModuleOn();

  if (!moduleOn) {
    if (!legacyGoogle || !landing.reviews?.heading) return landing;
    return hydrateReviews(landing, landing.reviews);
  }

  if (!placement && !legacyGoogle) return landing;

  let admin: GoogleReviewsConfig | null = null;
  try {
    admin = await getGoogleReviewsConfig();
  } catch {
    admin = null;
  }

  const reviews = landing.reviews;
  const heading = (placement?.heading || reviews?.heading || 'Reviews').trim();
  if (!heading) return landing;

  return hydrateReviews(landing, {
    heading,
    intro: placement?.intro ?? reviews?.intro,
    items: reviews?.items,
    googleMapsUrl: admin?.googleMapsUrl || reviews?.googleMapsUrl,
    googlePlaceId: admin?.googlePlaceId || reviews?.googlePlaceId,
    googlePlaceQuery: admin?.googlePlaceId ? undefined : reviews?.googlePlaceQuery,
    minRating: admin?.minRating,
    maxReviews: admin?.maxReviews,
  });
}

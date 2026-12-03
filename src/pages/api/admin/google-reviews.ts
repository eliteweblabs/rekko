/**
 * GET  /api/admin/google-reviews — listing config for the public reviews block
 * POST /api/admin/google-reviews — save config, or preview the listing
 */
import type { APIContext } from 'astro';
import { requireDashboardUser } from '../../../lib/dashboardAuth';
import { hasFeature } from '../../../lib/features';
import { getGoogleMapsApiKey } from '../../../lib/googleMapsApiKey';
import {
  getGoogleReviewsConfig,
  saveGoogleReviewsConfig,
  parseGoogleReviewsPlaceInput,
} from '../../../lib/googleReviewsStore';
import { previewGoogleReviews } from '../../../lib/siteLandingGoogleReviews';
import { jsonResponse } from '../../../lib/apiResponse';

export const prerender = false;

function featureGate(): Response | null {
  if (!hasFeature('google_reviews')) {
    return jsonResponse({ error: 'google_reviews not enabled' }, 404);
  }
  return null;
}

export async function GET(context: APIContext): Promise<Response> {
  const auth = await requireDashboardUser(context);
  if (auth instanceof Response) return auth;
  const blocked = featureGate();
  if (blocked) return blocked;

  const config = await getGoogleReviewsConfig();
  return jsonResponse({
    ok: true,
    config,
    googlePlacesConfigured: Boolean(getGoogleMapsApiKey()),
    placement: {
      key: 'landing.googleReviews',
      example: {
        heading: 'What clients are saying',
        intro: 'Reviews from our Google listing.',
      },
    },
  });
}

export async function POST(context: APIContext): Promise<Response> {
  const auth = await requireDashboardUser(context);
  if (auth instanceof Response) return auth;
  const blocked = featureGate();
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const action = String(body.action ?? 'save').trim();

  if (action === 'preview') {
    const current = await getGoogleReviewsConfig();
    const parsed =
      body.placeInput !== undefined
        ? parseGoogleReviewsPlaceInput(String(body.placeInput ?? ''))
        : { placeId: current.googlePlaceId, mapsUrl: current.googleMapsUrl };
    const mapsUrl =
      body.mapsUrl !== undefined
        ? String(body.mapsUrl ?? '').trim() || parsed.mapsUrl
        : parsed.mapsUrl || current.googleMapsUrl;
    const preview = await previewGoogleReviews({
      googlePlaceId: parsed.placeId || current.googlePlaceId,
      googleMapsUrl: mapsUrl,
      minRating: body.minRating !== undefined ? body.minRating : current.minRating,
      maxReviews: body.maxReviews !== undefined ? body.maxReviews : current.maxReviews,
    });
    if (!preview.ok) return jsonResponse({ ok: false, error: preview.error }, 400);
    return jsonResponse({ ok: true, preview });
  }

  if (action === 'save') {
    try {
      const config = await saveGoogleReviewsConfig({
        placeInput: body.placeInput !== undefined ? String(body.placeInput ?? '') : undefined,
        mapsUrl: body.mapsUrl !== undefined ? String(body.mapsUrl ?? '') : undefined,
        minRating: body.minRating,
        maxReviews: body.maxReviews,
      });
      return jsonResponse({
        ok: true,
        config,
        googlePlacesConfigured: Boolean(getGoogleMapsApiKey()),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save Google Reviews';
      return jsonResponse({ ok: false, error: message }, 500);
    }
  }

  return jsonResponse({ error: 'Unknown action' }, 400);
}

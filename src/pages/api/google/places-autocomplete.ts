/**
 * GET /api/google/places-autocomplete — white-labeled address suggestions (admin).
 * Proxies Google Places Autocomplete (New) and returns plain-text predictions.
 */

import type { APIContext } from 'astro';
import { getGoogleMapsApiKey } from '../../../lib/googleMapsApiKey';
import { fetchPlaceAddress } from '../../../lib/googlePlaceDetails';
import { searchAddressSuggestions } from '../../../lib/mapbox';
import { resolvePlacesLocationBias, resolvePlacesRegionCodes } from '../../../lib/placesLocationBias';
import { requireDashboardUser } from '../../../lib/dashboardAuth';
import { jsonResponse } from '../../../lib/apiResponse';

export const prerender = false;

const PLACES_AUTOCOMPLETE_FIELD_MASK =
  'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.text.text';

type PlaceSuggestion = {
  placePrediction?: {
    placeId?: string;
    text?: { text?: string };
    structuredFormat?: {
      mainText?: { text?: string };
      secondaryText?: { text?: string };
    };
  };
};

function hasStreetNumber(value: string): boolean {
  return /\b\d{1,6}\b/.test(value);
}

async function predictionsFromPlaceIds(suggestions: PlaceSuggestion[], maxResults: number) {
  const picked = suggestions
    .map((suggestion) => suggestion.placePrediction)
    .filter((prediction) => Boolean(prediction?.placeId?.trim()))
    .slice(0, maxResults);

  const details = await Promise.all(
    picked.map((prediction) => fetchPlaceAddress(prediction?.placeId || '')),
  );
  return details
    .map((place, index) => {
      if (!place) return null;
      const suggestion = picked[index];
      const label =
        place.name ||
        cleanAddress(suggestion?.structuredFormat?.mainText?.text) ||
        cleanAddress(suggestion?.text?.text);
      const address = place.formattedAddress;
      if (!hasStreetNumber(address)) return null;
      return {
        place_id: place.placeId,
        label,
        address,
        description: address,
        lat: place.lat,
        lng: place.lng,
      };
    })
    .filter((row) => row != null);
}

function cleanAddress(address: string | undefined): string {
  if (!address) return '';
  return address.replace(/, USA$/i, '').trim();
}


export async function GET(context: APIContext): Promise<Response> {
  const auth = await requireDashboardUser(context);
  if (auth instanceof Response) return auth;
  const { userId } = auth;

  try {
    const url = new URL(context.request.url);
    const input = url.searchParams.get('input');
    const types = url.searchParams.get('types') || 'address';
    const components = url.searchParams.get('components') || '';
    const locationBias = url.searchParams.get('locationBias');
    const maxResults = parseInt(url.searchParams.get('maxResults') || '10', 10);

    if (!input) {
      return jsonResponse({ error: 'Input parameter is required' }, 400);
    }

    const apiKey = getGoogleMapsApiKey();
    if (!apiKey) {
      return jsonResponse(
        {
          error: 'Google Maps API key not configured',
          hint: 'Set GOOGLE_MAPS_API_KEY or GOOGLE_PLACES_API_KEY in your environment',
        },
        503,
      );
    }

    const googleApiUrl = new URL('https://places.googleapis.com/v1/places:autocomplete');

    const requestBody: Record<string, unknown> = {
      input,
    };

    requestBody.includedRegionCodes = resolvePlacesRegionCodes(components);

    // `address` is the admin address-field default: include businesses and
    // street addresses so typing a company/POI name returns a place with an
    // address. Omitting includedPrimaryTypes lets Places Autocomplete (New)
    // return all primary types. Street-only callers can pass types=street_address.
    if (types && types !== 'address') {
      requestBody.includedPrimaryTypes = types.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 5);
    }

    const { lat, lng } = await resolvePlacesLocationBias(locationBias);
    requestBody.locationBias = {
      circle: {
        center: {
          latitude: lat,
          longitude: lng,
        },
        // Tighter radius keeps suggestions centered on the company/office address
        // instead of scattering across the wider metro/state region.
        radius: 30000,
      },
    };

    const response = await fetch(googleApiUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': PLACES_AUTOCOMPLETE_FIELD_MASK,
      },
      body: JSON.stringify(requestBody),
    });
    const data = await response.json();

    if (!response.ok || data.error) {
      const fallback = await searchAddressSuggestions(input, maxResults);
      if (fallback.length) {
        return jsonResponse({
          status: 'OK',
          predictions: fallback.map((row) => ({
            place_id: row.placeId,
            label: row.label,
            address: row.address,
            description: row.address,
            lat: row.lat,
            lng: row.lng,
          })),
          errorMessage: null,
          provider: 'mapbox',
        });
      }

      const upstreamStatus =
        Number.isInteger(response.status) && response.status >= 400 && response.status < 600
          ? response.status
          : 502;
      return jsonResponse(
        {
          status: 'REQUEST_DENIED',
          predictions: [],
          errorMessage: data.error?.message || `Google Places API error (${response.status})`,
        },
        upstreamStatus,
      );
    }

    const suggestions = (data.suggestions || []) as PlaceSuggestion[];
    const resolved = await predictionsFromPlaceIds(suggestions, maxResults);
    if (resolved.length) {
      return jsonResponse({
        status: 'OK',
        predictions: resolved,
        errorMessage: null,
        provider: 'google',
      });
    }

    const fallback = await searchAddressSuggestions(input, maxResults);
    return jsonResponse({
      status: 'OK',
      predictions: fallback.map((row) => ({
        place_id: row.placeId,
        label: row.label,
        address: row.address,
        description: row.address,
        lat: row.lat,
        lng: row.lng,
      })),
      errorMessage: null,
      provider: fallback.length ? 'mapbox' : 'google',
    });
  } catch (error) {
    return jsonResponse(
      {
        error: 'Internal server error',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      500,
    );
  }
}

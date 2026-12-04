import { serverEnv } from './serverEnv';
import { getMapboxAccessToken } from './mapboxAccessToken';
import { getStoredCompanyConfig } from './companyConfigStore';
import type { ClientPortalGeo } from './contactApi';

export type GeocodeResult = ClientPortalGeo & {
  resolved?: string;
};

export type RouteLineString = {
  type: 'LineString';
  coordinates: [number, number][];
};

export type DirectionsResult = {
  geometry: RouteLineString;
  distanceMeters: number;
  durationSeconds: number;
  origin: { lat: number; lng: number; label?: string };
  destination: { lat: number; lng: number; label?: string };
};

let officeCoordsCache: { lat: number; lng: number; label: string } | null | undefined;

export function invalidateOfficeCoordsCache(): void {
  officeCoordsCache = undefined;
}

function cleanAddress(address: string | undefined): string {
  if (!address) return '';
  return address.replace(/, USA$/i, '').trim();
}

/** Parse "City, ST ZIP" from a US mailing address string. */
export function parseUsAddressLocation(address: string): { city: string; state: string; zip: string } | null {
  const cleaned = cleanAddress(address);
  if (!cleaned) return null;
  const match = cleaned.match(/,\s*([^,]+?),\s*([A-Z]{2})(?:\s+(\d{5}(?:-\d{4})?))?\s*$/i);
  if (!match) return null;
  return {
    city: match[1].trim(),
    state: match[2].toUpperCase(),
    zip: match[3]?.trim() || '',
  };
}

/** Reverse geocode coordinates to city/state/zip via Mapbox. */
export async function reverseGeocode(
  lat: number,
  lng: number,
): Promise<{ city: string; state: string; zip: string } | null> {
  const token = getMapboxAccessToken();
  if (!token || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json`);
  url.searchParams.set('access_token', token);
  url.searchParams.set('types', 'place,locality,postcode,region');
  url.searchParams.set('limit', '1');

  const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    features?: Array<{
      text?: string;
      place_type?: string[];
      context?: Array<{ id: string; text: string; short_code?: string }>;
    }>;
  };

  const feature = data.features?.[0];
  if (!feature) return null;

  let city = '';
  let state = '';
  let zip = '';
  for (const ctx of feature.context ?? []) {
    if (!city && (ctx.id.startsWith('place.') || ctx.id.startsWith('locality.'))) city = ctx.text;
    if (!state && ctx.id.startsWith('region.')) {
      state = (ctx.short_code ?? ctx.text).replace(/^US-/i, '').toUpperCase();
    }
    if (!zip && ctx.id.startsWith('postcode.')) zip = ctx.text;
  }
  if (!city && (feature.place_type?.includes('place') || feature.place_type?.includes('locality'))) {
    city = feature.text ?? '';
  }
  if (!city || !state) return null;
  return { city, state, zip };
}

/** Reverse geocode coordinates — Mapbox when configured, otherwise Nominatim. */
export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number,
): Promise<{ city: string; state: string; zip: string } | null> {
  const viaMapbox = await reverseGeocode(lat, lng);
  if (viaMapbox) return viaMapbox;
  return reverseGeocodeNominatim(lat, lng);
}

/**
 * Geocode a street address via Mapbox Geocoding API.
 */
export async function geocodeAddress(query: string): Promise<GeocodeResult | null> {
  const token = getMapboxAccessToken();
  const q = cleanAddress(query);
  if (!token || !q) return null;

  const url = new URL(
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json`,
  );
  url.searchParams.set('access_token', token);
  url.searchParams.set('limit', '1');
  url.searchParams.set('types', 'address,place,poi');

  const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    features?: Array<{
      id?: string;
      place_name?: string;
      center?: [number, number];
    }>;
  };

  const feature = data.features?.[0];
  const center = feature?.center;
  if (!center || center.length < 2) return null;

  const [lng, lat] = center;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return {
    lat,
    lng,
    placeId: feature.id || undefined,
    resolved: cleanAddress(feature.place_name) || q,
    geocodedAt: new Date().toISOString(),
  };
}

export type AddressSuggestion = {
  /** Place or business name shown above the street line. */
  label: string;
  /** Mailing address stored when the row is chosen. */
  address: string;
  description: string;
  placeId?: string;
  lat?: number;
  lng?: number;
};

type MapboxFeature = {
  id?: string;
  text?: string;
  place_name?: string;
  address?: string;
  relevance?: number;
  center?: [number, number];
  place_type?: string[];
  properties?: { address?: string };
  context?: Array<{ id?: string; text?: string; short_code?: string }>;
};

function hasStreetNumber(value: string): boolean {
  return /\b\d{1,6}\b/.test(value);
}

function mapboxMailingAddress(feature: MapboxFeature): string {
  const types = feature.place_type ?? [];
  const isPoi = types.includes('poi');
  const ctx = new Map<string, { text?: string; short_code?: string }>();
  for (const part of feature.context ?? []) {
    const key = String(part.id ?? '').split('.')[0];
    if (key) ctx.set(key, part);
  }
  const city = ctx.get('place')?.text?.trim() || '';
  const regionRaw = ctx.get('region')?.short_code || ctx.get('region')?.text || '';
  const region = regionRaw.replace(/^US-/i, '').trim();
  const postcode = ctx.get('postcode')?.text?.trim() || '';
  const locality = [city, [region, postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ');

  const poiLine = (feature.properties?.address || '').trim();
  if (isPoi && poiLine) {
    return cleanAddress([poiLine, locality].filter(Boolean).join(', '));
  }

  const number = (feature.address || '').trim();
  const street = (feature.text || '').trim();
  if (!isPoi && number && street) {
    return cleanAddress([`${number} ${street}`, locality].filter(Boolean).join(', '));
  }

  const parts = (feature.place_name || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const rest = isPoi ? parts.slice(1) : parts;
  return cleanAddress(rest.join(', ').replace(/, United States$/i, ''));
}

/** Address autocomplete rows for admin pickers (Mapbox, then Nominatim for street queries). */
export async function searchAddressSuggestions(
  query: string,
  limit = 8,
): Promise<AddressSuggestion[]> {
  const q = cleanAddress(query);
  if (!q) return [];
  const cap = Math.min(Math.max(limit, 1), 10);

  const token = getMapboxAccessToken();
  if (token) {
    const url = new URL(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json`,
    );
    url.searchParams.set('access_token', token);
    url.searchParams.set('limit', String(cap));
    url.searchParams.set('types', 'poi,address');
    url.searchParams.set('country', 'us');

    try {
      const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = (await res.json()) as { features?: MapboxFeature[] };
        const rows: AddressSuggestion[] = [];
        for (const feature of data.features ?? []) {
          if ((feature.relevance ?? 1) < 0.4) continue;
          const address = mapboxMailingAddress(feature);
          if (!hasStreetNumber(address)) continue;
          const isPoi = (feature.place_type ?? []).includes('poi');
          const label = isPoi ? cleanAddress(feature.text) : '';
          const [lng, lat] = feature.center ?? [];
          rows.push({
            label,
            address,
            description: address,
            placeId: feature.id || undefined,
            lat: Number.isFinite(lat) ? lat : undefined,
            lng: Number.isFinite(lng) ? lng : undefined,
          });
        }
        if (rows.length) return rows.slice(0, cap);
      }
    } catch {
      /* fall through */
    }
  }

  // Nominatim token-matches business names onto random roads ("Off of", "Devine").
  // Only use it when the query already looks like a street address.
  if (!/\d/.test(q)) return [];

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(cap));
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('countrycodes', 'us');

  try {
    const res = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'REAVE/1.0 (address autocomplete)',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      display_name?: string;
      place_id?: number;
      lat?: string;
      lon?: string;
      address?: {
        house_number?: string;
        road?: string;
        city?: string;
        town?: string;
        village?: string;
        state?: string;
        postcode?: string;
      };
    }>;
    return data
      .map((hit) => {
        const house = hit.address?.house_number?.trim() || '';
        const road = hit.address?.road?.trim() || '';
        const city = hit.address?.city || hit.address?.town || hit.address?.village || '';
        const region = (hit.address?.state || '').trim();
        const postcode = (hit.address?.postcode || '').trim();
        const line1 = house && road ? `${house} ${road}` : '';
        const locality = [city, [region, postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
        const address = line1
          ? cleanAddress([line1, locality].filter(Boolean).join(', '))
          : cleanAddress(hit.display_name);
        if (!hasStreetNumber(address)) return null;
        const lat = Number(hit.lat);
        const lng = Number(hit.lon);
        return {
          label: '',
          address,
          description: address,
          placeId: hit.place_id != null ? String(hit.place_id) : undefined,
          lat: Number.isFinite(lat) ? lat : undefined,
          lng: Number.isFinite(lng) ? lng : undefined,
        };
      })
      .filter((row): row is AddressSuggestion => row != null)
      .slice(0, cap);
  } catch {
    return [];
  }
}

/** Free geocoder fallback — OpenStreetMap Nominatim (no API key). */
export async function geocodeAddressNominatim(query: string): Promise<GeocodeResult | null> {
  const q = cleanAddress(query);
  if (!q) return null;

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', q);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  url.searchParams.set('addressdetails', '0');

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'REAVE/1.0 (address geocoding)',
      },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  const data = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
  const hit = data[0];
  const lat = Number(hit?.lat);
  const lng = Number(hit?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return {
    lat,
    lng,
    resolved: cleanAddress(hit.display_name) || q,
    geocodedAt: new Date().toISOString(),
  };
}

/** Reverse geocode via Nominatim when Mapbox is unavailable. */
export async function reverseGeocodeNominatim(
  lat: number,
  lng: number,
): Promise<{ city: string; state: string; zip: string } | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lng));
  url.searchParams.set('format', 'json');
  url.searchParams.set('addressdetails', '1');

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'REAVE/1.0 (reverse geocoding)',
      },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  const data = (await res.json()) as {
    address?: {
      city?: string;
      town?: string;
      village?: string;
      state?: string;
      postcode?: string;
    };
  };
  const addr = data.address;
  if (!addr) return null;
  const city = (addr.city || addr.town || addr.village || '').trim();
  const state = (addr.state || '').trim();
  const zip = (addr.postcode || '').trim();
  if (!city && !state) return null;
  return { city: city || 'Local Area', state, zip };
}

/**
 * Geocode a street address, preferring Mapbox and falling back to Google when
 * Mapbox is unconfigured or returns no match. Lets deployments that only set a
 * Google Maps key still resolve the company address for map bias / directions.
 */
export async function resolveAddressCoordinates(query: string): Promise<GeocodeResult | null> {
  const viaMapbox = await geocodeAddress(query);
  if (viaMapbox) return viaMapbox;

  const { geocodeAddressGoogle } = await import('./googleGeocode');
  const viaGoogle = await geocodeAddressGoogle(query);
  if (viaGoogle) return viaGoogle;

  return geocodeAddressNominatim(query);
}

/** Office / job-site origin for driving directions (company address, then BOOKING_DEFAULT_ADDRESS). */
export async function getOfficeCoordinates(): Promise<{ lat: number; lng: number; label: string } | null> {
  if (officeCoordsCache !== undefined) return officeCoordsCache;

  const stored = await getStoredCompanyConfig();
  const storedAddress = stored?.address?.trim() || '';
  if (storedAddress) {
    if (stored?.geo && Number.isFinite(stored.geo.lat) && Number.isFinite(stored.geo.lng)) {
      officeCoordsCache = {
        lat: stored.geo.lat,
        lng: stored.geo.lng,
        label: storedAddress,
      };
      return officeCoordsCache;
    }

    const geocodedStored = await resolveAddressCoordinates(storedAddress);
    if (geocodedStored) {
      officeCoordsCache = {
        lat: geocodedStored.lat,
        lng: geocodedStored.lng,
        label: geocodedStored.resolved || storedAddress,
      };
      return officeCoordsCache;
    }
  }

  const label = serverEnv('BOOKING_DEFAULT_ADDRESS')?.trim() || '';
  if (!label) {
    officeCoordsCache = null;
    return null;
  }

  const geocoded = await resolveAddressCoordinates(label);
  if (!geocoded) {
    officeCoordsCache = null;
    return null;
  }

  officeCoordsCache = {
    lat: geocoded.lat,
    lng: geocoded.lng,
    label: geocoded.resolved || label,
  };
  return officeCoordsCache;
}

/** Fetch a driving route between two coordinates. */
export async function getDrivingDirections(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  labels?: { origin?: string; destination?: string },
): Promise<DirectionsResult | null> {
  const token = getMapboxAccessToken();
  if (!token) return null;
  if (!Number.isFinite(from.lat) || !Number.isFinite(from.lng)) return null;
  if (!Number.isFinite(to.lat) || !Number.isFinite(to.lng)) return null;

  const path = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const url = new URL(`https://api.mapbox.com/directions/v5/mapbox/driving/${path}`);
  url.searchParams.set('access_token', token);
  url.searchParams.set('geometries', 'geojson');
  url.searchParams.set('overview', 'full');

  const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    routes?: Array<{
      geometry?: RouteLineString;
      distance?: number;
      duration?: number;
    }>;
  };

  const route = data.routes?.[0];
  if (!route?.geometry) return null;

  return {
    geometry: route.geometry,
    distanceMeters: route.distance ?? 0,
    durationSeconds: route.duration ?? 0,
    origin: { ...from, label: labels?.origin },
    destination: { ...to, label: labels?.destination },
  };
}

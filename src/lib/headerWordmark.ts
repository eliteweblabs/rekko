import { BRANDING_LOGO_PATH } from './companyLogo';

/** Which admin wordmark slot renders in the site header — full logo vs text-only. */

export const HEADER_WORDMARK_IDS = ['logo', 'logoText'] as const;
export type HeaderWordmarkId = (typeof HEADER_WORDMARK_IDS)[number];

export const DEFAULT_HEADER_WORDMARK: HeaderWordmarkId = 'logo';

/** Stored logo / logo-text bytes used to decide whether a header slot can be chosen. */
export type HeaderWordmarkAssets = {
  logoSvg?: string | null;
  logoData?: string | null;
  logoMediaType?: string | null;
  /** Empty string hides the logo. A branding API path without bytes is not an asset. */
  logoPath?: string | null;
  logoTextSvg?: string | null;
  logoTextData?: string | null;
  logoTextMediaType?: string | null;
};

export function normalizeHeaderWordmark(raw: string | null | undefined): HeaderWordmarkId {
  const id = String(raw || '')
    .trim()
    .toLowerCase();
  if (id === 'logotext' || id === 'logo_text' || id === 'logo-text' || id === 'text') return 'logoText';
  return DEFAULT_HEADER_WORDMARK;
}

export function hasStoredLogoAsset(assets: HeaderWordmarkAssets | null | undefined): boolean {
  if (!assets || assets.logoPath === '') return false;
  if (assets.logoData && assets.logoMediaType) return true;
  if (String(assets.logoSvg || '').trim()) return true;
  const path = String(assets.logoPath || '').trim();
  if (!path || path === BRANDING_LOGO_PATH || path.startsWith('/api/branding/')) return false;
  return true;
}

export function hasStoredLogoTextAsset(assets: HeaderWordmarkAssets | null | undefined): boolean {
  if (!assets) return false;
  if (assets.logoTextData && assets.logoTextMediaType) return true;
  return Boolean(String(assets.logoTextSvg || '').trim());
}

/**
 * One header slot at a time, and only when that wordmark exists.
 * A request for a missing logo falls through to the other slot, then the default.
 */
export function coerceHeaderWordmark(
  raw: string | null | undefined,
  assets: HeaderWordmarkAssets | null | undefined,
): HeaderWordmarkId {
  const logoReady = hasStoredLogoAsset(assets);
  const textReady = hasStoredLogoTextAsset(assets);
  const requested = normalizeHeaderWordmark(raw);
  if (requested === 'logoText' && textReady) return 'logoText';
  if (requested === 'logo' && logoReady) return 'logo';
  if (logoReady) return 'logo';
  if (textReady) return 'logoText';
  return DEFAULT_HEADER_WORDMARK;
}

export function isHeaderWordmarkId(raw: string | null | undefined): boolean {
  const id = String(raw || '')
    .trim()
    .toLowerCase();
  if (!id) return false;
  return id === 'logo' || id === 'logotext' || id === 'logo_text' || id === 'logo-text' || id === 'text';
}

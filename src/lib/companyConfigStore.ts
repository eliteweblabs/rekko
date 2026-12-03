/**
 * Persist organization branding (company name, domain, logo, etc.).
 * Postgres (DATABASE_URL) when set, otherwise JSON under src/knowledge/.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import pg from 'pg';
import { databaseUrl, getPgPool } from './pgPool';
import { serverEnv } from './serverEnv';
import { parseHiddenSocialPlatforms } from './social/platforms.ts';
import { parseStoredBusinessHours, type BusinessHours } from './businessHours';
import { parseSearchKeywordLines } from './searchKeywords';
import { projectRoot } from './projectRoot';
import { clearBrandingPngCache } from './brandingPngCache';
import { coerceHeaderWordmark } from './headerWordmark';

export type StoredCompanyLogo = {
  dataBase64: string;
  mediaType: string;
  width?: number;
  height?: number;
};

export type StoredCompanyGeo = {
  lat: number;
  lng: number;
  placeId?: string | null;
  geocodedAt?: string | null;
};

export type StoredCompanyConfig = {
  name?: string | null;
  legalName?: string | null;
  description?: string | null;
  domain?: string | null;
  supportEmail?: string | null;
  supportPhone?: string | null;
  /** When false, /card hides Text for the company support number. */
  supportPhoneMobile?: boolean | null;
  fromEmail?: string | null;
  /** Office / business street address (admin Company panel + map). */
  address?: string | null;
  geo?: StoredCompanyGeo | null;
  /** Legacy external/path override; empty string = hide default logo. */
  logoPath?: string | null;
  logoData?: string | null;
  logoMediaType?: string | null;
  /** Legacy external/path override for square brand icon. */
  iconPath?: string | null;
  iconData?: string | null;
  iconMediaType?: string | null;
  /** Owner-pasted inline SVG for header wordmark. */
  logoSvg?: string | null;
  /** Raster or SVG for text-only header wordmark (no icon mark). */
  logoTextData?: string | null;
  logoTextMediaType?: string | null;
  /** Owner-pasted inline SVG for text-only header wordmark. */
  logoTextSvg?: string | null;
  /** Owner-pasted inline SVG for homepage hero icon. */
  iconSvg?: string | null;
  /** Which wordmark slot renders in the header: logo | logoText. */
  headerWordmark?: string | null;
  /** Admin-uploaded default social-share (OG) image. */
  ogData?: string | null;
  ogMediaType?: string | null;
  ogWidth?: number | null;
  ogHeight?: number | null;
  vapiAssistantId?: string | null;
  vapiFirstMessage?: string | null;
  vapiSystemPrompt?: string | null;
  /** Public-site text chat. Null until an admin sets the toggle. */
  vapiWebChat?: boolean | null;
  /** Email web-chat transcripts. Null means on. */
  vapiChatSendTranscript?: boolean | null;
  /** Client portal auto-open outreach sheet; empty string = disabled. */
  portalOutreachNotice?: string | null;
  socialTwitter?: string | null;
  socialInstagram?: string | null;
  socialLinkedin?: string | null;
  socialFacebook?: string | null;
  socialYoutube?: string | null;
  socialTiktok?: string | null;
  socialBluesky?: string | null;
  socialThreads?: string | null;
  socialPinterest?: string | null;
  socialSnapchat?: string | null;
  socialDiscord?: string | null;
  socialReddit?: string | null;
  socialGithub?: string | null;
  socialTwitch?: string | null;
  socialTelegram?: string | null;
  socialWhatsapp?: string | null;
  socialSubstack?: string | null;
  socialYelp?: string | null;
  socialGoogleBusiness?: string | null;
  socialHiddenPlatforms?: string[] | null;
  /** Admin-selected primary (headline) font id — see brandFonts.ts */
  fontPrimary?: string | null;
  /** Admin-selected secondary (labels/UI) font id */
  fontSecondary?: string | null;
  /** Admin-selected content (body) font id */
  fontContent?: string | null;
  /** Admin-selected email-safe font id for outbound HTML templates. */
  emailFont?: string | null;
  /** Google Fonts `family=` specs for google:* font ids (survives restarts). */
  fontGoogleSpecs?: Record<string, string> | null;
  /** Admin-selected primary brand color (hex). */
  brandPrimary?: string | null;
  /** Admin-selected secondary brand color (hex). */
  brandSecondary?: string | null;
  /** Admin-selected Home Screen / favicon tile background (hex). */
  iconBackground?: string | null;
  /** Structured weekly hours for listings / scheduling (Google day index 0 = Sunday). */
  businessHours?: BusinessHours | null;
  /** When true, saving hours also updates Cal.com Working Hours / Availability. */
  syncHoursToCalcom?: boolean | null;
  /** When true, saving hours also updates Google Business Profile regularHours. */
  syncHoursToGbp?: boolean | null;
  /** Header wordmark size preset: xsmall | small | medium | large | xlarge */
  headerLogoSize?: string | null;
  /** Alternate search spellings / service terms (prepended to per-page keyword lists). */
  searchKeywords?: string[] | null;
  pageSeoOverrides?: Record<string, unknown> | null;
  updatedAt?: string | null;
};

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS company_config (
  id              INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name            TEXT,
  legal_name      TEXT,
  description     TEXT,
  domain          TEXT,
  support_email   TEXT,
  support_phone   TEXT,
  from_email      TEXT,
  logo_path       TEXT,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO company_config (id) VALUES (1)
  ON CONFLICT (id) DO NOTHING;
`;

const SCHEMA_MIGRATE_SQL = `
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS logo_data TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS logo_media_type TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS icon_path TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS icon_data TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS icon_media_type TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS logo_svg TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS icon_svg TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS support_phone TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS vapi_assistant_id TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS vapi_first_message TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS vapi_system_prompt TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS vapi_web_chat BOOLEAN;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS vapi_chat_send_transcript BOOLEAN;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_twitter TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_instagram TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_linkedin TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_facebook TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_youtube TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_tiktok TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_bluesky TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_threads TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_pinterest TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_snapchat TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_discord TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_reddit TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_github TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_twitch TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_telegram TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_whatsapp TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_substack TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_yelp TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_google_business TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS social_hidden_platforms TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS geo_lat DOUBLE PRECISION;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS geo_lng DOUBLE PRECISION;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS geo_place_id TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS geo_geocoded_at TIMESTAMPTZ;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS font_display TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS font_body TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS font_primary TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS font_secondary TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS font_content TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS font_google_specs TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS brand_primary TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS brand_secondary TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS icon_background TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS portal_outreach_notice TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS og_data TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS og_media_type TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS email_font TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS business_hours TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS sync_hours_to_calcom BOOLEAN;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS sync_hours_to_gbp BOOLEAN;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS support_phone_mobile BOOLEAN;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS header_logo_size TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS search_keywords JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS page_seo_overrides JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS og_width INT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS og_height INT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS logo_text_data TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS logo_text_media_type TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS logo_text_svg TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS header_wordmark TEXT;
`;

let _schemaReady: Promise<void> | null = null;
let _cached: StoredCompanyConfig | null | undefined = undefined;

async function ensureSchema(): Promise<pg.Pool | null> {
  const pool = getPgPool();
  if (!pool) return null;
  if (!_schemaReady) {
    _schemaReady = pool
      .query(SCHEMA_SQL)
      .then(() => pool.query(SCHEMA_MIGRATE_SQL))
      .then(() => undefined)
      .catch((e) => {
        _schemaReady = null;
        throw e;
      });
  }
  await _schemaReady;
  return pool;
}

function configFilePath(): string {
  const override = serverEnv('COMPANY_CONFIG_FILE')?.trim();
  if (override) return override;
  return join(projectRoot(), 'src', 'knowledge', 'company-config.json');
}

function parseStoredBusinessHoursJson(raw: string | null | undefined): BusinessHours | null {
  if (!raw?.trim()) return null;
  try {
    return parseStoredBusinessHours(JSON.parse(raw));
  } catch {
    return null;
  }
}

function parseFontGoogleSpecs(raw: unknown): Record<string, string> | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return parseFontGoogleSpecs(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  if (typeof raw !== 'object') return null;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value.trim()) out[key] = value.trim();
  }
  return Object.keys(out).length ? out : null;
}

function parseStoredGeo(raw: unknown): StoredCompanyGeo | null {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number((raw as { lat?: unknown }).lat);
  const lng = Number((raw as { lng?: unknown }).lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const placeId =
    typeof (raw as { placeId?: unknown }).placeId === 'string'
      ? (raw as { placeId: string }).placeId.trim()
      : '';
  const geocodedAt =
    typeof (raw as { geocodedAt?: unknown }).geocodedAt === 'string'
      ? (raw as { geocodedAt: string }).geocodedAt.trim()
      : '';
  return {
    lat,
    lng,
    placeId: placeId || null,
    geocodedAt: geocodedAt || null,
  };
}

function normalizeStored(raw: unknown): StoredCompanyConfig {
  if (!raw || typeof raw !== 'object') return {};
  const o = raw as Record<string, unknown>;
  const str = (k: string) => {
    const v = o[k];
    return typeof v === 'string' ? v.trim() : '';
  };
  const geo =
    parseStoredGeo(o.geo) ||
    parseStoredGeo({
      lat: o.geoLat ?? o.geo_lat,
      lng: o.geoLng ?? o.geo_lng,
      placeId: o.geoPlaceId ?? o.geo_place_id,
      geocodedAt: o.geoGeocodedAt ?? o.geo_geocoded_at,
    });
  return {
    name: str('name') || null,
    legalName: str('legalName') || null,
    description: str('description') || null,
    domain: str('domain') || null,
    supportEmail: str('supportEmail') || null,
    supportPhone: str('supportPhone') || null,
    supportPhoneMobile:
      o.supportPhoneMobile === true ||
      o.supportPhoneMobile === 'true' ||
      o.support_phone_mobile === true ||
      o.support_phone_mobile === 'true'
        ? true
        : o.supportPhoneMobile === false ||
            o.supportPhoneMobile === 'false' ||
            o.support_phone_mobile === false ||
            o.support_phone_mobile === 'false'
          ? false
          : null,
    fromEmail: str('fromEmail') || null,
    address: str('address') || null,
    geo,
    logoPath: typeof o.logoPath === 'string' ? o.logoPath.trim() : null,
    logoData: typeof o.logoData === 'string' && o.logoData ? o.logoData : null,
    logoMediaType: typeof o.logoMediaType === 'string' && o.logoMediaType ? o.logoMediaType.trim() : null,
    iconPath: typeof o.iconPath === 'string' ? o.iconPath.trim() : null,
    iconData: typeof o.iconData === 'string' && o.iconData ? o.iconData : null,
    iconMediaType: typeof o.iconMediaType === 'string' && o.iconMediaType ? o.iconMediaType.trim() : null,
    logoSvg: typeof o.logoSvg === 'string' && o.logoSvg.trim() ? o.logoSvg : null,
    logoTextData: typeof o.logoTextData === 'string' && o.logoTextData ? o.logoTextData : null,
    logoTextMediaType:
      typeof o.logoTextMediaType === 'string' && o.logoTextMediaType ? o.logoTextMediaType.trim() : null,
    logoTextSvg: typeof o.logoTextSvg === 'string' && o.logoTextSvg.trim() ? o.logoTextSvg : null,
    iconSvg: typeof o.iconSvg === 'string' && o.iconSvg.trim() ? o.iconSvg : null,
    headerWordmark: str('headerWordmark') || str('header_wordmark') || null,
    ogData: typeof o.ogData === 'string' && o.ogData ? o.ogData : null,
    ogMediaType: typeof o.ogMediaType === 'string' && o.ogMediaType ? o.ogMediaType.trim() : null,
    ogWidth:
      typeof o.ogWidth === 'number' && o.ogWidth > 0
        ? Math.round(o.ogWidth)
        : typeof o.og_width === 'number' && o.og_width > 0
          ? Math.round(o.og_width)
          : null,
    ogHeight:
      typeof o.ogHeight === 'number' && o.ogHeight > 0
        ? Math.round(o.ogHeight)
        : typeof o.og_height === 'number' && o.og_height > 0
          ? Math.round(o.og_height)
          : null,
    vapiAssistantId: str('vapiAssistantId') || null,
    vapiFirstMessage: typeof o.vapiFirstMessage === 'string' ? o.vapiFirstMessage : null,
    vapiSystemPrompt: typeof o.vapiSystemPrompt === 'string' ? o.vapiSystemPrompt : null,
    vapiWebChat:
      o.vapiWebChat === true ||
      o.vapiWebChat === 'true' ||
      o.vapiWebChat === '1' ||
      o.vapi_web_chat === true
        ? true
        : o.vapiWebChat === false ||
            o.vapiWebChat === 'false' ||
            o.vapiWebChat === '0' ||
            o.vapi_web_chat === false
          ? false
          : null,
    vapiChatSendTranscript:
      o.vapiChatSendTranscript === true ||
      o.vapiChatSendTranscript === 'true' ||
      o.vapiChatSendTranscript === '1' ||
      o.vapi_chat_send_transcript === true
        ? true
        : o.vapiChatSendTranscript === false ||
            o.vapiChatSendTranscript === 'false' ||
            o.vapiChatSendTranscript === '0' ||
            o.vapi_chat_send_transcript === false
          ? false
          : null,
    portalOutreachNotice: typeof o.portalOutreachNotice === 'string' ? o.portalOutreachNotice : null,
    socialTwitter: str('socialTwitter') || null,
    socialInstagram: str('socialInstagram') || null,
    socialLinkedin: str('socialLinkedin') || null,
    socialFacebook: str('socialFacebook') || null,
    socialYoutube: str('socialYoutube') || null,
    socialTiktok: str('socialTiktok') || null,
    socialBluesky: str('socialBluesky') || null,
    socialThreads: str('socialThreads') || null,
    socialPinterest: str('socialPinterest') || null,
    socialSnapchat: str('socialSnapchat') || null,
    socialDiscord: str('socialDiscord') || null,
    socialReddit: str('socialReddit') || null,
    socialGithub: str('socialGithub') || null,
    socialTwitch: str('socialTwitch') || null,
    socialTelegram: str('socialTelegram') || null,
    socialWhatsapp: str('socialWhatsapp') || null,
    socialSubstack: str('socialSubstack') || null,
    socialYelp: str('socialYelp') || null,
    socialGoogleBusiness: str('socialGoogleBusiness') || null,
    socialHiddenPlatforms: parseHiddenSocialPlatforms(o.socialHiddenPlatforms),
    fontPrimary: str('fontPrimary') || str('fontDisplay') || null,
    fontSecondary: str('fontSecondary') || null,
    fontContent: str('fontContent') || str('fontBody') || null,
    fontGoogleSpecs: parseFontGoogleSpecs(o.fontGoogleSpecs ?? o.font_google_specs),
    emailFont: str('emailFont') || str('email_font') || null,
    brandPrimary: str('brandPrimary') || str('brand_primary') || null,
    brandSecondary: str('brandSecondary') || str('brand_secondary') || null,
    iconBackground: str('iconBackground') || str('icon_background') || null,
    businessHours: parseStoredBusinessHours(o.businessHours),
    syncHoursToCalcom:
      o.syncHoursToCalcom === true ||
      o.syncHoursToCalcom === 'true' ||
      o.sync_hours_to_calcom === true ||
      o.sync_hours_to_calcom === 'true'
        ? true
        : o.syncHoursToCalcom === false ||
            o.syncHoursToCalcom === 'false' ||
            o.sync_hours_to_calcom === false ||
            o.sync_hours_to_calcom === 'false'
          ? false
          : null,
    syncHoursToGbp:
      o.syncHoursToGbp === true ||
      o.syncHoursToGbp === 'true' ||
      o.sync_hours_to_gbp === true ||
      o.sync_hours_to_gbp === 'true'
        ? true
        : o.syncHoursToGbp === false ||
            o.syncHoursToGbp === 'false' ||
            o.sync_hours_to_gbp === false ||
            o.sync_hours_to_gbp === 'false'
          ? false
          : null,
    headerLogoSize: str('headerLogoSize') || str('header_logo_size') || null,
    searchKeywords: parseSearchKeywordLines(o.searchKeywords ?? o.search_keywords),
    pageSeoOverrides:
      o.pageSeoOverrides && typeof o.pageSeoOverrides === 'object' && !Array.isArray(o.pageSeoOverrides)
        ? (o.pageSeoOverrides as Record<string, unknown>)
        : o.page_seo_overrides && typeof o.page_seo_overrides === 'object' && !Array.isArray(o.page_seo_overrides)
          ? (o.page_seo_overrides as Record<string, unknown>)
          : null,
    updatedAt: typeof o.updatedAt === 'string' && o.updatedAt ? o.updatedAt : null,
  };
}

function readFileConfig(): StoredCompanyConfig | null {
  try {
    const path = configFilePath();
    if (!existsSync(path)) return null;
    return normalizeStored(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return null;
  }
}

function writeFileConfig(config: StoredCompanyConfig): boolean {
  try {
    const path = configFilePath();
    mkdirSync(dirname(path), { recursive: true });
    const payload = { ...config, updatedAt: new Date().toISOString() };
    writeFileSync(path, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    return true;
  } catch (e) {
    console.error('[company-config] file write failed', e);
    return false;
  }
}

async function readPgConfig(): Promise<StoredCompanyConfig | null> {
  const pool = await ensureSchema();
  if (!pool) return null;
  const res = await pool.query<{
    name: string | null;
    legal_name: string | null;
    description: string | null;
    domain: string | null;
    support_email: string | null;
    support_phone: string | null;
    from_email: string | null;
    logo_path: string | null;
    logo_data: string | null;
    logo_media_type: string | null;
    icon_path: string | null;
    icon_data: string | null;
    icon_media_type: string | null;
    logo_svg: string | null;
    icon_svg: string | null;
    vapi_assistant_id: string | null;
    vapi_first_message: string | null;
    vapi_system_prompt: string | null;
    vapi_web_chat: boolean | null;
    vapi_chat_send_transcript: boolean | null;
    social_twitter: string | null;
    social_instagram: string | null;
    social_linkedin: string | null;
    social_facebook: string | null;
    social_youtube: string | null;
    social_tiktok: string | null;
    social_bluesky: string | null;
    social_threads: string | null;
    social_pinterest: string | null;
    social_snapchat: string | null;
    social_discord: string | null;
    social_reddit: string | null;
    social_github: string | null;
    social_twitch: string | null;
    social_telegram: string | null;
    social_whatsapp: string | null;
    social_substack: string | null;
    social_yelp: string | null;
    social_google_business: string | null;
    social_hidden_platforms: string | null;
    address: string | null;
    geo_lat: number | null;
    geo_lng: number | null;
    geo_place_id: string | null;
    geo_geocoded_at: Date | string | null;
    font_display: string | null;
    font_body: string | null;
    font_primary: string | null;
    font_secondary: string | null;
    font_content: string | null;
    font_google_specs: string | null;
    brand_primary: string | null;
    brand_secondary: string | null;
    icon_background: string | null;
    portal_outreach_notice: string | null;
    og_data: string | null;
    og_media_type: string | null;
    og_width: number | null;
    og_height: number | null;
    email_font: string | null;
    business_hours: string | null;
    sync_hours_to_calcom: boolean | null;
    sync_hours_to_gbp: boolean | null;
    support_phone_mobile: boolean | null;
    header_logo_size: string | null;
    search_keywords: unknown;
    page_seo_overrides: unknown;
    updated_at: Date | string | null;
  }>(
    `SELECT name, legal_name, description, domain, support_email, support_phone, from_email,
            logo_path, logo_data, logo_media_type, logo_svg,
            logo_text_data, logo_text_media_type, logo_text_svg, header_wordmark,
            icon_path, icon_data, icon_media_type, icon_svg,
            vapi_assistant_id, vapi_first_message, vapi_system_prompt, vapi_web_chat, vapi_chat_send_transcript,
            social_twitter, social_instagram, social_linkedin, social_facebook,
            social_youtube, social_tiktok, social_bluesky, social_threads, social_pinterest,
            social_snapchat, social_discord, social_reddit, social_github, social_twitch,
            social_telegram, social_whatsapp, social_substack, social_yelp, social_google_business,
            social_hidden_platforms, address, geo_lat, geo_lng, geo_place_id, geo_geocoded_at,
            font_display, font_body, font_primary, font_secondary, font_content, font_google_specs,
            brand_primary, brand_secondary, icon_background, portal_outreach_notice,
            og_data, og_media_type, og_width, og_height, email_font, business_hours, sync_hours_to_calcom, sync_hours_to_gbp,
            support_phone_mobile, header_logo_size, search_keywords, page_seo_overrides, updated_at
     FROM company_config WHERE id = 1 LIMIT 1`,
  );
  const row = res.rows[0];
  if (!row) return null;
  return normalizeStored({
    name: row.name,
    legalName: row.legal_name,
    description: row.description,
    domain: row.domain,
    supportEmail: row.support_email,
    supportPhone: row.support_phone,
    fromEmail: row.from_email,
    logoPath: row.logo_path,
    logoData: row.logo_data,
    logoMediaType: row.logo_media_type,
    iconPath: row.icon_path,
    iconData: row.icon_data,
    iconMediaType: row.icon_media_type,
    logoSvg: row.logo_svg,
    logoTextData: row.logo_text_data,
    logoTextMediaType: row.logo_text_media_type,
    logoTextSvg: row.logo_text_svg,
    headerWordmark: row.header_wordmark,
    iconSvg: row.icon_svg,
    vapiAssistantId: row.vapi_assistant_id,
    vapiFirstMessage: row.vapi_first_message,
    vapiSystemPrompt: row.vapi_system_prompt,
    vapiWebChat: row.vapi_web_chat,
    vapiChatSendTranscript: row.vapi_chat_send_transcript,
    socialTwitter: row.social_twitter,
    socialInstagram: row.social_instagram,
    socialLinkedin: row.social_linkedin,
    socialFacebook: row.social_facebook,
    socialYoutube: row.social_youtube,
    socialTiktok: row.social_tiktok,
    socialBluesky: row.social_bluesky,
    socialThreads: row.social_threads,
    socialPinterest: row.social_pinterest,
    socialSnapchat: row.social_snapchat,
    socialDiscord: row.social_discord,
    socialReddit: row.social_reddit,
    socialGithub: row.social_github,
    socialTwitch: row.social_twitch,
    socialTelegram: row.social_telegram,
    socialWhatsapp: row.social_whatsapp,
    socialSubstack: row.social_substack,
    socialYelp: row.social_yelp,
    socialGoogleBusiness: row.social_google_business,
    socialHiddenPlatforms: parseHiddenSocialPlatforms(row.social_hidden_platforms),
    address: row.address,
    geo:
      row.geo_lat != null && row.geo_lng != null
        ? {
            lat: row.geo_lat,
            lng: row.geo_lng,
            placeId: row.geo_place_id,
            geocodedAt: row.geo_geocoded_at ? String(row.geo_geocoded_at) : null,
          }
        : null,
    fontPrimary: row.font_primary ?? row.font_display,
    fontSecondary: row.font_secondary ?? row.font_primary ?? row.font_display,
    fontContent: row.font_content ?? row.font_body,
    fontGoogleSpecs: parseFontGoogleSpecs(row.font_google_specs),
    brandPrimary: row.brand_primary,
    brandSecondary: row.brand_secondary,
    iconBackground: row.icon_background,
    portalOutreachNotice: row.portal_outreach_notice,
    ogData: row.og_data,
    ogMediaType: row.og_media_type,
    ogWidth: row.og_width != null && row.og_width > 0 ? row.og_width : null,
    ogHeight: row.og_height != null && row.og_height > 0 ? row.og_height : null,
    emailFont: row.email_font,
    businessHours: parseStoredBusinessHoursJson(row.business_hours),
    syncHoursToCalcom: row.sync_hours_to_calcom,
    syncHoursToGbp: row.sync_hours_to_gbp,
    supportPhoneMobile: row.support_phone_mobile,
    headerLogoSize: row.header_logo_size,
    searchKeywords: parseSearchKeywordLines(row.search_keywords),
    pageSeoOverrides:
      row.page_seo_overrides && typeof row.page_seo_overrides === 'object' && !Array.isArray(row.page_seo_overrides)
        ? (row.page_seo_overrides as Record<string, unknown>)
        : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  });
}

async function writePgConfig(config: StoredCompanyConfig, retried = false): Promise<boolean> {
  const pool = await ensureSchema();
  if (!pool) return false;
  const result = await pool.query(
    `UPDATE company_config SET
       name = $1,
       legal_name = $2,
       description = $3,
       domain = $4,
       support_email = $5,
       support_phone = $6,
       from_email = $7,
       logo_path = $8,
       logo_data = $9,
       logo_media_type = $10,
       icon_path = $11,
       icon_data = $12,
       icon_media_type = $13,
       logo_svg = $14,
       logo_text_data = $15,
       logo_text_media_type = $16,
       logo_text_svg = $17,
       header_wordmark = $18,
       icon_svg = $19,
       vapi_assistant_id = $20,
       vapi_first_message = $21,
       vapi_system_prompt = $22,
       vapi_web_chat = $70,
       vapi_chat_send_transcript = $71,
       social_twitter = $23,
       social_instagram = $24,
       social_linkedin = $25,
       social_facebook = $26,
       social_youtube = $27,
       social_tiktok = $28,
       social_bluesky = $29,
       social_threads = $30,
       social_pinterest = $31,
       social_snapchat = $32,
       social_discord = $33,
       social_reddit = $34,
       social_github = $35,
       social_twitch = $36,
       social_telegram = $37,
       social_whatsapp = $38,
       social_substack = $39,
       social_yelp = $40,
       social_google_business = $41,
       social_hidden_platforms = $42,
       address = $43,
       geo_lat = $44,
       geo_lng = $45,
       geo_place_id = $46,
       geo_geocoded_at = $47,
       font_display = $48,
       font_body = $49,
       font_primary = $50,
       font_secondary = $51,
       font_content = $52,
       font_google_specs = $53,
       brand_primary = $54,
       brand_secondary = $55,
       icon_background = $56,
       portal_outreach_notice = $57,
       og_data = $58,
       og_media_type = $59,
       og_width = $60,
       og_height = $61,
       email_font = $62,
       business_hours = $63,
       sync_hours_to_calcom = $64,
       sync_hours_to_gbp = $65,
       support_phone_mobile = $66,
       header_logo_size = $67,
       search_keywords = $68::jsonb,
       page_seo_overrides = $69::jsonb,
       updated_at = now()
     WHERE id = 1`,
    [
      config.name ?? null,
      config.legalName ?? null,
      config.description ?? null,
      config.domain ?? null,
      config.supportEmail ?? null,
      config.supportPhone ?? null,
      config.fromEmail ?? null,
      config.logoPath ?? null,
      config.logoData ?? null,
      config.logoMediaType ?? null,
      config.iconPath ?? null,
      config.iconData ?? null,
      config.iconMediaType ?? null,
      config.logoSvg ?? null,
      config.logoTextData ?? null,
      config.logoTextMediaType ?? null,
      config.logoTextSvg ?? null,
      config.headerWordmark ?? null,
      config.iconSvg ?? null,
      config.vapiAssistantId ?? null,
      config.vapiFirstMessage ?? null,
      config.vapiSystemPrompt ?? null,
      config.socialTwitter ?? null,
      config.socialInstagram ?? null,
      config.socialLinkedin ?? null,
      config.socialFacebook ?? null,
      config.socialYoutube ?? null,
      config.socialTiktok ?? null,
      config.socialBluesky ?? null,
      config.socialThreads ?? null,
      config.socialPinterest ?? null,
      config.socialSnapchat ?? null,
      config.socialDiscord ?? null,
      config.socialReddit ?? null,
      config.socialGithub ?? null,
      config.socialTwitch ?? null,
      config.socialTelegram ?? null,
      config.socialWhatsapp ?? null,
      config.socialSubstack ?? null,
      config.socialYelp ?? null,
      config.socialGoogleBusiness ?? null,
      config.socialHiddenPlatforms?.length
        ? JSON.stringify(config.socialHiddenPlatforms)
        : null,
      config.address ?? null,
      config.geo?.lat ?? null,
      config.geo?.lng ?? null,
      config.geo?.placeId ?? null,
      config.geo?.geocodedAt ? new Date(config.geo.geocodedAt) : null,
      config.fontPrimary ?? null,
      config.fontContent ?? null,
      config.fontPrimary ?? null,
      config.fontSecondary ?? null,
      config.fontContent ?? null,
      config.fontGoogleSpecs ? JSON.stringify(config.fontGoogleSpecs) : null,
      config.brandPrimary ?? null,
      config.brandSecondary ?? null,
      config.iconBackground ?? null,
      config.portalOutreachNotice ?? null,
      config.ogData ?? null,
      config.ogMediaType ?? null,
      config.ogWidth ?? null,
      config.ogHeight ?? null,
      config.emailFont ?? null,
      config.businessHours ? JSON.stringify(config.businessHours) : null,
      config.syncHoursToCalcom === true,
      config.syncHoursToGbp === true,
      config.supportPhoneMobile === false ? false : config.supportPhoneMobile === true ? true : null,
      config.headerLogoSize ?? null,
      JSON.stringify(parseSearchKeywordLines(config.searchKeywords)),
      JSON.stringify(config.pageSeoOverrides && typeof config.pageSeoOverrides === 'object' ? config.pageSeoOverrides : {}),
      config.vapiWebChat === true,
      config.vapiChatSendTranscript === false ? false : true,
    ],
  );
  if ((result.rowCount ?? 0) > 0) return true;
  if (retried) return false;
  await pool.query(`INSERT INTO company_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
  return writePgConfig(config, true);
}

function mergeStored(existing: StoredCompanyConfig | null, patch: StoredCompanyConfig): StoredCompanyConfig {
  return { ...(existing ?? {}), ...patch };
}

export function companyConfigStorageBackend(): 'postgres' | 'files' {
  return databaseUrl() ? 'postgres' : 'files';
}

export async function getStoredCompanyConfig(): Promise<StoredCompanyConfig | null> {
  if (_cached !== undefined) return _cached;
  try {
    if (companyConfigStorageBackend() === 'postgres') {
      _cached = await readPgConfig();
    } else {
      _cached = readFileConfig();
    }
  } catch (e) {
    console.error('[company-config] read failed', e);
    _cached = null;
  }
  // Allow Railway env vars to override DB values so installs with seeded
  // placeholder data pick up the real contact info without a reseed.
  if (_cached) {
    const envPhone = serverEnv('COMPANY_PHONE');
    const envEmail = serverEnv('COMPANY_EMAIL');
    if (envPhone) _cached = { ..._cached, supportPhone: envPhone };
    if (envEmail) _cached = { ..._cached, supportEmail: envEmail };
  }
  return _cached;
}

export async function setStoredCompanyConfig(patch: StoredCompanyConfig): Promise<boolean> {
  const existing = _cached !== undefined ? _cached : await getStoredCompanyConfig();
  const merged = mergeStored(existing, patch);
  merged.headerWordmark = coerceHeaderWordmark(merged.headerWordmark, merged);
  try {
    const ok =
      companyConfigStorageBackend() === 'postgres'
        ? await writePgConfig(merged)
        : writeFileConfig(merged);
    if (ok) {
      _cached = merged;
      clearBrandingPngCache();
      const fresh = await readStoredFresh();
      if (fresh) _cached = fresh;
    }
    return ok;
  } catch (e) {
    console.error('[company-config] write failed', e);
    return false;
  }
}

async function readStoredFresh(): Promise<StoredCompanyConfig | null> {
  if (companyConfigStorageBackend() === 'postgres') {
    return readPgConfig();
  }
  return readFileConfig();
}

export async function getStoredCompanyLogo(): Promise<
  (StoredCompanyLogo & { updatedAt: string | null }) | null
> {
  const stored = await getStoredCompanyConfig();
  if (!stored?.logoData || !stored.logoMediaType) return null;
  return {
    dataBase64: stored.logoData,
    mediaType: stored.logoMediaType,
    updatedAt: stored.updatedAt ?? null,
  };
}

export async function setStoredCompanyLogo(logo: StoredCompanyLogo): Promise<boolean> {
  return setStoredCompanyConfig({
    logoData: logo.dataBase64,
    logoMediaType: logo.mediaType,
    logoPath: null,
    logoSvg: null,
  });
}

export async function clearStoredCompanyLogo(): Promise<boolean> {
  return setStoredCompanyConfig({
    logoData: null,
    logoMediaType: null,
    logoPath: null,
    logoSvg: null,
  });
}

export async function setStoredCompanyLogoText(logo: StoredCompanyLogo): Promise<boolean> {
  return setStoredCompanyConfig({
    logoTextData: logo.dataBase64,
    logoTextMediaType: logo.mediaType,
    logoTextSvg: null,
  });
}

export async function clearStoredCompanyLogoText(): Promise<boolean> {
  return setStoredCompanyConfig({
    logoTextData: null,
    logoTextMediaType: null,
    logoTextSvg: null,
  });
}

export async function getStoredCompanyIcon(): Promise<
  (StoredCompanyLogo & { updatedAt: string | null }) | null
> {
  const stored = await getStoredCompanyConfig();
  if (!stored?.iconData || !stored.iconMediaType) return null;
  return {
    dataBase64: stored.iconData,
    mediaType: stored.iconMediaType,
    updatedAt: stored.updatedAt ?? null,
  };
}

export async function setStoredCompanyIcon(icon: StoredCompanyLogo): Promise<boolean> {
  return setStoredCompanyConfig({
    iconData: icon.dataBase64,
    iconMediaType: icon.mediaType,
    iconPath: null,
    iconSvg: null,
  });
}

export async function clearStoredCompanyIcon(): Promise<boolean> {
  return setStoredCompanyConfig({
    iconData: null,
    iconMediaType: null,
    iconPath: null,
    iconSvg: null,
  });
}

export async function setStoredCompanyOg(og: StoredCompanyLogo): Promise<boolean> {
  return setStoredCompanyConfig({
    ogData: og.dataBase64,
    ogMediaType: og.mediaType,
    ogWidth: og.width != null && og.width > 0 ? Math.round(og.width) : null,
    ogHeight: og.height != null && og.height > 0 ? Math.round(og.height) : null,
  });
}

export async function clearStoredCompanyOg(): Promise<boolean> {
  return setStoredCompanyConfig({
    ogData: null,
    ogMediaType: null,
    ogWidth: null,
    ogHeight: null,
  });
}

export function clearCompanyConfigCache(): void {
  _cached = undefined;
}

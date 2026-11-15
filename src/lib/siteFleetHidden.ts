/**
 * Sites removed from the dashboard fleet grid (tiles only — discovery / uptime unchanged).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { getPgPool } from './pgPool';
import { normalizeSiteFleetIgnoreSiteId } from './siteFleetIgnore';
import type { DashboardSiteCard } from './analyticsSiteMerge';
import { hostnameFromWebsite } from './plausibleClient';
import { normalizeMonitorHost } from './publicUrl';

export type SiteFleetHiddenEntry = {
  siteId: string;
  hiddenAt: number;
};

export type SiteFleetHiddenState = {
  updatedAt: number;
  sites: Record<string, SiteFleetHiddenEntry>;
};

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS site_fleet_hidden (
  id         INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  sites      JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO site_fleet_hidden (id) VALUES (1)
  ON CONFLICT (id) DO NOTHING;
`;

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILE_PATH = join(__dirname, '..', 'knowledge', 'site-fleet-hidden.json');

let _schemaReady: Promise<void> | null = null;
let _cache: { at: number; state: SiteFleetHiddenState } | null = null;
const CACHE_MS = 5000;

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

export function normalizeSiteFleetHiddenSiteId(raw: string): string {
  return normalizeSiteFleetIgnoreSiteId(raw);
}

function normalizeEntry(raw: unknown, siteId: string): SiteFleetHiddenEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const hiddenAt =
    typeof o.hiddenAt === 'number' && Number.isFinite(o.hiddenAt) ? o.hiddenAt : Date.now();
  return { siteId, hiddenAt };
}

function normalizeState(raw: unknown): SiteFleetHiddenState {
  const sites: Record<string, SiteFleetHiddenEntry> = {};
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const sitesRaw = o.sites;
    if (sitesRaw && typeof sitesRaw === 'object' && !Array.isArray(sitesRaw)) {
      for (const [key, value] of Object.entries(sitesRaw as Record<string, unknown>)) {
        const siteId = normalizeSiteFleetHiddenSiteId(key);
        if (!siteId) continue;
        const entry = normalizeEntry(value, siteId);
        if (entry) sites[siteId] = entry;
      }
    }
  }
  const updatedAt =
    raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).updatedAt === 'number'
      ? Number((raw as Record<string, unknown>).updatedAt)
      : Date.now();
  return { updatedAt, sites };
}

function readFileState(): SiteFleetHiddenState {
  try {
    if (!existsSync(FILE_PATH)) return normalizeState(null);
    const parsed = JSON.parse(readFileSync(FILE_PATH, 'utf8')) as { sites?: unknown; updatedAt?: number };
    return normalizeState(parsed);
  } catch (e) {
    console.warn('[site-fleet-hidden] file read failed', e);
    return normalizeState(null);
  }
}

function writeFileState(state: SiteFleetHiddenState): boolean {
  try {
    mkdirSync(dirname(FILE_PATH), { recursive: true });
    writeFileSync(
      FILE_PATH,
      `${JSON.stringify({ updatedAt: state.updatedAt, sites: state.sites }, null, 2)}\n`,
      'utf8',
    );
    return true;
  } catch (e) {
    console.error('[site-fleet-hidden] file write failed', e);
    return false;
  }
}

async function readPgState(): Promise<SiteFleetHiddenState | null> {
  try {
    const pool = await ensureSchema();
    if (!pool) return null;
    const { rows } = await pool.query(`SELECT sites, updated_at FROM site_fleet_hidden WHERE id = 1`);
    const row = rows[0] as { sites?: unknown; updated_at?: Date | string } | undefined;
    if (!row) return null;
    const updatedAt = row.updated_at ? new Date(row.updated_at).getTime() : Date.now();
    return normalizeState({ sites: row.sites, updatedAt });
  } catch (e) {
    console.error('[site-fleet-hidden] pg read failed', e);
    return null;
  }
}

async function writePgState(state: SiteFleetHiddenState): Promise<boolean> {
  try {
    const pool = await ensureSchema();
    if (!pool) return false;
    await pool.query(
      `INSERT INTO site_fleet_hidden (id, sites, updated_at)
       VALUES (1, $1::jsonb, now())
       ON CONFLICT (id) DO UPDATE SET
         sites = EXCLUDED.sites,
         updated_at = now()`,
      [JSON.stringify(state.sites)],
    );
    return true;
  } catch (e) {
    console.error('[site-fleet-hidden] pg write failed', e);
    return false;
  }
}

export function invalidateSiteFleetHiddenCache(): void {
  _cache = null;
}

export async function loadSiteFleetHiddenState(): Promise<SiteFleetHiddenState> {
  const now = Date.now();
  if (_cache && now - _cache.at < CACHE_MS) return _cache.state;

  const fromPg = getPgPool() ? await readPgState() : null;
  const state = fromPg ?? readFileState();
  _cache = { at: now, state };
  return state;
}

export function isSiteFleetHidden(
  state: SiteFleetHiddenState | null | undefined,
  siteId: string,
): boolean {
  const id = normalizeSiteFleetHiddenSiteId(siteId);
  return Boolean(id && state?.sites?.[id]);
}

export function hiddenFleetSiteIdSet(
  hiddenSiteIds?: string[] | null,
  state?: SiteFleetHiddenState | null,
): Set<string> {
  const out = new Set<string>();
  if (state?.sites) {
    for (const id of Object.keys(state.sites)) {
      const norm = normalizeSiteFleetHiddenSiteId(id);
      if (norm) out.add(norm);
    }
  }
  if (Array.isArray(hiddenSiteIds)) {
    for (const raw of hiddenSiteIds) {
      const host = hostnameFromWebsite(raw) || normalizeMonitorHost(raw);
      if (host) out.add(host);
    }
  }
  return out;
}

export function filterHiddenDashboardSiteCards(
  cards: DashboardSiteCard[],
  hiddenSiteIds?: string[] | null,
): DashboardSiteCard[] {
  const hidden = hiddenFleetSiteIdSet(hiddenSiteIds);
  if (!hidden.size) return cards;
  return cards.filter((card) => !hidden.has(card.siteId));
}

export async function setSiteFleetHidden(input: {
  siteId: string;
  hidden: boolean;
}): Promise<SiteFleetHiddenState | null> {
  const siteId = normalizeSiteFleetHiddenSiteId(input.siteId);
  if (!siteId) return null;

  const cur = await loadSiteFleetHiddenState();
  const sites = { ...cur.sites };
  if (input.hidden) {
    sites[siteId] = { siteId, hiddenAt: Date.now() };
  } else {
    delete sites[siteId];
  }

  const next: SiteFleetHiddenState = { sites, updatedAt: Date.now() };
  const ok = getPgPool() ? await writePgState(next) : writeFileState(next);
  if (!ok) return null;
  invalidateSiteFleetHiddenCache();
  return next;
}
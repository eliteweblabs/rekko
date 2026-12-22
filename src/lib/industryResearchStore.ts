/**
 * Industry Trend Posts — per-client watchlists and generated draft queue.
 */
import pg from 'pg';
import { randomUUID } from 'crypto';
import { getPgPool } from './pgPool';
import { parseSearchKeywordLines } from './searchKeywords';
import { normalizeRepoSlug } from './githubClient';

export const INDUSTRY_RESEARCH_CADENCES = ['day', 'week', 'month'] as const;
export type IndustryResearchCadence = (typeof INDUSTRY_RESEARCH_CADENCES)[number];

export const INDUSTRY_RESEARCH_DELIVERIES = ['copy', 'github'] as const;
export type IndustryResearchDelivery = (typeof INDUSTRY_RESEARCH_DELIVERIES)[number];

export const INDUSTRY_RESEARCH_DRAFT_STATUSES = ['draft', 'approved', 'pushed', 'dismissed'] as const;
export type IndustryResearchDraftStatus = (typeof INDUSTRY_RESEARCH_DRAFT_STATUSES)[number];

export type IndustryResearchSource = {
  title: string;
  url: string;
  snippet: string;
};

export type IndustryResearchWatchlist = {
  id: string;
  contactUid: string | null;
  clientName: string;
  industry: string;
  keywords: string[];
  cadence: IndustryResearchCadence;
  siteUrl: string;
  websiteRepo: string;
  delivery: IndustryResearchDelivery;
  voiceNotes: string;
  enabled: boolean;
  lastRunAt: string | null;
  lastRunError: string | null;
  lastRunNote: string | null;
  createdAt: string;
  updatedAt: string;
};

export type IndustryResearchDraft = {
  id: string;
  watchlistId: string;
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  sources: IndustryResearchSource[];
  status: IndustryResearchDraftStatus;
  pushRepo: string | null;
  pushPath: string | null;
  pushCommitUrl: string | null;
  pushError: string | null;
  createdAt: string;
  updatedAt: string;
};

export type IndustryResearchWatchlistInput = {
  contactUid?: string | null;
  clientName: string;
  industry: string;
  keywords: string[] | string;
  cadence?: IndustryResearchCadence;
  siteUrl?: string;
  websiteRepo?: string;
  delivery?: IndustryResearchDelivery;
  voiceNotes?: string;
  enabled?: boolean;
};

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS industry_research_watchlists (
  id               UUID PRIMARY KEY,
  contact_uid      TEXT,
  client_name      TEXT NOT NULL,
  industry         TEXT NOT NULL DEFAULT '',
  keywords         JSONB NOT NULL DEFAULT '[]'::jsonb,
  cadence          TEXT NOT NULL DEFAULT 'week'
    CHECK (cadence IN ('day', 'week', 'month')),
  site_url         TEXT NOT NULL DEFAULT '',
  website_repo     TEXT NOT NULL DEFAULT '',
  delivery         TEXT NOT NULL DEFAULT 'copy'
    CHECK (delivery IN ('copy', 'github')),
  voice_notes      TEXT NOT NULL DEFAULT '',
  enabled          BOOLEAN NOT NULL DEFAULT true,
  last_run_at      TIMESTAMPTZ,
  last_run_error   TEXT,
  last_run_note    TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS industry_research_drafts (
  id               UUID PRIMARY KEY,
  watchlist_id     UUID NOT NULL REFERENCES industry_research_watchlists(id) ON DELETE CASCADE,
  title            TEXT NOT NULL,
  slug             TEXT NOT NULL,
  excerpt          TEXT NOT NULL DEFAULT '',
  body             TEXT NOT NULL DEFAULT '',
  sources          JSONB NOT NULL DEFAULT '[]'::jsonb,
  status           TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'pushed', 'dismissed')),
  push_repo        TEXT,
  push_path        TEXT,
  push_commit_url  TEXT,
  push_error       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_industry_research_drafts_status
  ON industry_research_drafts (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_industry_research_drafts_watchlist
  ON industry_research_drafts (watchlist_id, created_at DESC);
`;

let _schemaReady: Promise<void> | null = null;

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

export function parseIndustryResearchCadence(raw: unknown): IndustryResearchCadence {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'day' || v === 'daily') return 'day';
  if (v === 'month' || v === 'monthly') return 'month';
  return 'week';
}

export function parseIndustryResearchDelivery(raw: unknown): IndustryResearchDelivery {
  return String(raw ?? '').trim().toLowerCase() === 'github' ? 'github' : 'copy';
}

export function parseIndustryResearchStatus(raw: unknown): IndustryResearchDraftStatus | null {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'draft' || v === 'approved' || v === 'pushed' || v === 'dismissed') return v;
  return null;
}

export function parseIndustryResearchKeywords(raw: unknown): string[] {
  return parseSearchKeywordLines(raw);
}

export function slugifyIndustryResearchTitle(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'trend-post';
}

function parseSources(raw: unknown): IndustryResearchSource[] {
  if (!Array.isArray(raw)) return [];
  const out: IndustryResearchSource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as { title?: unknown; url?: unknown; snippet?: unknown };
    const url = String(row.url ?? '').trim();
    const title = String(row.title ?? '').trim();
    if (!url && !title) continue;
    out.push({
      title: title || url,
      url,
      snippet: String(row.snippet ?? '').trim(),
    });
  }
  return out;
}

function rowToWatchlist(row: pg.QueryResultRow): IndustryResearchWatchlist {
  return {
    id: String(row.id),
    contactUid: row.contact_uid ? String(row.contact_uid) : null,
    clientName: String(row.client_name ?? '').trim() || 'Client',
    industry: String(row.industry ?? '').trim(),
    keywords: parseIndustryResearchKeywords(row.keywords),
    cadence: parseIndustryResearchCadence(row.cadence),
    siteUrl: String(row.site_url ?? '').trim(),
    websiteRepo: String(row.website_repo ?? '').trim(),
    delivery: parseIndustryResearchDelivery(row.delivery),
    voiceNotes: String(row.voice_notes ?? ''),
    enabled: row.enabled !== false,
    lastRunAt: row.last_run_at ? new Date(row.last_run_at).toISOString() : null,
    lastRunError: row.last_run_error ?? null,
    lastRunNote: row.last_run_note ?? null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function rowToDraft(row: pg.QueryResultRow): IndustryResearchDraft {
  return {
    id: String(row.id),
    watchlistId: String(row.watchlist_id),
    title: String(row.title ?? '').trim() || 'Untitled',
    slug: String(row.slug ?? '').trim() || 'trend-post',
    excerpt: String(row.excerpt ?? ''),
    body: String(row.body ?? ''),
    sources: parseSources(row.sources),
    status: parseIndustryResearchStatus(row.status) ?? 'draft',
    pushRepo: row.push_repo ? String(row.push_repo) : null,
    pushPath: row.push_path ? String(row.push_path) : null,
    pushCommitUrl: row.push_commit_url ? String(row.push_commit_url) : null,
    pushError: row.push_error ? String(row.push_error) : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function normalizeWatchlistInput(
  input: IndustryResearchWatchlistInput,
  current?: IndustryResearchWatchlist,
): Omit<IndustryResearchWatchlist, 'id' | 'lastRunAt' | 'lastRunError' | 'lastRunNote' | 'createdAt' | 'updatedAt'> {
  const clientName = String(input.clientName ?? current?.clientName ?? '').trim();
  if (!clientName) throw new Error('Client name is required');
  const websiteRepoRaw = String(input.websiteRepo ?? current?.websiteRepo ?? '').trim();
  const websiteRepo = websiteRepoRaw ? normalizeRepoSlug(websiteRepoRaw) ?? '' : '';
  if (websiteRepoRaw && !websiteRepo) throw new Error('Website repo must be owner/name');
  const delivery = parseIndustryResearchDelivery(input.delivery ?? current?.delivery);
  return {
    contactUid: input.contactUid !== undefined ? (String(input.contactUid ?? '').trim() || null) : current?.contactUid ?? null,
    clientName,
    industry: String(input.industry ?? current?.industry ?? '').trim(),
    keywords:
      input.keywords !== undefined
        ? parseIndustryResearchKeywords(input.keywords)
        : current?.keywords ?? [],
    cadence: parseIndustryResearchCadence(input.cadence ?? current?.cadence),
    siteUrl: String(input.siteUrl ?? current?.siteUrl ?? '').trim(),
    websiteRepo,
    delivery: delivery === 'github' && !websiteRepo ? 'copy' : delivery,
    voiceNotes: String(input.voiceNotes ?? current?.voiceNotes ?? ''),
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : current?.enabled ?? true,
  };
}

export async function listIndustryResearchWatchlists(): Promise<IndustryResearchWatchlist[]> {
  const pool = await ensureSchema();
  if (!pool) return [];
  const { rows } = await pool.query(
    `SELECT * FROM industry_research_watchlists ORDER BY client_name ASC, created_at ASC`,
  );
  return rows.map(rowToWatchlist);
}

export async function getIndustryResearchWatchlist(id: string): Promise<IndustryResearchWatchlist | null> {
  const pool = await ensureSchema();
  if (!pool) return null;
  const { rows } = await pool.query(`SELECT * FROM industry_research_watchlists WHERE id = $1`, [id]);
  return rows[0] ? rowToWatchlist(rows[0]) : null;
}

export async function createIndustryResearchWatchlist(
  input: IndustryResearchWatchlistInput,
): Promise<IndustryResearchWatchlist> {
  const pool = await ensureSchema();
  if (!pool) throw new Error('Database not configured');
  const row = normalizeWatchlistInput(input);
  const id = randomUUID();
  const { rows } = await pool.query(
    `INSERT INTO industry_research_watchlists (
       id, contact_uid, client_name, industry, keywords, cadence, site_url, website_repo,
       delivery, voice_notes, enabled
     ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)
     RETURNING *`,
    [
      id,
      row.contactUid,
      row.clientName,
      row.industry,
      JSON.stringify(row.keywords),
      row.cadence,
      row.siteUrl,
      row.websiteRepo,
      row.delivery,
      row.voiceNotes,
      row.enabled,
    ],
  );
  return rowToWatchlist(rows[0]);
}

export async function updateIndustryResearchWatchlist(
  id: string,
  input: Partial<IndustryResearchWatchlistInput>,
): Promise<IndustryResearchWatchlist | null> {
  const pool = await ensureSchema();
  if (!pool) throw new Error('Database not configured');
  const current = await getIndustryResearchWatchlist(id);
  if (!current) return null;
  const row = normalizeWatchlistInput(
    {
      clientName: input.clientName ?? current.clientName,
      industry: input.industry ?? current.industry,
      keywords: input.keywords ?? current.keywords,
      cadence: input.cadence ?? current.cadence,
      siteUrl: input.siteUrl ?? current.siteUrl,
      websiteRepo: input.websiteRepo ?? current.websiteRepo,
      delivery: input.delivery ?? current.delivery,
      voiceNotes: input.voiceNotes ?? current.voiceNotes,
      enabled: input.enabled ?? current.enabled,
      contactUid: input.contactUid !== undefined ? input.contactUid : current.contactUid,
    },
    current,
  );
  const { rows } = await pool.query(
    `UPDATE industry_research_watchlists SET
       contact_uid = $2,
       client_name = $3,
       industry = $4,
       keywords = $5::jsonb,
       cadence = $6,
       site_url = $7,
       website_repo = $8,
       delivery = $9,
       voice_notes = $10,
       enabled = $11,
       updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      row.contactUid,
      row.clientName,
      row.industry,
      JSON.stringify(row.keywords),
      row.cadence,
      row.siteUrl,
      row.websiteRepo,
      row.delivery,
      row.voiceNotes,
      row.enabled,
    ],
  );
  return rows[0] ? rowToWatchlist(rows[0]) : null;
}

export async function deleteIndustryResearchWatchlist(id: string): Promise<boolean> {
  const pool = await ensureSchema();
  if (!pool) throw new Error('Database not configured');
  const { rowCount } = await pool.query(`DELETE FROM industry_research_watchlists WHERE id = $1`, [id]);
  return Boolean(rowCount);
}

export async function recordIndustryResearchRun(
  id: string,
  input: { error?: string | null; note?: string | null },
): Promise<void> {
  const pool = await ensureSchema();
  if (!pool) return;
  await pool.query(
    `UPDATE industry_research_watchlists
     SET last_run_at = now(), last_run_error = $2, last_run_note = $3, updated_at = now()
     WHERE id = $1`,
    [id, input.error ?? null, input.note ?? null],
  );
}

export async function listIndustryResearchDrafts(options?: {
  status?: IndustryResearchDraftStatus | 'inbox';
  watchlistId?: string;
  limit?: number;
}): Promise<IndustryResearchDraft[]> {
  const pool = await ensureSchema();
  if (!pool) return [];
  const limit = Math.min(Math.max(Number(options?.limit) || 100, 1), 500);
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (options?.watchlistId) {
    params.push(options.watchlistId);
    clauses.push(`watchlist_id = $${params.length}`);
  }
  if (options?.status === 'inbox') {
    clauses.push(`status IN ('draft', 'approved')`);
  } else if (options?.status) {
    params.push(options.status);
    clauses.push(`status = $${params.length}`);
  }
  params.push(limit);
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const { rows } = await pool.query(
    `SELECT * FROM industry_research_drafts ${where}
     ORDER BY created_at DESC
     LIMIT $${params.length}`,
    params,
  );
  return rows.map(rowToDraft);
}

export async function getIndustryResearchDraft(id: string): Promise<IndustryResearchDraft | null> {
  const pool = await ensureSchema();
  if (!pool) return null;
  const { rows } = await pool.query(`SELECT * FROM industry_research_drafts WHERE id = $1`, [id]);
  return rows[0] ? rowToDraft(rows[0]) : null;
}

export async function createIndustryResearchDraft(input: {
  watchlistId: string;
  title: string;
  slug?: string;
  excerpt?: string;
  body: string;
  sources: IndustryResearchSource[];
}): Promise<IndustryResearchDraft> {
  const pool = await ensureSchema();
  if (!pool) throw new Error('Database not configured');
  const id = randomUUID();
  const title = input.title.trim() || 'Untitled';
  const slug = slugifyIndustryResearchTitle(input.slug || title);
  const { rows } = await pool.query(
    `INSERT INTO industry_research_drafts (
       id, watchlist_id, title, slug, excerpt, body, sources, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'draft')
     RETURNING *`,
    [id, input.watchlistId, title, slug, input.excerpt ?? '', input.body, JSON.stringify(input.sources)],
  );
  return rowToDraft(rows[0]);
}

export async function updateIndustryResearchDraft(
  id: string,
  patch: Partial<Pick<IndustryResearchDraft, 'title' | 'slug' | 'excerpt' | 'body' | 'status'>> & {
    pushRepo?: string | null;
    pushPath?: string | null;
    pushCommitUrl?: string | null;
    pushError?: string | null;
  },
): Promise<IndustryResearchDraft | null> {
  const pool = await ensureSchema();
  if (!pool) throw new Error('Database not configured');
  const current = await getIndustryResearchDraft(id);
  if (!current) return null;
  const title = patch.title !== undefined ? String(patch.title).trim() || current.title : current.title;
  const slug =
    patch.slug !== undefined
      ? slugifyIndustryResearchTitle(patch.slug)
      : patch.title !== undefined
        ? slugifyIndustryResearchTitle(title)
        : current.slug;
  const { rows } = await pool.query(
    `UPDATE industry_research_drafts SET
       title = $2,
       slug = $3,
       excerpt = $4,
       body = $5,
       status = $6,
       push_repo = $7,
       push_path = $8,
       push_commit_url = $9,
       push_error = $10,
       updated_at = now()
     WHERE id = $1
     RETURNING *`,
    [
      id,
      title,
      slug,
      patch.excerpt !== undefined ? String(patch.excerpt) : current.excerpt,
      patch.body !== undefined ? String(patch.body) : current.body,
      patch.status ?? current.status,
      patch.pushRepo !== undefined ? patch.pushRepo : current.pushRepo,
      patch.pushPath !== undefined ? patch.pushPath : current.pushPath,
      patch.pushCommitUrl !== undefined ? patch.pushCommitUrl : current.pushCommitUrl,
      patch.pushError !== undefined ? patch.pushError : current.pushError,
    ],
  );
  return rows[0] ? rowToDraft(rows[0]) : null;
}

export async function industryResearchSummary(): Promise<{
  watchlists: number;
  inbox: number;
  total: number;
}> {
  const pool = await ensureSchema();
  if (!pool) return { watchlists: 0, inbox: 0, total: 0 };
  const { rows } = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM industry_research_watchlists) AS watchlists,
       COUNT(*) FILTER (WHERE status IN ('draft', 'approved'))::int AS inbox,
       COUNT(*)::int AS total
     FROM industry_research_drafts`,
  );
  const row = rows[0];
  return {
    watchlists: Number(row?.watchlists ?? 0),
    inbox: Number(row?.inbox ?? 0),
    total: Number(row?.total ?? 0),
  };
}

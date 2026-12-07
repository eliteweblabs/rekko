/**
 * Append-only project activity (staff edits). Sends/opens come from link tracking.
 */

import { randomBytes } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import type { TrackedLinkRecord, TrackedLinkChannel } from './linkTracking';
import { getPgPool } from './pgPool';

export type ProjectActivityKind = 'updated' | 'client_viewed';

export type ProjectActivityRecord = {
  id: string;
  job_slug: string;
  kind: ProjectActivityKind;
  at: string;
};

export type ProjectActionKind =
  | 'created'
  | 'updated'
  | 'sent'
  | 'opened'
  | 'client_viewed';

export type ProjectActionItem = {
  kind: ProjectActionKind;
  at: string;
  label: string;
  meta?: string;
};

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS project_activity (
  id         TEXT PRIMARY KEY,
  job_slug   TEXT NOT NULL,
  kind       TEXT NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_activity_job_idx
  ON project_activity (job_slug, at DESC);
`;

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILE_PATH = join(__dirname, '..', 'knowledge', 'project-activity.json');
const MAX_FILE_ROWS = 5000;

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

function newId(): string {
  return randomBytes(8).toString('hex');
}

function readFileRows(): ProjectActivityRecord[] {
  try {
    if (!existsSync(FILE_PATH)) return [];
    const raw = readFileSync(FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProjectActivityRecord[]) : [];
  } catch {
    return [];
  }
}

function writeFileRows(rows: ProjectActivityRecord[]): void {
  mkdirSync(dirname(FILE_PATH), { recursive: true });
  writeFileSync(FILE_PATH, JSON.stringify(rows.slice(0, MAX_FILE_ROWS), null, 2), 'utf8');
}

export async function appendProjectActivity(
  jobSlug: string,
  kind: ProjectActivityKind,
  at?: string,
): Promise<void> {
  const slug = jobSlug.trim();
  if (!slug) return;
  const when = at?.trim() || new Date().toISOString();
  const row: ProjectActivityRecord = { id: newId(), job_slug: slug, kind, at: when };

  const pool = await ensureSchema();
  if (pool) {
    await pool.query(
      `INSERT INTO project_activity (id, job_slug, kind, at) VALUES ($1, $2, $3, $4::timestamptz)`,
      [row.id, row.job_slug, row.kind, row.at],
    );
    return;
  }

  const all = readFileRows();
  all.unshift(row);
  writeFileRows(all);
}

export async function listProjectActivity(
  jobSlug: string,
  opts?: { limit?: number },
): Promise<ProjectActivityRecord[]> {
  const slug = jobSlug.trim();
  if (!slug) return [];
  const limit = Math.min(Math.max(opts?.limit ?? 100, 1), 500);

  const pool = await ensureSchema();
  if (pool) {
    const res = await pool.query(
      `SELECT id, job_slug, kind, at
       FROM project_activity
       WHERE job_slug = $1
       ORDER BY at DESC
       LIMIT $2`,
      [slug, limit],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      job_slug: String(r.job_slug),
      kind: r.kind as ProjectActivityKind,
      at: new Date(r.at).toISOString(),
    }));
  }

  return readFileRows().filter((r) => r.job_slug === slug).slice(0, limit);
}

export async function deleteProjectActivityForJob(jobSlug: string): Promise<number> {
  const slug = jobSlug.trim();
  if (!slug) return 0;

  const pool = await ensureSchema();
  if (pool) {
    const res = await pool.query(`DELETE FROM project_activity WHERE job_slug = $1`, [slug]);
    return res.rowCount ?? 0;
  }

  const before = readFileRows();
  const kept = before.filter((r) => r.job_slug !== slug);
  const removed = before.length - kept.length;
  if (removed) writeFileRows(kept);
  return removed;
}

function channelSendLabel(channel: TrackedLinkChannel): string {
  if (channel === 'sms') return 'Texted';
  if (channel === 'email') return 'Emailed';
  if (channel === 'manual') return 'Link shared';
  return 'Link sent';
}

function formatDest(link: TrackedLinkRecord): string {
  const dest = link.dest?.trim();
  if (!dest) return '';
  return dest;
}

function actionTime(iso: string): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

/**
 * Merge creation time, activity log, tracked sends/opens, and legacy `updated`.
 */
export function buildProjectActionTimeline(
  doc: { created?: string; updated?: string; last_client_viewed_at?: string | null },
  links: TrackedLinkRecord[],
  activity: ProjectActivityRecord[],
): ProjectActionItem[] {
  const items: ProjectActionItem[] = [];

  const created = doc.created?.trim();
  if (created) {
    items.push({ kind: 'created', at: created, label: 'Created' });
  }

  let hasLoggedUpdate = false;
  for (const row of activity) {
    if (row.kind === 'updated') {
      hasLoggedUpdate = true;
      items.push({ kind: 'updated', at: row.at, label: 'Updated' });
    } else if (row.kind === 'client_viewed') {
      items.push({ kind: 'client_viewed', at: row.at, label: 'Client viewed portal' });
    }
  }

  const updated = doc.updated?.trim();
  if (
    updated &&
    created &&
    actionTime(updated) > actionTime(created) &&
    !hasLoggedUpdate
  ) {
    items.push({ kind: 'updated', at: updated, label: 'Updated' });
  }

  const linkList = Array.isArray(links) ? links : [];
  for (const link of linkList) {
    if (!link?.sent_at) continue;
    const channelLabel = channelSendLabel(link.channel);
    const dest = formatDest(link);
    const main = dest ? `${channelLabel} ${dest}` : channelLabel;
    const opened = link.first_clicked_at?.trim();
    items.push({
      kind: 'sent',
      at: link.sent_at,
      label: main,
      meta: opened ? undefined : 'Not opened yet',
    });
    if (opened) {
      items.push({
        kind: 'opened',
        at: opened,
        label: 'Link opened',
        meta: link.click_count > 1 ? `${link.click_count} opens` : undefined,
      });
    }
  }

  // When client views predate activity logging, still surface the latest touch once.
  const lastView = doc.last_client_viewed_at?.trim();
  if (lastView && !activity.some((a) => a.kind === 'client_viewed')) {
    items.push({ kind: 'client_viewed', at: lastView, label: 'Client viewed portal' });
  }

  items.sort((a, b) => actionTime(b.at) - actionTime(a.at));
  return items;
}

export async function loadProjectActionsForJob(jobSlug: string): Promise<ProjectActionItem[]> {
  const slug = jobSlug.trim();
  if (!slug) return [];
  const { storeReadWork } = await import('./workStore');
  const { listTrackedLinksForJob } = await import('./linkTracking');
  const doc = await storeReadWork(slug);
  if (!doc) return [];
  const links = await listTrackedLinksForJob(slug, { limit: 50, since: doc.created });
  const activity = await listProjectActivity(slug);
  return buildProjectActionTimeline(doc, links, activity);
}
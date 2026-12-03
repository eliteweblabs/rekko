/**
 * Barry Levine's public YouTube uploads, kept as an on-site archive.
 * The live playlist is the source. The JSON snapshot is what we show if
 * YouTube does not answer.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot } from './projectRoot.ts';

export type LawYoutubeVideo = {
  id: string;
  title: string;
  duration: string;
  publishedLabel: string;
};

/** Old video menu: General, Bankruptcy, Foreclosure. Titles are filed by topic. */
export const LEVINES_LAW_VIDEO_CATEGORIES = [
  {
    slug: 'general-videos',
    label: 'General',
    href: '/video-category/general-videos/',
    blurb: 'Credit, taxes, savings, and the other recordings from the channel.',
  },
  {
    slug: 'personal-bankruptcy',
    label: 'Bankruptcy',
    href: '/video-category/personal-bankruptcy/',
    blurb: 'Debt, creditors, garnishments, and bankruptcy filings.',
  },
  {
    slug: 'foreclosure',
    label: 'Foreclosure',
    href: '/video-category/foreclosure/',
    blurb: 'Mortgages, foreclosure timelines, and keeping a home.',
  },
] as const;

export type LawVideoCategory = (typeof LEVINES_LAW_VIDEO_CATEGORIES)[number];

const FORECLOSURE_TITLE = /foreclos|mortgage|deed in lieu|save your home|saving the home|behind on a mortgage/i;
const BANKRUPTCY_TITLE = /bankrupt|chapter\s*(7|11|12|13)|creditor|garnish|discharge|means test|\bdebt/i;

export function levinesLawVideoCategory(title: string): LawVideoCategory {
  if (FORECLOSURE_TITLE.test(title)) {
    return LEVINES_LAW_VIDEO_CATEGORIES[2];
  }
  if (BANKRUPTCY_TITLE.test(title)) {
    return LEVINES_LAW_VIDEO_CATEGORIES[1];
  }
  return LEVINES_LAW_VIDEO_CATEGORIES[0];
}

export function levinesLawVideoCategoryBySlug(slug: string): LawVideoCategory | null {
  return LEVINES_LAW_VIDEO_CATEGORIES.find((category) => category.slug === slug) ?? null;
}

const CHANNEL_ID = 'UC7AgFtKPJL8XC3eLmQDnmDg';
const UPLOADS_PLAYLIST = 'UU7AgFtKPJL8XC3eLmQDnmDg';
const PLAYLIST_URL = `https://www.youtube.com/playlist?list=${UPLOADS_PLAYLIST}`;
const CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_PAGES = 8;

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

let cache: { at: number; videos: LawYoutubeVideo[] } | null = null;

export function levinesLawYoutubeSnapshot(): LawYoutubeVideo[] {
  try {
    const raw = JSON.parse(
      readFileSync(join(projectRoot(), 'content/levineslaw/youtube-archive.json'), 'utf8'),
    ) as { videos?: LawYoutubeVideo[] };
    return Array.isArray(raw.videos) ? raw.videos.filter((video) => video.id && video.title) : [];
  } catch {
    return [];
  }
}

export async function listLevinesLawYoutubeArchive(): Promise<LawYoutubeVideo[]> {
  if (cache && Date.now() - cache.at < CACHE_MS && cache.videos.length) return cache.videos;
  const snapshot = levinesLawYoutubeSnapshot();
  try {
    const live = await fetchLevinesLawYoutubeArchive();
    const videos = live.length ? mergeArchive(live, snapshot) : snapshot;
    if (videos.length) cache = { at: Date.now(), videos };
    return videos;
  } catch (error) {
    console.error('[levines-youtube] playlist fetch failed', error);
    if (snapshot.length) cache = { at: Date.now() - CACHE_MS + 15 * 60 * 1000, videos: snapshot };
    return snapshot;
  }
}

export async function getLevinesLawYoutubeVideo(id: string): Promise<LawYoutubeVideo | null> {
  const normalized = id.trim();
  if (!/^[\w-]{11}$/.test(normalized)) return null;
  const videos = await listLevinesLawYoutubeArchive();
  return videos.find((video) => video.id === normalized) ?? null;
}

/** Newest first. Videos already in the snapshot stay even if a page of the playlist is missing. */
export function mergeArchive(live: LawYoutubeVideo[], snapshot: LawYoutubeVideo[]): LawYoutubeVideo[] {
  const seen = new Set<string>();
  const out: LawYoutubeVideo[] = [];
  for (const video of [...live, ...snapshot]) {
    if (!video.id || seen.has(video.id)) continue;
    seen.add(video.id);
    out.push(video);
  }
  return out;
}

export async function fetchLevinesLawYoutubeArchive(): Promise<LawYoutubeVideo[]> {
  const html = await getText(PLAYLIST_URL);
  const initial = extractJsonAssignment(html, 'ytInitialData');
  const version = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1];
  const key = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
  if (!initial || !version || !key) throw new Error('YouTube playlist page did not include the archive data');

  const videos: LawYoutubeVideo[] = [];
  const pending: string[] = [];
  const seenTokens = new Set<string>();
  collect(initial, videos, pending);

  for (let page = 0; page < MAX_PAGES && pending.length; page += 1) {
    const token = pending.shift();
    if (!token || seenTokens.has(token)) continue;
    seenTokens.add(token);
    const next = await postJson(
      `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(key)}&prettyPrint=false`,
      {
        context: { client: { clientName: 'WEB', clientVersion: version, hl: 'en', gl: 'US' } },
        continuation: token,
      },
    );
    collect(next, videos, pending);
  }

  if (!videos.length) throw new Error('YouTube playlist returned no videos');
  return videos;
}

function collect(node: unknown, videos: LawYoutubeVideo[], tokens: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collect(item, videos, tokens);
    return;
  }
  const record = node as Record<string, unknown>;
  const lockup = asRecord(record.lockupViewModel);
  if (lockup) {
    const video = videoFromLockup(lockup);
    if (video && !videos.some((existing) => existing.id === video.id)) videos.push(video);
  }
  const command = asRecord(record.continuationCommand);
  if (typeof command?.token === 'string' && command.token && !tokens.includes(command.token)) {
    tokens.push(command.token);
  }
  for (const value of Object.values(record)) collect(value, videos, tokens);
}

function videoFromLockup(lockup: Record<string, unknown>): LawYoutubeVideo | null {
  const id = typeof lockup.contentId === 'string' ? lockup.contentId.trim() : '';
  if (!/^[\w-]{11}$/.test(id)) return null;
  const metadata = asRecord(asRecord(lockup.metadata)?.lockupMetadataViewModel);
  const title = textContent(asRecord(metadata?.title)?.content);
  if (!title) return null;
  return {
    id,
    title,
    duration: durationFrom(lockup),
    publishedLabel: publishedFrom(metadata),
  };
}

function durationFrom(lockup: Record<string, unknown>): string {
  let duration = '';
  const walk = (node: unknown) => {
    if (duration || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const record = node as Record<string, unknown>;
    const badge = asRecord(record.thumbnailBadgeViewModel);
    const text = textContent(badge?.text);
    if (/^\d+:\d{2}/.test(text)) {
      duration = text;
      return;
    }
    for (const value of Object.values(record)) walk(value);
  };
  walk(lockup.contentImage);
  return duration;
}

function publishedFrom(metadata: Record<string, unknown> | null): string {
  const rows = asRecord(asRecord(metadata?.metadata)?.contentMetadataViewModel)?.metadataRows;
  if (!Array.isArray(rows)) return '';
  const parts: string[] = [];
  for (const row of rows) {
    const rowParts = asRecord(row)?.metadataParts;
    if (!Array.isArray(rowParts)) continue;
    for (const part of rowParts) {
      const text = textContent(asRecord(asRecord(part)?.text)?.content);
      if (text) parts.push(text);
    }
  }
  return (
    parts.find((part) => /\bago\b|premiered|streamed/i.test(part) && !/views/i.test(part)) ||
    parts.find((part) => !/views|barry levine/i.test(part)) ||
    ''
  );
}

function textContent(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function extractJsonAssignment(html: string, name: string): unknown {
  const marker = `${name} = `;
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const start = html.indexOf('{', at + marker.length);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(html.slice(start, i + 1)) as unknown;
    }
  }
  return null;
}

async function getText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' } });
  if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
  return res.text();
}

async function postJson(url: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
  return res.json() as Promise<unknown>;
}

export const LEVINES_LAW_YOUTUBE_CHANNEL_ID = CHANNEL_ID;

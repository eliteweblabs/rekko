/**
 * Industry Trend Posts — cadence research + draft generation.
 * Scheduled runs write admin drafts only. They never publish a live client page.
 */
import { braveSearch, isBraveConfigured, type BraveSearchFreshness } from './braveClient';
import { createAnthropicMessage } from './anthropicMessages';
import { isAnthropicLlmConfigured } from './anthropicEndpoint';
import { githubDefaultBranch, githubWriteFile, normalizeRepoSlug } from './githubClient';
import { runWithAgentContext } from './agentContext';
import { hasFeature } from './features';
import { isOpsInstall } from './installConfig';
import { serverEnv } from './serverEnv';
import { isProtectedAppRepo } from './websiteEditorRepo';
import {
  createIndustryResearchDraft,
  getIndustryResearchDraft,
  getIndustryResearchWatchlist,
  listIndustryResearchWatchlists,
  recordIndustryResearchRun,
  slugifyIndustryResearchTitle,
  updateIndustryResearchDraft,
  type IndustryResearchCadence,
  type IndustryResearchDraft,
  type IndustryResearchSource,
  type IndustryResearchWatchlist,
} from './industryResearchStore';

const CADENCE_MS: Record<IndustryResearchCadence, number> = {
  day: 20 * 60 * 60 * 1000,
  week: 6 * 24 * 60 * 60 * 1000,
  month: 27 * 24 * 60 * 60 * 1000,
};

const CADENCE_FRESHNESS: Record<IndustryResearchCadence, BraveSearchFreshness> = {
  day: 'pd',
  week: 'pw',
  month: 'pm',
};

export function industryResearchEnabled(): boolean {
  return hasFeature('industry_research') && isOpsInstall();
}

export function industryResearchWatchlistDue(
  watchlist: IndustryResearchWatchlist,
  now = Date.now(),
): boolean {
  if (!watchlist.enabled) return false;
  if (!watchlist.lastRunAt) return true;
  const last = Date.parse(watchlist.lastRunAt);
  if (!Number.isFinite(last)) return true;
  return now - last >= CADENCE_MS[watchlist.cadence];
}

export type IndustryResearchRunResult = {
  ok: boolean;
  skipped?: string;
  ran?: number;
  drafted?: number;
  errors?: string[];
};

function uniqueSources(rows: IndustryResearchSource[]): IndustryResearchSource[] {
  const seen = new Set<string>();
  const out: IndustryResearchSource[] = [];
  for (const row of rows) {
    const key = (row.url || row.title).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

async function researchWatchlist(watchlist: IndustryResearchWatchlist): Promise<IndustryResearchSource[]> {
  const freshness = CADENCE_FRESHNESS[watchlist.cadence];
  const queries = [
    watchlist.industry ? `${watchlist.industry} industry news` : '',
    ...watchlist.keywords.map((kw) =>
      watchlist.industry ? `${watchlist.industry} ${kw}` : kw,
    ),
  ]
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, 6);

  const sources: IndustryResearchSource[] = [];
  const errors: string[] = [];
  for (const query of queries) {
    const result = await braveSearch(query, 6, { freshness });
    if (!result.ok) {
      errors.push(result.error);
      if (result.rateLimited) break;
      continue;
    }
    for (const hit of result.results) {
      sources.push({
        title: hit.title,
        url: hit.url,
        snippet: hit.description,
      });
    }
  }
  const unique = uniqueSources(sources).slice(0, 12);
  if (!unique.length && errors.length) {
    throw new Error(errors[0]);
  }
  return unique;
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function writeDraftFromResearch(
  watchlist: IndustryResearchWatchlist,
  sources: IndustryResearchSource[],
): Promise<IndustryResearchDraft> {
  if (!isAnthropicLlmConfigured()) {
    throw new Error('Claude is not configured on this service');
  }
  const model = serverEnv('ANTHROPIC_MODEL')?.trim() || 'claude-sonnet-4-6';
  const sourceBlock = sources
    .map((s, i) => `${i + 1}. ${s.title}\n   ${s.url}\n   ${s.snippet}`)
    .join('\n\n');
  const system = `You write website blog posts for local businesses.
Return ONLY valid JSON (no markdown fences):
{
  "title": "post title",
  "slug": "url-slug",
  "excerpt": "1-2 sentence summary",
  "body": "markdown article, 500-900 words, with a short Sources section listing the URLs you used"
}
Rules:
- Use only the supplied research. Do not invent statistics, quotes, or URLs.
- Write for the client's customers, in the client's voice.
- Mention the client naturally; do not hard-sell.
- If a source is weak, leave it out.`;

  const user = [
    `Client: ${watchlist.clientName}`,
    watchlist.industry ? `Industry: ${watchlist.industry}` : '',
    watchlist.siteUrl ? `Website: ${watchlist.siteUrl}` : '',
    `Cadence: ${watchlist.cadence}`,
    `Keywords: ${watchlist.keywords.join(', ') || '(none)'}`,
    watchlist.voiceNotes ? `Voice notes:\n${watchlist.voiceNotes}` : '',
    '',
    'Research:',
    sourceBlock,
  ]
    .filter(Boolean)
    .join('\n');

  const result = await runWithAgentContext({ bypassSleepMode: true, systemAlert: true }, () =>
    createAnthropicMessage({
      model,
      max_tokens: 2500,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  );
  if (!result.ok) {
    throw new Error(result.text.slice(0, 300) || `Claude error (${result.status})`);
  }
  const text =
    (result.data.content as Array<{ type: string; text?: string }> | undefined)
      ?.find((c) => c.type === 'text')
      ?.text?.trim() ?? '';
  const parsed = extractJsonObject(text);
  if (!parsed) throw new Error('Claude did not return a usable post draft');
  const title = String(parsed.title ?? '').trim();
  const body = String(parsed.body ?? '').trim();
  if (!title || body.length < 200) throw new Error('Draft was too short to save');
  return createIndustryResearchDraft({
    watchlistId: watchlist.id,
    title,
    slug: String(parsed.slug ?? title),
    excerpt: String(parsed.excerpt ?? '').trim(),
    body,
    sources,
  });
}

export async function runIndustryResearchWatchlist(
  watchlist: IndustryResearchWatchlist,
  opts?: { force?: boolean },
): Promise<{ ok: boolean; skipped?: string; draft?: IndustryResearchDraft; error?: string }> {
  if (!watchlist.keywords.length && !watchlist.industry) {
    await recordIndustryResearchRun(watchlist.id, { note: 'Add an industry or keywords to start research.' });
    return { ok: true, skipped: 'no keywords configured' };
  }
  if (!opts?.force && !industryResearchWatchlistDue(watchlist)) {
    return { ok: true, skipped: 'not due' };
  }
  if (!isBraveConfigured()) {
    const error = 'BRAVE_API_KEY is not set on this service';
    await recordIndustryResearchRun(watchlist.id, { error });
    return { ok: false, error };
  }

  try {
    const sources = await researchWatchlist(watchlist);
    if (!sources.length) {
      await recordIndustryResearchRun(watchlist.id, { note: 'No current sources found for these keywords.' });
      return { ok: true, skipped: 'no sources' };
    }
    const draft = await writeDraftFromResearch(watchlist, sources);
    await recordIndustryResearchRun(watchlist.id, {
      note: `Drafted “${draft.title}” from ${sources.length} sources.`,
    });
    return { ok: true, draft };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await recordIndustryResearchRun(watchlist.id, { error });
    return { ok: false, error };
  }
}

export async function runIndustryResearch(options?: {
  force?: boolean;
  watchlistId?: string;
  source?: 'cron' | 'admin';
}): Promise<IndustryResearchRunResult> {
  if (!industryResearchEnabled()) {
    return { ok: false, skipped: 'industry_research not enabled' };
  }

  const lists = options?.watchlistId
    ? [await getIndustryResearchWatchlist(options.watchlistId)].filter(
        (row): row is IndustryResearchWatchlist => Boolean(row),
      )
    : await listIndustryResearchWatchlists();

  if (options?.watchlistId && !lists.length) {
    return { ok: false, skipped: 'watchlist not found' };
  }

  const errors: string[] = [];
  let ran = 0;
  let drafted = 0;
  for (const watchlist of lists) {
    if (!options?.force && !watchlist.enabled) continue;
    const result = await runIndustryResearchWatchlist(watchlist, { force: options?.force });
    if (result.skipped === 'not due') continue;
    ran += 1;
    if (result.draft) drafted += 1;
    if (result.error) errors.push(`${watchlist.clientName}: ${result.error}`);
  }

  return {
    ok: errors.length === 0,
    ran,
    drafted,
    errors: errors.length ? errors : undefined,
    skipped: ran === 0 ? 'no watchlists due' : undefined,
  };
}

function draftMarkdown(draft: IndustryResearchDraft, watchlist: IndustryResearchWatchlist): string {
  const sources = draft.sources
    .map((s) => `- [${s.title}](${s.url})${s.snippet ? ` — ${s.snippet}` : ''}`)
    .join('\n');
  return [
    '---',
    `title: ${JSON.stringify(draft.title)}`,
    `slug: ${JSON.stringify(draft.slug)}`,
    `excerpt: ${JSON.stringify(draft.excerpt)}`,
    'draft: true',
    `client: ${JSON.stringify(watchlist.clientName)}`,
    `generatedAt: ${JSON.stringify(draft.createdAt)}`,
    '---',
    '',
    draft.body.trim(),
    '',
    sources ? `## Sources\n\n${sources}\n` : '',
  ].join('\n');
}

export async function saveIndustryResearchDraftToSiteRepo(
  draftId: string,
): Promise<{ ok: true; draft: IndustryResearchDraft } | { ok: false; error: string }> {
  const draft = await getIndustryResearchDraft(draftId);
  if (!draft) return { ok: false, error: 'Draft not found' };
  const watchlist = await getIndustryResearchWatchlist(draft.watchlistId);
  if (!watchlist) return { ok: false, error: 'Watchlist not found' };
  const repo = normalizeRepoSlug(watchlist.websiteRepo);
  if (!repo) return { ok: false, error: 'Set a website repo (owner/name) on this watchlist first' };
  if (isProtectedAppRepo(repo)) {
    return { ok: false, error: 'Drafts cannot be written to the reave.app repo' };
  }

  const path = `content/trend-drafts/${slugifyIndustryResearchTitle(draft.slug || draft.title)}.md`;
  const written = await githubWriteFile({
    repo,
    branch: githubDefaultBranch(),
    path,
    content: draftMarkdown(draft, watchlist),
    message: `Save trend post draft: ${draft.title}`,
  });
  if (!written.ok) {
    await updateIndustryResearchDraft(draft.id, { pushError: written.error });
    return { ok: false, error: written.error };
  }
  const updated = await updateIndustryResearchDraft(draft.id, {
    status: 'pushed',
    pushRepo: repo,
    pushPath: path,
    pushCommitUrl: written.data.commit_url,
    pushError: null,
  });
  if (!updated) return { ok: false, error: 'Draft saved to the site repo, but the queue row did not update' };
  return { ok: true, draft: updated };
}

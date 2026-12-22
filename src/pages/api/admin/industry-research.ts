/**
 * GET  /api/admin/industry-research — watchlists, drafts, summary
 * POST /api/admin/industry-research — save watchlist, run, edit/push/dismiss draft
 */
import type { APIContext } from 'astro';
import { requireDeploymentOwner } from '../../../lib/deploymentOwner';
import { jsonResponse } from '../../../lib/apiResponse';
import { industryResearchEnabled, runIndustryResearch, saveIndustryResearchDraftToSiteRepo } from '../../../lib/industryResearchEngine';
import {
  ensureIndustryResearchScheduler,
  industryResearchSchedulerStatus,
} from '../../../lib/industryResearchScheduler';
import {
  createIndustryResearchWatchlist,
  deleteIndustryResearchWatchlist,
  industryResearchSummary,
  listIndustryResearchDrafts,
  listIndustryResearchWatchlists,
  parseIndustryResearchCadence,
  parseIndustryResearchDelivery,
  parseIndustryResearchKeywords,
  parseIndustryResearchStatus,
  updateIndustryResearchDraft,
  updateIndustryResearchWatchlist,
} from '../../../lib/industryResearchStore';

export const prerender = false;

function featureGate(): Response | null {
  if (!industryResearchEnabled()) {
    return jsonResponse({ error: 'industry_research not enabled' }, 404);
  }
  return null;
}

async function payload(status = 'inbox') {
  const filterStatus =
    status === 'all' ? undefined : status === 'inbox' ? 'inbox' : parseIndustryResearchStatus(status) ?? 'inbox';
  const [watchlists, drafts, summary, scheduler] = await Promise.all([
    listIndustryResearchWatchlists(),
    listIndustryResearchDrafts({ status: filterStatus, limit: 200 }),
    industryResearchSummary(),
    industryResearchSchedulerStatus(),
  ]);
  return { ok: true, watchlists, drafts, summary, scheduler };
}

export async function GET(context: APIContext): Promise<Response> {
  const auth = await requireDeploymentOwner(context);
  if (auth instanceof Response) return auth;
  const blocked = featureGate();
  if (blocked) return blocked;

  ensureIndustryResearchScheduler();
  const statusParam = context.url.searchParams.get('status')?.trim() || 'inbox';
  return jsonResponse(await payload(statusParam));
}

export async function POST(context: APIContext): Promise<Response> {
  const auth = await requireDeploymentOwner(context);
  if (auth instanceof Response) return auth;
  const blocked = featureGate();
  if (blocked) return blocked;

  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const action = String(body.action ?? '').trim();

  try {
    if (action === 'save_watchlist') {
      const id = String(body.id ?? '').trim();
      const input = {
        contactUid: body.contactUid != null ? String(body.contactUid) : undefined,
        clientName: String(body.clientName ?? ''),
        industry: String(body.industry ?? ''),
        keywords: parseIndustryResearchKeywords(body.keywords),
        cadence: parseIndustryResearchCadence(body.cadence),
        siteUrl: String(body.siteUrl ?? ''),
        websiteRepo: String(body.websiteRepo ?? ''),
        delivery: parseIndustryResearchDelivery(body.delivery),
        voiceNotes: String(body.voiceNotes ?? ''),
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : true,
      };
      const watchlist = id
        ? await updateIndustryResearchWatchlist(id, input)
        : await createIndustryResearchWatchlist(input);
      if (!watchlist) return jsonResponse({ error: 'Watchlist not found' }, 404);
      ensureIndustryResearchScheduler();
      return jsonResponse({ ...(await payload('inbox')), watchlist });
    }

    if (action === 'delete_watchlist') {
      const id = String(body.id ?? '').trim();
      if (!id) return jsonResponse({ error: 'id required' }, 400);
      const ok = await deleteIndustryResearchWatchlist(id);
      if (!ok) return jsonResponse({ error: 'Watchlist not found' }, 404);
      return jsonResponse(await payload('inbox'));
    }

    if (action === 'run') {
      const watchlistId = String(body.watchlistId ?? body.id ?? '').trim() || undefined;
      const result = await runIndustryResearch({
        force: Boolean(watchlistId) || body.force === true,
        watchlistId,
        source: 'admin',
      });
      return jsonResponse({ ...(await payload('inbox')), result });
    }

    if (action === 'update_draft') {
      const id = String(body.id ?? '').trim();
      if (!id) return jsonResponse({ error: 'id required' }, 400);
      const status = body.status != null ? parseIndustryResearchStatus(body.status) : undefined;
      const draft = await updateIndustryResearchDraft(id, {
        title: body.title !== undefined ? String(body.title) : undefined,
        slug: body.slug !== undefined ? String(body.slug) : undefined,
        excerpt: body.excerpt !== undefined ? String(body.excerpt) : undefined,
        body: body.body !== undefined ? String(body.body) : undefined,
        status: status ?? undefined,
      });
      if (!draft) return jsonResponse({ error: 'Draft not found' }, 404);
      return jsonResponse({ ...(await payload('inbox')), draft });
    }

    if (action === 'push_draft') {
      const id = String(body.id ?? '').trim();
      if (!id) return jsonResponse({ error: 'id required' }, 400);
      if (body.title !== undefined || body.body !== undefined || body.excerpt !== undefined) {
        await updateIndustryResearchDraft(id, {
          title: body.title !== undefined ? String(body.title) : undefined,
          excerpt: body.excerpt !== undefined ? String(body.excerpt) : undefined,
          body: body.body !== undefined ? String(body.body) : undefined,
          status: 'approved',
        });
      }
      const pushed = await saveIndustryResearchDraftToSiteRepo(id);
      if (!pushed.ok) return jsonResponse({ error: pushed.error }, 400);
      return jsonResponse({ ...(await payload('inbox')), draft: pushed.draft });
    }
  } catch (e) {
    return jsonResponse({ error: e instanceof Error ? e.message : String(e) }, 400);
  }

  return jsonResponse({ error: 'Unknown action' }, 400);
}

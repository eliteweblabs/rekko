import { industryResearchEnabled, runIndustryResearch, saveIndustryResearchDraftToSiteRepo } from '../../src/lib/industryResearchEngine';
import {
  industryResearchSummary,
  listIndustryResearchDrafts,
  listIndustryResearchWatchlists,
  parseIndustryResearchStatus,
  updateIndustryResearchDraft,
} from '../../src/lib/industryResearchStore';
import type { AgentToolDef, AgentToolModule, ToolContext } from '../../src/lib/agentTools/types';

async function handle_list_trend_watchlists(): Promise<string> {
  const [watchlists, summary] = await Promise.all([
    listIndustryResearchWatchlists(),
    industryResearchSummary(),
  ]);
  return JSON.stringify({ summary, watchlists });
}

async function handle_run_industry_research(args: Record<string, unknown>): Promise<string> {
  const watchlistId = String(args.watchlist_id ?? args.watchlistId ?? '').trim() || undefined;
  const result = await runIndustryResearch({ force: true, watchlistId, source: 'admin' });
  const summary = await industryResearchSummary();
  return JSON.stringify({ ok: result.ok, result, summary });
}

async function handle_list_trend_drafts(args: Record<string, unknown>): Promise<string> {
  const statusRaw = String(args.status ?? 'inbox').trim();
  const status =
    statusRaw === 'all'
      ? undefined
      : statusRaw === 'inbox'
        ? 'inbox'
        : parseIndustryResearchStatus(statusRaw) ?? 'inbox';
  const drafts = await listIndustryResearchDrafts({
    status,
    watchlistId: String(args.watchlist_id ?? '').trim() || undefined,
    limit: Math.min(Number(args.limit) || 20, 50),
  });
  return JSON.stringify({
    drafts: drafts.map((d) => ({
      id: d.id,
      watchlistId: d.watchlistId,
      title: d.title,
      slug: d.slug,
      excerpt: d.excerpt,
      status: d.status,
      createdAt: d.createdAt,
      sources: d.sources,
    })),
  });
}

async function handle_update_trend_draft(args: Record<string, unknown>): Promise<string> {
  const id = String(args.id ?? '').trim();
  if (!id) return JSON.stringify({ error: 'id required' });
  const draft = await updateIndustryResearchDraft(id, {
    title: args.title !== undefined ? String(args.title) : undefined,
    slug: args.slug !== undefined ? String(args.slug) : undefined,
    excerpt: args.excerpt !== undefined ? String(args.excerpt) : undefined,
    body: args.body !== undefined ? String(args.body) : undefined,
    status: args.status != null ? parseIndustryResearchStatus(args.status) ?? undefined : undefined,
  });
  if (!draft) return JSON.stringify({ error: 'Draft not found' });
  return JSON.stringify({ ok: true, draft });
}

async function handle_save_trend_draft(args: Record<string, unknown>): Promise<string> {
  const id = String(args.id ?? '').trim();
  if (!id) return JSON.stringify({ error: 'id required' });
  const result = await saveIndustryResearchDraftToSiteRepo(id);
  return JSON.stringify(result);
}

export const industryResearchAgentTools: AgentToolModule = {
  id: 'industryResearch',
  enabled: () => industryResearchEnabled(),
  definitions(_ctx: ToolContext): AgentToolDef[] {
    return [
      {
        type: 'function',
        function: {
          name: 'list_trend_watchlists',
          description:
            'List Industry Trend Posts watchlists (client, industry, keywords, cadence, site repo, last run).',
          parameters: { type: 'object', properties: {} },
        },
      },
      {
        type: 'function',
        function: {
          name: 'run_industry_research',
          description:
            'Run industry keyword research now and write draft posts. Optional watchlist_id limits the run to one client.',
          parameters: {
            type: 'object',
            properties: { watchlist_id: { type: 'string' } },
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'list_trend_drafts',
          description: 'List generated trend post drafts. Use status=inbox for drafts waiting on review.',
          parameters: {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['inbox', 'draft', 'approved', 'pushed', 'dismissed', 'all'] },
              watchlist_id: { type: 'string' },
              limit: { type: 'number' },
            },
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'update_trend_draft',
          description: 'Edit a trend post draft or mark it approved/dismissed. Does not publish a live page.',
          parameters: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              slug: { type: 'string' },
              excerpt: { type: 'string' },
              body: { type: 'string' },
              status: { type: 'string', enum: ['draft', 'approved', 'pushed', 'dismissed'] },
            },
            required: ['id'],
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'save_trend_draft',
          description:
            'Save a reviewed draft as markdown in the client site repo at content/trend-drafts/{slug}.md. Does not publish a live page.',
          parameters: {
            type: 'object',
            properties: { id: { type: 'string' } },
            required: ['id'],
          },
        },
      },
    ];
  },
  handlers: {
    list_trend_watchlists: handle_list_trend_watchlists,
    run_industry_research: handle_run_industry_research,
    list_trend_drafts: handle_list_trend_drafts,
    update_trend_draft: handle_update_trend_draft,
    save_trend_draft: handle_save_trend_draft,
  },
};

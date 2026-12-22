/**
 * GET/POST /api/industry-research/poll — scheduled industry research (Railway cron or admin).
 *
 * Auth: ?key=<INDUSTRY_RESEARCH_POLL_SECRET> or deployment owner Clerk session.
 * ?force=1 runs even when a watchlist is not due.
 * ?watchlist=<id> limits the run to one client.
 */
import type { APIRoute } from 'astro';
import {
  ensureIndustryResearchScheduler,
  industryResearchPollSecret,
} from '../../../lib/industryResearchScheduler';
import { runIndustryResearch } from '../../../lib/industryResearchEngine';
import { authorizePollOrOwner } from '../../../lib/pollRouteAuth';
import { jsonResponse } from '../../../lib/apiResponse';

export const prerender = false;

export const GET: APIRoute = async (context) => {
  const key = context.url.searchParams.get('key')?.trim() ?? null;
  const auth = await authorizePollOrOwner(context, key, industryResearchPollSecret);
  if (auth instanceof Response) return auth;

  ensureIndustryResearchScheduler();
  const force = context.url.searchParams.get('force') === '1';
  const watchlistId = context.url.searchParams.get('watchlist')?.trim() || undefined;
  const result = await runIndustryResearch({
    force,
    watchlistId,
    source: auth.via === 'owner' ? 'admin' : 'cron',
  });

  return jsonResponse(result, 200);
};

export const POST: APIRoute = GET;

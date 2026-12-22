/**
 * POST /api/email/rules/search — interpret an Email Lab question and return matching rule ids.
 */
import type { APIContext } from 'astro';
import { interpretEmailRuleSearch } from '../../../../lib/emailRuleSearch';
import { storeListEmailRules } from '../../../../lib/emailRuleStore';
import { requireDashboardUser } from '../../../../lib/dashboardAuth';
import { jsonResponse } from '../../../../lib/apiResponse';

export const prerender = false;

export async function POST(context: APIContext): Promise<Response> {
  const auth = await requireDashboardUser(context);
  if (auth instanceof Response) return auth;

  let body: Record<string, unknown>;
  try {
    body = await context.request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON' }, 400);
  }

  const query = String(body.query ?? '').trim();
  if (!query) return jsonResponse({ ok: false, error: 'query is required' }, 400);
  if (query.length > 240) return jsonResponse({ ok: false, error: 'query is too long' }, 400);

  try {
    const config = await storeListEmailRules();
    const result = await interpretEmailRuleSearch(query, config.rules);
    return jsonResponse({
      ok: true,
      query,
      summary: result.summary,
      ids: result.ids,
      plan: result.plan,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not interpret that question';
    console.warn('[email] rule search interpret failed', message);
    return jsonResponse({ ok: false, error: message, fallback: true }, 503);
  }
}

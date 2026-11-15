/**
 * GET /api/admin/sites/hidden — apex domains hidden from the home dashboard grid.
 * PATCH — hide or restore one site.
 */
import type { APIContext } from 'astro';
import { requireDashboardUser } from '../../../../lib/dashboardAuth';
import { jsonResponse } from '../../../../lib/apiResponse';
import { hasFeature } from '../../../../lib/features';
import {
  loadSiteFleetHiddenState,
  normalizeSiteFleetHiddenSiteId,
  setSiteFleetHidden,
} from '../../../../lib/siteFleetHidden';
import { showDashboardWebsiteFleet } from '../../../../lib/installConfig';

export const prerender = false;

export async function GET(context: APIContext): Promise<Response> {
  const auth = await requireDashboardUser(context);
  if (auth instanceof Response) return auth;

  if (!showDashboardWebsiteFleet()) {
    return jsonResponse({ ok: false, error: 'Dashboard fleet is not enabled' }, 404);
  }

  if (!hasFeature('analytic_audit') && !hasFeature('uptime_monitoring')) {
    return jsonResponse({ ok: false, error: 'Sites module is not enabled' }, 404);
  }

  const hidden = await loadSiteFleetHiddenState();
  return jsonResponse({ ok: true, hidden });
}

export async function PATCH(context: APIContext): Promise<Response> {
  const auth = await requireDashboardUser(context);
  if (auth instanceof Response) return auth;

  if (!showDashboardWebsiteFleet()) {
    return jsonResponse({ ok: false, error: 'Dashboard fleet is not enabled' }, 404);
  }

  if (!hasFeature('analytic_audit') && !hasFeature('uptime_monitoring')) {
    return jsonResponse({ ok: false, error: 'Sites module is not enabled' }, 404);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
  }

  const siteId = normalizeSiteFleetHiddenSiteId(String(body.siteId || body.site_id || ''));
  if (!siteId) {
    return jsonResponse({ ok: false, error: 'siteId is required' }, 400);
  }

  const hidden =
    body.hidden === true ||
    body.hidden === 'true' ||
    body.hidden === 1 ||
    body.hidden === '1';

  const state = await setSiteFleetHidden({ siteId, hidden });
  if (!state) {
    return jsonResponse({ ok: false, error: 'Could not save hidden state' }, 500);
  }

  return jsonResponse({
    ok: true,
    siteId,
    hidden,
    siteFleetHidden: state,
  });
}
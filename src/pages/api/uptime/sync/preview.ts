/**
 * GET /api/uptime/sync/preview — list Railway URLs discovery would sync (no UptimeRobot writes).
 */
import type { APIRoute } from 'astro';
import { hasFeature } from '../../../../lib/features';
import { isRailwayConfigured, railwayCollectMonitorUrls } from '../../../../lib/railwayClient';
import { requireDashboardUser } from '../../../../lib/dashboardAuth';
import { jsonResponse } from '../../../../lib/apiResponse';

export const prerender = false;


export const GET: APIRoute = async (context) => {
  const auth = await requireDashboardUser(context);
  if (auth instanceof Response) return auth;

  if (!hasFeature('uptime_monitoring')) {
    return jsonResponse({ ok: false, error: 'uptime_monitoring not enabled' }, 404);
  }

  const railway = isRailwayConfigured() ? await railwayCollectMonitorUrls() : null;

  const railwayCount = railway?.ok ? railway.urls.length : 0;

  return jsonResponse({
    ok: true,
    railwayConfigured: isRailwayConfigured(),
    railway,
    total: railwayCount,
  });
};

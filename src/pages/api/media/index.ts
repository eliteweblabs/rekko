/**
 * GET /api/media — List media library items with optional search and pagination.
 * Returns paginated list of MediaLibrarySummary items sorted by creation date (newest first).
 *
 * Query params:
 * - limit: 1-100 (default 50) — max items per page
 * - offset: 0+ (default 0) — pagination offset
 * - q: free-text search on filename and altText
 * - category: filter by category (e.g., "ideogram", "brand-icon")
 */

import type { APIContext } from 'astro';
import { storeListMedia } from '../../../lib/mediaLibrary';

export const prerender = false;

export async function GET(context: APIContext): Promise<Response> {
  const url = new URL(context.request.url);
  const limit = Math.min(Math.max(1, parseInt(url.searchParams.get('limit') ?? '50', 10)), 100);
  const offset = Math.max(0, parseInt(url.searchParams.get('offset') ?? '0', 10));
  const query = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  const category = url.searchParams.get('category');

  try {
    // Fetch items; storeListMedia returns up to the requested limit
    // We'll fetch more than needed so we can filter and paginate client-side if needed
    const allItems = await storeListMedia({
      limit: limit + offset + 20, // Over-fetch a bit for filtering
      category: category ?? undefined,
    });

    // Filter by search query if provided
    let filtered = allItems;
    if (query) {
      filtered = allItems.filter((item) => {
        const filename = (item.filename ?? '').toLowerCase();
        const altText = (item.altText ?? '').toLowerCase();
        return filename.includes(query) || altText.includes(query);
      });
    }

    // Paginate
    const total = filtered.length;
    const items = filtered.slice(offset, offset + limit);

    return new Response(
      JSON.stringify({
        ok: true,
        items,
        total,
        limit,
        offset,
        hasMore: offset + limit < total,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'private, no-cache',
        },
      },
    );
  } catch (e) {
    console.error('[media/index] error', e);
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Failed to list media library',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }
}

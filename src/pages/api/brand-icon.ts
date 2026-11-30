/**
 * GET /api/brand-icon?domain=example.com&sz=64
 * Inbox sender mark. Always an image response so a missing favicon is not a console 404.
 */

import type { APIContext } from 'astro';
import { senderBrandIconResponse } from '../../lib/senderBrandIcon';

export const prerender = false;

export async function GET(context: APIContext): Promise<Response> {
  const domain = context.url.searchParams.get('domain') || '';
  const size = Number.parseInt(context.url.searchParams.get('sz') || '64', 10);
  return senderBrandIconResponse(domain, size);
}

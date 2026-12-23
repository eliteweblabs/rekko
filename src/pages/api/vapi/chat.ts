/**
 * POST /api/vapi/chat — Vapi web-chat Function tool webhook.
 * Authenticated with the header set on the saved Vapi Function tool, not Clerk.
 */
import type { APIRoute } from 'astro';
import { handleVapiChatWebhook } from '../../../lib/vapiChatTranscript';

export const prerender = false;

export const POST: APIRoute = ({ request }) => handleVapiChatWebhook(request);

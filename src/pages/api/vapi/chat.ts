/**
 * POST /api/vapi/chat — Vapi web-chat function webhook.
 * Authenticated with the header set on the assistant function, not Clerk.
 */
import type { APIRoute } from 'astro';
import { handleVapiChatWebhook } from '../../../lib/vapiChatTranscript';

export const prerender = false;

export const POST: APIRoute = ({ request }) => handleVapiChatWebhook(request);

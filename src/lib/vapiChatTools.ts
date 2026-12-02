/**
 * Web-chat tools synced onto the Vapi assistant.
 * Voice settings stay in the prompt fields. These tools belong to web chat.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export const VAPI_CHAT_TRANSCRIPT_TOOL = 'send_chat_transcript';

const PROMPT_BLOCK = `[Web chat tools]
On a text chat, call send_chat_transcript once before you say goodbye, or when the visitor asks you to email the office. Do not mention the function. Do not ask for the office email address.`;

function env(name: string): string | undefined {
  const v = process.env[name];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

/** Shared with the webhook. Derived from the private key so no extra secret is required. */
export function vapiChatToolToken(): string | undefined {
  const key = env('VAPI_API_KEY');
  if (!key) return undefined;
  return createHash('sha256').update(`reave-vapi-chat:${key}`).digest('hex').slice(0, 32);
}

export function vapiChatToolHeaderOk(header: string | null): boolean {
  const expected = vapiChatToolToken();
  const got = header?.trim() || '';
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function vapiChatToolServerUrl(): string | undefined {
  const explicit = env('PUBLIC_SITE_URL');
  const domain = (env('PUBLIC_SITE_DOMAIN') || env('COMPANY_DOMAIN') || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const base = explicit || (domain ? `https://${domain}` : '');
  if (!base) return undefined;
  return `${base.replace(/\/$/, '')}/api/vapi/chat`;
}

export function buildSendChatTranscriptTool(): Record<string, unknown> | null {
  const url = vapiChatToolServerUrl();
  const token = vapiChatToolToken();
  if (!url || !token) return null;
  return {
    type: 'function',
    function: {
      name: VAPI_CHAT_TRANSCRIPT_TOOL,
      description:
        'Email this website text-chat transcript to the business. Call once when the chat is wrapping up, the visitor says they are done, or they ask you to send the conversation to the office. Do not ask for the office email.',
      parameters: {
        type: 'object',
        properties: {
          visitorName: { type: 'string', description: 'Visitor name if they gave one.' },
          visitorEmail: { type: 'string', description: 'Visitor email if they gave one.' },
          summary: { type: 'string', description: 'One or two sentences on what they need.' },
        },
      },
    },
    server: {
      url,
      headers: { 'X-Reave-Vapi': token },
    },
  };
}

export function applyChatToolPrompt(systemContent: string, enabled: boolean): string {
  const stripped = systemContent.replace(/\n*\[Web chat tools\][\s\S]*$/, '').trimEnd();
  if (!enabled) return stripped;
  return `${stripped}\n\n${PROMPT_BLOCK}`;
}

/** Null when the tool should be added but the public site URL is not available yet. */
export function mergeChatTranscriptTool(tools: unknown, enabled: boolean): unknown[] | null {
  const list = Array.isArray(tools) ? tools.filter((tool) => toolName(tool) !== VAPI_CHAT_TRANSCRIPT_TOOL) : [];
  if (!enabled) return list;
  const tool = buildSendChatTranscriptTool();
  if (!tool) return null;
  list.push(tool);
  return list;
}

function toolName(tool: unknown): string {
  if (!tool || typeof tool !== 'object') return '';
  const fn = (tool as { function?: { name?: unknown } }).function;
  return typeof fn?.name === 'string' ? fn.name : '';
}

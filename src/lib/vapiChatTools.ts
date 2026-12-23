/**
 * Web-chat tools synced onto the Vapi assistant.
 * Voice settings stay in the prompt fields. These tools belong to web chat.
 *
 * Vapi's dashboard lists saved Tools. Sync creates a Function tool there and
 * attaches it by id so the public chat widget can call /api/vapi/chat.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export const VAPI_CHAT_TRANSCRIPT_TOOL = 'send_chat_transcript';

const PROMPT_BLOCK = `[Web chat tools]
On a text chat, call send_chat_transcript once before you say goodbye, when the visitor ends the chat, when they send "Ending chat...", or when they ask you to email the office. Do not mention the function. Do not ask for the office email address.`;

const TOOL_DESCRIPTION =
  'Email this website text-chat transcript to the business. Call once when the chat is wrapping up, the visitor ends the chat, they send "Ending chat...", they say they are done, or they ask you to send the conversation to the office. Do not ask for the office email.';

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

export function vapiChatToolServer(): { url: string; headers: Record<string, string> } | null {
  const url = vapiChatToolServerUrl();
  const token = vapiChatToolToken();
  if (!url || !token) return null;
  return { url, headers: { 'X-Reave-Vapi': token } };
}

export function buildSendChatTranscriptTool(): Record<string, unknown> | null {
  const server = vapiChatToolServer();
  if (!server) return null;
  return {
    type: 'function',
    async: false,
    function: {
      name: VAPI_CHAT_TRANSCRIPT_TOOL,
      description: TOOL_DESCRIPTION,
      parameters: {
        type: 'object',
        properties: {
          visitorName: { type: 'string', description: 'Visitor name if they gave one.' },
          visitorEmail: { type: 'string', description: 'Visitor email if they gave one.' },
          summary: { type: 'string', description: 'One or two sentences on what they need.' },
        },
      },
    },
    server,
    messages: [{ type: 'request-start', content: '' }],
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

export function mergeChatTranscriptToolIds(
  toolIds: unknown,
  transcriptToolId: string | null,
  enabled: boolean,
): string[] {
  const list = Array.isArray(toolIds)
    ? toolIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()) && id !== transcriptToolId)
    : [];
  if (enabled && transcriptToolId) list.push(transcriptToolId);
  return list;
}

export function vapiChatServerMessages(existing: unknown, enabled: boolean): string[] {
  const current = Array.isArray(existing)
    ? existing.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [
        'conversation-update',
        'end-of-call-report',
        'function-call',
        'hang',
        'speech-update',
        'status-update',
        'tool-calls',
        'transfer-destination-request',
        'handoff-destination-request',
        'user-interrupted',
        'assistant.started',
      ];
  const needed = ['tool-calls', 'chat.created', 'chat.deleted', 'session.created', 'session.updated', 'session.deleted'];
  const next = new Set(current);
  if (enabled) {
    for (const item of needed) next.add(item);
  }
  return [...next];
}

export function toolName(tool: unknown): string {
  if (!tool || typeof tool !== 'object') return '';
  const record = tool as { name?: unknown; function?: { name?: unknown } };
  if (typeof record.function?.name === 'string') return record.function.name;
  return typeof record.name === 'string' ? record.name : '';
}

export function findTranscriptToolId(tools: unknown): string | null {
  if (!Array.isArray(tools)) return null;
  for (const tool of tools) {
    if (toolName(tool) !== VAPI_CHAT_TRANSCRIPT_TOOL) continue;
    const id = tool && typeof tool === 'object' ? (tool as { id?: unknown }).id : '';
    if (typeof id === 'string' && id.trim()) return id.trim();
  }
  return null;
}

export type VapiChatToolCall = {
  id: string;
  name: string;
  args: Record<string, unknown>;
};

export function toolCalls(message: Record<string, unknown>): VapiChatToolCall[] {
  const fromList = parseToolCallList(message.toolCallList);
  if (fromList.length) return fromList;
  const wrapped = Array.isArray(message.toolWithToolCallList) ? message.toolWithToolCallList : [];
  const out: VapiChatToolCall[] = [];
  for (const item of wrapped) {
    const row = asRecord(item);
    const nested = asRecord(row?.toolCall) ?? row;
    const parsed = parseToolCall(nested, str(asRecord(row?.function)?.name) || str(row?.name));
    if (parsed) out.push(parsed);
  }
  return out;
}

function parseToolCallList(raw: unknown): VapiChatToolCall[] {
  if (!Array.isArray(raw)) return [];
  const out: VapiChatToolCall[] = [];
  for (const item of raw) {
    const parsed = parseToolCall(asRecord(item));
    if (parsed) out.push(parsed);
  }
  return out;
}

function parseToolCall(row: Record<string, unknown> | null, fallbackName = ''): VapiChatToolCall | null {
  if (!row) return null;
  const fn = asRecord(row.function);
  const id = str(row.id);
  const name = str(fn?.name) || str(row.name) || fallbackName;
  if (!id || !name) return null;
  return { id, name, args: parseArgs(fn?.arguments ?? row.arguments ?? row.parameters) };
}

function parseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

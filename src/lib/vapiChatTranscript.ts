/**
 * Vapi calls this when the web-chat assistant uses send_chat_transcript.
 * The message goes to the install's primary email (Company → Primary email).
 */
import { getCompanyConfig } from './companyConfig';
import { sendEmail } from './outbound';
import { serverEnv } from './serverEnv';
import { VAPI_CHAT_TRANSCRIPT_TOOL, vapiChatToolHeaderOk } from './vapiChatTools';

const recentSends = new Map<string, number>();
const DEDUPE_MS = 10 * 60 * 1000;

type ToolCall = {
  id: string;
  name: string;
  args: Record<string, unknown>;
};

export async function handleVapiChatWebhook(request: Request): Promise<Response> {
  if (!vapiChatToolHeaderOk(request.headers.get('x-reave-vapi'))) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const message = asRecord(asRecord(body)?.message) ?? asRecord(body);
  if (!message || message.type !== 'tool-calls') {
    return Response.json({ ok: true });
  }

  const company = await getCompanyConfig(request);
  const calls = toolCalls(message);
  const transcript = await transcriptFrom(message);
  const results = [];
  for (const call of calls) {
    if (call.name !== VAPI_CHAT_TRANSCRIPT_TOOL) {
      results.push({ toolCallId: call.id, result: 'That function is not available.' });
      continue;
    }
    results.push({ toolCallId: call.id, result: await emailTranscript(company, call, transcript, message) });
  }
  return Response.json({ results });
}

async function emailTranscript(
  company: Awaited<ReturnType<typeof getCompanyConfig>>,
  call: ToolCall,
  transcript: string,
  message: Record<string, unknown>,
): Promise<string> {
  if (!company.vapiWebChat || !company.vapiChatSendTranscript) {
    return 'Transcript email is turned off.';
  }
  const to = company.supportEmail.trim();
  if (!to) return 'No primary email is set for this business.';

  const visitorName = str(call.args.visitorName);
  const visitorEmail = str(call.args.visitorEmail);
  const summary = str(call.args.summary);
  const body = transcript || summary;
  if (!body) return 'There is no conversation to email yet.';

  const dedupeKey = str(asRecord(message.chat)?.id) || str(asRecord(message.call)?.id) || call.id;
  const now = Date.now();
  const prev = recentSends.get(dedupeKey);
  if (prev && now - prev < DEDUPE_MS) return 'The transcript was already emailed.';
  recentSends.set(dedupeKey, now);

  const lines = [`${company.name} website chat`];
  if (visitorName) lines.push(`Visitor: ${visitorName}`);
  if (visitorEmail) lines.push(`Email: ${visitorEmail}`);
  if (summary) lines.push('', `Summary: ${summary}`);
  if (transcript) lines.push('', transcript);

  const sent = await sendEmail({
    to,
    subject: `Chat transcript — ${company.name}`,
    text: lines.join('\n').trim(),
  });
  if (!sent.ok) return `Could not email the transcript: ${sent.error}`;
  return 'Emailed the transcript to the office.';
}

async function transcriptFrom(message: Record<string, unknown>): Promise<string> {
  const direct = findTranscript(message);
  if (direct) return direct;
  const chatId = str(asRecord(message.chat)?.id) || str(message.chatId);
  if (!chatId) return '';
  const key = serverEnv('VAPI_API_KEY')?.trim();
  if (!key) return '';
  const res = await fetch(`https://api.vapi.ai/chat/${encodeURIComponent(chatId)}`, {
    headers: { Authorization: `Bearer ${key}` },
  }).catch(() => null);
  if (!res?.ok) return '';
  const chat = await res.json().catch(() => null);
  return findTranscript(chat);
}

function findTranscript(root: unknown): string {
  const record = asRecord(root);
  if (!record) return '';
  const artifact = asRecord(record.artifact);
  if (typeof artifact?.transcript === 'string' && artifact.transcript.trim()) return artifact.transcript.trim();
  if (typeof record.transcript === 'string' && record.transcript.trim()) return record.transcript.trim();
  const formatted = formatMessages(record.messages) || formatMessages(artifact?.messages) || formatMessages(asRecord(record.chat)?.messages);
  return formatted;
}

function formatMessages(raw: unknown): string {
  if (!Array.isArray(raw)) return '';
  const lines: string[] = [];
  for (const item of raw) {
    const row = asRecord(item);
    if (!row) continue;
    const role = str(row.role).toLowerCase();
    const text = str(row.content) || str(row.message) || str(row.transcript);
    if (!text || role === 'system' || role === 'tool') continue;
    const who = role === 'user' ? 'Visitor' : role === 'assistant' || role === 'bot' ? 'Assistant' : role || 'Message';
    lines.push(`${who}: ${text}`);
  }
  return lines.join('\n');
}

function toolCalls(message: Record<string, unknown>): ToolCall[] {
  const list = Array.isArray(message.toolCallList) ? message.toolCallList : [];
  const out: ToolCall[] = [];
  for (const item of list) {
    const row = asRecord(item);
    const fn = asRecord(row?.function);
    const id = str(row?.id);
    const name = str(fn?.name);
    if (!id || !name) continue;
    out.push({ id, name, args: parseArgs(fn?.arguments) });
  }
  return out;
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

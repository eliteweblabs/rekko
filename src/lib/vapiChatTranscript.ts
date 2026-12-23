/**
 * Vapi calls this when the web-chat assistant uses send_chat_transcript.
 * The message goes to the install's primary email (Company → Primary email).
 */
import { getCompanyConfig } from './companyConfig';
import { sendEmail } from './outbound';
import { serverEnv } from './serverEnv';
import { VAPI_CHAT_TRANSCRIPT_TOOL, toolCalls, vapiChatToolHeaderOk } from './vapiChatTools';

const recentSends = new Map<string, number>();
const DEDUPE_MS = 10 * 60 * 1000;


export async function handleVapiChatWebhook(request: Request): Promise<Response> {
  if (!vapiChatToolHeaderOk(request.headers.get('x-reave-vapi'))) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const message = asRecord(asRecord(body)?.message) ?? asRecord(body);
  if (!message) return Response.json({ ok: true });

  const type = str(message.type);
  if (type === 'tool-calls') {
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

  if (type === 'chat.deleted' || type === 'session.deleted' || sessionCompleted(message)) {
    const company = await getCompanyConfig(request);
    const transcript = await transcriptFrom(message);
    await emailTranscript(
      company,
      { id: conversationId(message) || 'chat-end', name: VAPI_CHAT_TRANSCRIPT_TOOL, args: {} },
      transcript,
      message,
    );
  }

  return Response.json({ ok: true });
}

async function emailTranscript(
  company: Awaited<ReturnType<typeof getCompanyConfig>>,
  call: { id: string; name: string; args: Record<string, unknown> },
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

  const dedupeKey = conversationId(message) || call.id;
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
  if (!sent.ok) {
    recentSends.delete(dedupeKey);
    return `Could not email the transcript: ${sent.error}`;
  }
  return 'Emailed the transcript to the office.';
}

async function transcriptFrom(message: Record<string, unknown>): Promise<string> {
  const direct = findTranscript(message);
  if (direct) return direct;
  const chatId = str(asRecord(message.chat)?.id) || str(message.chatId);
  if (chatId) {
    const chat = await vapiGet(`/chat/${encodeURIComponent(chatId)}`);
    const fromChat = findTranscript(chat);
    if (fromChat) return fromChat;
  }
  const sessionId =
    str(asRecord(message.session)?.id) ||
    str(message.sessionId) ||
    str(asRecord(message.chat)?.sessionId);
  if (!sessionId) return '';
  const session = await vapiGet(`/session/${encodeURIComponent(sessionId)}`);
  return findTranscript(session);
}

async function vapiGet(path: string): Promise<unknown> {
  const key = serverEnv('VAPI_API_KEY')?.trim();
  if (!key) return null;
  const res = await fetch(`https://api.vapi.ai${path}`, {
    headers: { Authorization: `Bearer ${key}` },
  }).catch(() => null);
  if (!res?.ok) return null;
  return res.json().catch(() => null);
}

function findTranscript(root: unknown): string {
  const record = asRecord(root);
  if (!record) return '';
  const artifact = asRecord(record.artifact);
  if (typeof artifact?.transcript === 'string' && artifact.transcript.trim()) return artifact.transcript.trim();
  if (typeof record.transcript === 'string' && record.transcript.trim()) return record.transcript.trim();
  const formatted =
    formatMessages(record.messages) ||
    formatMessages(artifact?.messages) ||
    formatMessages(asRecord(record.chat)?.messages) ||
    formatMessages(asRecord(record.session)?.messages) ||
    formatMessages(record.output);
  return formatted;
}

function formatMessages(raw: unknown): string {
  if (!Array.isArray(raw)) return '';
  const lines: string[] = [];
  for (const item of raw) {
    const row = asRecord(item);
    if (!row) continue;
    const role = str(row.role).toLowerCase();
    const text = messageText(row);
    if (!text || role === 'system' || role === 'tool') continue;
    const who = role === 'user' ? 'Visitor' : role === 'assistant' || role === 'bot' ? 'Assistant' : role || 'Message';
    lines.push(`${who}: ${text}`);
  }
  return lines.join('\n');
}

function messageText(row: Record<string, unknown>): string {
  if (typeof row.content === 'string' && row.content.trim()) return row.content.trim();
  if (Array.isArray(row.content)) {
    const parts = row.content
      .map((part) => {
        if (typeof part === 'string') return part.trim();
        const rec = asRecord(part);
        return str(rec?.text) || str(rec?.content);
      })
      .filter(Boolean);
    if (parts.length) return parts.join(' ');
  }
  return str(row.message) || str(row.transcript);
}

function conversationId(message: Record<string, unknown>): string {
  return (
    str(asRecord(message.chat)?.id) ||
    str(message.chatId) ||
    str(asRecord(message.session)?.id) ||
    str(message.sessionId) ||
    str(asRecord(message.call)?.id)
  );
}

function sessionCompleted(message: Record<string, unknown>): boolean {
  if (str(message.type) !== 'session.updated') return false;
  return str(asRecord(message.session)?.status).toLowerCase() === 'completed';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

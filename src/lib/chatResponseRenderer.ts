import { isSafeLinkHref } from './safeLinkUrl';

/**
 * Parse structured button blocks embedded in assistant chat messages.
 *
 * Agents can append link buttons:
 * ```json
 * { "type": "button", "label": "Open project", "href": "https://…" }
 * ```
 *
 * And reply buttons, which send a short message back into the chat.
 * A choice that needs a typed value uses `input` and opens a field in that
 * button's place; Submit appears once the value is valid:
 * ```json
 * [
 *   { "type": "reply", "label": "rekko.studio/x7" },
 *   { "type": "reply", "label": "rekko.studio/trimble-x7" },
 *   { "type": "reply", "label": "A separate domain", "input": "domain", "placeholder": "yourdomain.com" }
 * ]
 * ```
 */

export type ChatButtonResponse = {
  type: 'button';
  label: string;
  href: string;
  variant?: 'primary' | 'secondary' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  target?: '_blank' | '_self';
};

export type ChatReplyVariant = 'primary' | 'secondary' | 'danger';

export type ChatReplyInputKind = 'text' | 'email' | 'domain' | 'url';

/** A reply that looks like a button, then opens an inline field. */
export type ChatReplyInput = {
  kind: ChatReplyInputKind;
  placeholder: string;
  submitLabel: string;
};

export type ChatReplyResponse = {
  type: 'reply';
  /** Visible label. */
  label: string;
  /** Message sent when tapped. Defaults to the label. `{value}` is replaced for input replies. */
  text: string;
  variant: ChatReplyVariant;
  /** When set, the control opens a field instead of sending on the first tap. */
  input?: ChatReplyInput;
  /** Optional extra detail, shown as a tooltip. Not sent. */
  hint?: string;
};

export type ChatActionResponse = {
  type: 'action';
  action: string;
  params?: Record<string, unknown>;
};

const MAX_CHAT_REPLIES = 6;
const MAX_REPLY_LABEL = 80;
const MAX_REPLY_TEXT = 240;

export type StructuredChatResponse = ChatButtonResponse | ChatActionResponse | Record<string, unknown>;

const JSON_BLOCK_RE = /```json\n?([\s\S]*?)\n?```/g;

export function extractStructuredResponses(text: string): StructuredChatResponse[] {
  const responses: StructuredChatResponse[] = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(JSON_BLOCK_RE.source, JSON_BLOCK_RE.flags);
  while ((match = re.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(match[1]) as StructuredChatResponse | StructuredChatResponse[];
      if (Array.isArray(parsed)) responses.push(...parsed);
      else responses.push(parsed);
    } catch {
      /* skip invalid JSON */
    }
  }
  return responses;
}

/** Reject javascript:/data: and other unsafe agent-supplied hrefs. */
export function sanitizeChatButtonHref(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || !isSafeLinkHref(trimmed)) return null;
  return trimmed;
}

export function isButtonResponse(data: unknown): data is ChatButtonResponse {
  if (!data || typeof data !== 'object') return false;
  const btn = data as ChatButtonResponse;
  return (
    btn.type === 'button' &&
    typeof btn.label === 'string' &&
    typeof btn.href === 'string' &&
    sanitizeChatButtonHref(btn.href) !== null
  );
}

export type ChatButtonNavKind = 'external' | 'admin' | 'portal';

const DEFAULT_CHAT_LINK_ORIGIN = 'https://reave.local';

/** Classify agent chat button hrefs for in-app vs portal navigation. */
export function classifyChatButtonHref(
  href: string,
  origin = DEFAULT_CHAT_LINK_ORIGIN,
): { kind: ChatButtonNavKind; url: URL | null } {
  const trimmed = href.trim();
  if (!trimmed) return { kind: 'external', url: null };
  try {
    const url = new URL(trimmed, origin);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/admin' || path.startsWith('/admin/')) return { kind: 'admin', url };
    if (path.startsWith('/c/')) return { kind: 'portal', url };
    return { kind: 'external', url };
  } catch {
    return { kind: 'external', url: null };
  }
}

declare global {
  interface Window {
    __reaveOpenDeepLink?: (url: string) => void;
  }
}

/** Installed admin PWA (Dock / home screen) — no browser back/forward chrome. */
export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Open http(s) links outside the admin PWA shell when possible. */
export function openExternalHref(href: string): boolean {
  if (typeof window === 'undefined') return false;
  const safe = sanitizeChatButtonHref(href);
  if (!safe) return false;
  try {
    const opened = window.open(safe, '_blank', 'noopener,noreferrer');
    return opened !== null;
  } catch {
    return false;
  }
}

/** Stamp a work deep-link so the project Back button can return to this chat. */
export function withChatReturnHref(
  href: string,
  chatId?: string | null,
  opts?: { fromFocus?: boolean },
): string {
  const id = chatId?.trim();
  if (!href || !id) return href;
  const { kind, url } = classifyChatButtonHref(href);
  if (kind !== 'admin' || !url) return href;
  const tab = url.searchParams.get('tab')?.toLowerCase();
  const slug = url.searchParams.get('slug')?.trim();
  if (tab !== 'work' || !slug) return href;
  url.searchParams.set('fromChat', id);
  if (opts?.fromFocus) url.searchParams.set('fromFocus', '1');
  else url.searchParams.delete('fromFocus');
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Read the chat return stamped onto a work URL (`fromChat`, `fromFocus`). */
export function parseWorkChatReturn(
  href: string,
  origin = DEFAULT_CHAT_LINK_ORIGIN,
): { chatId: string; fromFocus: boolean } | null {
  if (!href?.trim()) return null;
  try {
    const url = new URL(href, origin);
    const chatId = url.searchParams.get('fromChat')?.trim() || '';
    if (!chatId) return null;
    return { chatId, fromFocus: url.searchParams.get('fromFocus') === '1' };
  } catch {
    return null;
  }
}

/** Route structured chat buttons without breaking out of the admin PWA incorrectly. */
export function openChatButtonHref(href: string): boolean {
  if (typeof window === 'undefined') return false;
  const { kind, url } = classifyChatButtonHref(href, window.location.origin);
  if (!url) return false;

  if (kind === 'admin') {
    const deepLink = `${url.pathname}${url.search}${url.hash}`;
    if (window.__reaveOpenDeepLink) {
      window.__reaveOpenDeepLink(deepLink);
      return true;
    }
    window.location.assign(url.href);
    return true;
  }

  if (kind === 'portal') {
    // Admin PWA scope is /admin — portal lives at /c/:uid and must load in a full navigation.
    window.location.assign(url.href);
    return true;
  }

  openExternalHref(url.href);
  return true;
}

export function getButtonProps(response: ChatButtonResponse) {
  const href = sanitizeChatButtonHref(response.href) ?? '#';
  const { kind } = classifyChatButtonHref(href);
  const internal = kind === 'admin' || kind === 'portal';
  return {
    label: response.label,
    href,
    variant: response.variant || 'primary',
    size: response.size || 'md',
    target: response.target || (internal ? '_self' : '_blank'),
  } as const;
}

function cleanReplyField(value: string, max: number): string {
  return value
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function replyVariant(raw: unknown, label: string, index: number): ChatReplyVariant {
  if (raw === 'danger' || raw === 'secondary' || raw === 'primary') return raw;
  if (/^(no|nope|not yet|not now|cancel|never mind|none of these)\b/i.test(label)) return 'secondary';
  return index === 0 ? 'primary' : 'secondary';
}

function defaultReplyPlaceholder(kind: ChatReplyInputKind): string {
  if (kind === 'email') return 'you@email.com';
  if (kind === 'domain') return 'yourdomain.com';
  if (kind === 'url') return 'https://';
  return '';
}

function parseInputKind(raw: unknown): ChatReplyInputKind | null {
  if (raw === true) return 'text';
  if (raw === 'text' || raw === 'email' || raw === 'domain' || raw === 'url') return raw;
  if (!raw || typeof raw !== 'object') return null;
  const nested = raw as { kind?: unknown; type?: unknown };
  const kind = nested.kind ?? nested.type;
  if (kind === undefined) return 'text';
  return parseInputKind(kind);
}

function replyInputFrom(data: {
  input?: unknown;
  placeholder?: unknown;
  submit?: unknown;
}): ChatReplyInput | null {
  const kind = parseInputKind(data.input);
  if (!kind) return null;
  const nested =
    data.input && typeof data.input === 'object'
      ? (data.input as { placeholder?: unknown; submit?: unknown; submitLabel?: unknown })
      : null;
  const placeholderSource =
    typeof data.placeholder === 'string'
      ? data.placeholder
      : typeof nested?.placeholder === 'string'
        ? nested.placeholder
        : defaultReplyPlaceholder(kind);
  const submitSource =
    typeof data.submit === 'string'
      ? data.submit
      : typeof nested?.submit === 'string'
        ? nested.submit
        : typeof nested?.submitLabel === 'string'
          ? nested.submitLabel
          : 'Submit';
  return {
    kind,
    placeholder: cleanReplyField(placeholderSource, 40) || defaultReplyPlaceholder(kind),
    submitLabel: cleanReplyField(submitSource, 24) || 'Submit',
  };
}

function normalizeReply(
  data: {
    label?: unknown;
    text?: unknown;
    variant?: unknown;
    input?: unknown;
    placeholder?: unknown;
    submit?: unknown;
    hint?: unknown;
  },
  index: number,
): ChatReplyResponse | null {
  if (typeof data.label !== 'string') return null;
  const label = cleanReplyField(data.label, MAX_REPLY_LABEL);
  if (!label) return null;
  const textSource = typeof data.text === 'string' && data.text.trim() ? data.text : data.label;
  const text = cleanReplyField(textSource, MAX_REPLY_TEXT);
  if (!text) return null;
  const hint = typeof data.hint === 'string' ? cleanReplyField(data.hint, 140) : '';
  const input = replyInputFrom(data);
  return {
    type: 'reply',
    label,
    text,
    variant: replyVariant(data.variant, label, index),
    ...(input ? { input } : {}),
    ...(hint ? { hint } : {}),
  };
}

function pushReply(out: ChatReplyResponse[], seen: Set<string>, reply: ChatReplyResponse | null): void {
  if (!reply || out.length >= MAX_CHAT_REPLIES) return;
  const key = reply.input
    ? `input:${reply.input.kind}:${reply.label.toLowerCase()}`
    : reply.text.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  out.push(reply);
}

const CHOICE_LIST_RE =
  /(?:^|\n)((?:[ \t]*(?:[-*•]|\d+[.)])[ \t]+(?!\[[ xX]\])[^\n]+(?:\n|$)){2,4})\s*$/;

function choiceLead(line: string): { label: string; hint: string } | null {
  const body = line.replace(/^[ \t]*(?:[-*•]|\d+[.)])[ \t]+/, '').trim();
  if (/^\[[ xX]\]/.test(body)) return null;
  const plain = body.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
  const parts = plain.split(/\s+[—–]\s+|\s+-\s+/);
  const label = cleanReplyField(parts[0] ?? '', MAX_REPLY_LABEL);
  const hint = cleanReplyField(parts.slice(1).join(' — '), 140);
  if (!label || label.length > 48) return null;
  if (/[.!?]$/.test(label)) return null;
  return { label, hint };
}

/** A concrete host or path is a finished choice. "A separate domain" is not. */
function looksLikeConcreteChoice(label: string): boolean {
  return !/\s/.test(label) && /[./]/.test(label);
}

function inferredInput(label: string): ChatReplyInput | null {
  if (looksLikeConcreteChoice(label)) return null;
  if (/\b(e-?mail)\b/i.test(label)) {
    return { kind: 'email', placeholder: defaultReplyPlaceholder('email'), submitLabel: 'Submit' };
  }
  if (/\b(domain|website|web address)\b/i.test(label)) {
    return { kind: 'domain', placeholder: defaultReplyPlaceholder('domain'), submitLabel: 'Submit' };
  }
  if (/\b(url|link)\b/i.test(label)) {
    return { kind: 'url', placeholder: defaultReplyPlaceholder('url'), submitLabel: 'Submit' };
  }
  if (/^(other|something else|custom|none of these|a different\b|my own\b|type |enter )/i.test(label)) {
    return { kind: 'text', placeholder: '', submitLabel: 'Submit' };
  }
  return null;
}

function splitTrailingChoiceList(text: string): { prose: string; items: { label: string; hint: string }[] } | null {
  const match = text.match(CHOICE_LIST_RE);
  if (!match || match.index === undefined) return null;
  const lines = match[1].split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 4) return null;
  const items: { label: string; hint: string }[] = [];
  for (const line of lines) {
    const lead = choiceLead(line);
    if (!lead) return null;
    items.push(lead);
  }
  const prose = text.slice(0, match.index).trim();
  if (!prose.includes('?')) return null;
  return { prose, items };
}

/**
 * When the model asks a question and ends with a short menu, turn that menu
 * into reply buttons. A choice that still needs a value (a domain, an email,
 * "other") opens a field instead of sending on the first tap.
 */
export function inferChoiceReplies(text: string): { text: string; replies: ChatReplyResponse[] } | null {
  const split = splitTrailingChoiceList(text);
  if (!split) return null;
  const replies: ChatReplyResponse[] = [];
  const seen = new Set<string>();
  split.items.forEach((item, index) => {
    const input = inferredInput(item.label);
    pushReply(
      replies,
      seen,
      normalizeReply(
        {
          label: item.label,
          hint: item.hint,
          variant: 'secondary',
          ...(input ? { input: input.kind } : {}),
        },
        index,
      ),
    );
  });
  if (replies.length < 2) return null;
  return { text: split.prose, replies };
}

function stripChoiceListMatchingReplies(text: string, replies: ChatReplyResponse[]): string {
  const split = splitTrailingChoiceList(text);
  if (!split) return text;
  const labels = new Set(replies.map((reply) => reply.label.toLowerCase()));
  if (!split.items.every((item) => labels.has(item.label.toLowerCase()))) return text;
  return split.prose;
}

/** Value the owner typed into an input reply, ready to send. Null when it is not valid yet. */
export function replyMessageForInput(reply: ChatReplyResponse, raw: string): string | null {
  if (!reply.input) return null;
  const value = canonicalReplyInput(reply.input.kind, raw);
  if (!value || !isValidReplyInput(reply.input.kind, value)) return null;
  if (reply.text.includes('{value}')) return reply.text.replaceAll('{value}', value);
  return `${reply.label}: ${value}`;
}

export function canonicalReplyInput(kind: ChatReplyInputKind, raw: string): string {
  const value = raw.trim();
  if (kind === 'email') return value.toLowerCase();
  if (kind === 'domain') {
    return value
      .replace(/^https?:\/\//i, '')
      .replace(/\/.*$/, '')
      .replace(/\.$/, '')
      .toLowerCase();
  }
  return value;
}

export function isValidReplyInput(kind: ChatReplyInputKind, raw: string): boolean {
  const value = canonicalReplyInput(kind, raw);
  if (!value || value.length > 200) return false;
  if (kind === 'text') return true;
  if (kind === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (kind === 'domain') {
    return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(value);
  }
  if (/^https?:\/\/\S+$/i.test(value)) return true;
  return isValidReplyInput('domain', value);
}

/** Pull tap-to-reply choices out of structured blocks. Link buttons are ignored. */
export function collectChatReplies(structured: StructuredChatResponse[]): ChatReplyResponse[] {
  const out: ChatReplyResponse[] = [];
  const seen = new Set<string>();
  for (const item of structured) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as {
      type?: unknown;
      label?: unknown;
      text?: unknown;
      variant?: unknown;
      options?: unknown;
    };
    if (rec.type === 'reply') {
      pushReply(out, seen, normalizeReply(rec, out.length));
      continue;
    }
    if (rec.type !== 'replies' || !Array.isArray(rec.options)) continue;
    for (const opt of rec.options) {
      if (out.length >= MAX_CHAT_REPLIES) break;
      if (typeof opt === 'string') {
        pushReply(out, seen, normalizeReply({ label: opt }, out.length));
        continue;
      }
      if (!opt || typeof opt !== 'object') continue;
      const choice = opt as {
        label?: unknown;
        text?: unknown;
        variant?: unknown;
        input?: unknown;
        placeholder?: unknown;
        submit?: unknown;
        hint?: unknown;
      };
      const label = typeof choice.label === 'string' ? choice.label : typeof choice.text === 'string' ? choice.text : '';
      pushReply(out, seen, normalizeReply({ ...choice, label }, out.length));
    }
  }
  return out;
}

export function stripStructuredJsonBlocks(text: string): string {
  return text.replace(JSON_BLOCK_RE, '').trim();
}

/** Helper for agents formatting a button block in plain text responses. */
export function renderButton(
  label: string,
  href: string,
  variant: ChatButtonResponse['variant'] = 'primary',
): string {
  return `\`\`\`json\n${JSON.stringify({ type: 'button', label, href, variant })}\n\`\`\``;
}

/** True when a structured button just re-opens admin chat — useless inside chat. */
export function isRedundantInChatButton(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed) return false;

  try {
    const url = new URL(trimmed, 'https://reave.local');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path !== '/admin') return false;

    const tab = url.searchParams.get('tab')?.toLowerCase();
    if (tab === 'chats' || tab === 'chat' || tab === '__chat__') return true;
    if (url.searchParams.has('chat')) return true;
    return false;
  } catch {
    return /\/admin\b.*(?:tab=chats?\b|[?&]chat=)/i.test(trimmed);
  }
}

export function parseAssistantChatButtons(text: string): {
  text: string;
  buttons: ChatButtonResponse[];
  replies: ChatReplyResponse[];
} {
  const structured = extractStructuredResponses(text);
  const buttons = structured.filter(
    (item): item is ChatButtonResponse =>
      isButtonResponse(item) && !isRedundantInChatButton(item.href),
  );
  const stripped = stripStructuredJsonBlocks(text);
  const replies = collectChatReplies(structured);
  if (replies.length > 0) {
    return { text: stripChoiceListMatchingReplies(stripped, replies), buttons, replies };
  }
  const inferred = inferChoiceReplies(stripped);
  if (inferred) return { text: inferred.text, buttons, replies: inferred.replies };
  return { text: stripped, buttons, replies };
}

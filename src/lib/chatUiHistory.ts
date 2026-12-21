import type { ChatMessage } from './chatTypes';
import { CHAT_UI_MESSAGE_CAP, CHAT_UI_MESSAGE_WINDOW } from './chatTypes';

export type ChatUiHistoryPage = {
  messages: ChatMessage[];
  messages_total: number;
  /** Older messages exist before this page. */
  messages_truncated: boolean;
  /** Newer messages exist after this page. */
  messages_newer: boolean;
  /** Index of the first returned message in the full thread. */
  messages_offset: number;
};

function clampPageLimit(raw: number | null | undefined): number {
  const n = raw == null || !Number.isFinite(raw) ? CHAT_UI_MESSAGE_CAP : Math.floor(raw);
  return Math.min(CHAT_UI_MESSAGE_WINDOW, Math.max(1, n));
}

/**
 * Slice a thread for the chat UI. Default GET stays capped; `before` / `after`
 * page older or newer turns so the browser never has to hold the whole thread.
 */
export function pageChatMessagesForUi(
  messages: ChatMessage[],
  opts: {
    full?: boolean;
    beforeId?: string | null;
    afterId?: string | null;
    limit?: number | null;
    capLatest?: boolean;
  } = {},
): ChatUiHistoryPage {
  const total = messages.length;

  if (opts.full) {
    return {
      messages,
      messages_total: total,
      messages_truncated: false,
      messages_newer: false,
      messages_offset: 0,
    };
  }

  const limit = clampPageLimit(opts.limit);
  const beforeId = opts.beforeId?.trim() || '';
  const afterId = opts.afterId?.trim() || '';

  if (beforeId) {
    const idx = messages.findIndex((m) => m.id === beforeId);
    const end = idx < 0 ? 0 : idx;
    const start = Math.max(0, end - limit);
    return {
      messages: messages.slice(start, end),
      messages_total: total,
      messages_truncated: start > 0,
      messages_newer: end < total,
      messages_offset: start,
    };
  }

  if (afterId) {
    const idx = messages.findIndex((m) => m.id === afterId);
    const start = idx < 0 ? total : idx + 1;
    const end = Math.min(total, start + limit);
    return {
      messages: messages.slice(start, end),
      messages_total: total,
      messages_truncated: start > 0,
      messages_newer: end < total,
      messages_offset: start,
    };
  }

  if (opts.capLatest && total > CHAT_UI_MESSAGE_CAP) {
    const start = total - CHAT_UI_MESSAGE_CAP;
    return {
      messages: messages.slice(start),
      messages_total: total,
      messages_truncated: true,
      messages_newer: false,
      messages_offset: start,
    };
  }

  return {
    messages,
    messages_total: total,
    messages_truncated: false,
    messages_newer: false,
    messages_offset: 0,
  };
}

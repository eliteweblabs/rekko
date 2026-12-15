import { useMemo } from 'react';
import {
  parseAssistantChatButtons,
  type ChatButtonResponse,
  type ChatReplyResponse,
} from '../lib/chatResponseRenderer';

export type UseChatRendererResult = {
  text: string;
  buttons: ChatButtonResponse[];
  replies: ChatReplyResponse[];
  hasStructured: boolean;
};

export type UseChatRendererOptions = {
  /** Skip JSON button extraction (use while SSE text is still streaming). */
  skipStructured?: boolean;
};

/** Parse assistant message text and extract optional structured button blocks. */
export function useChatRenderer(
  content: string,
  options?: UseChatRendererOptions,
): UseChatRendererResult {
  const skipStructured = options?.skipStructured ?? false;
  return useMemo(() => {
    if (skipStructured) {
      return { text: content, buttons: [], replies: [], hasStructured: false };
    }
    const { text, buttons, replies } = parseAssistantChatButtons(content);
    return {
      text,
      buttons,
      replies,
      hasStructured: buttons.length > 0 || replies.length > 0,
    };
  }, [content, skipStructured]);
}

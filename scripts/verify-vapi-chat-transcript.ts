/**
 * Vapi web-chat transcript Function tool helpers.
 *   node --experimental-strip-types scripts/verify-vapi-chat-transcript.ts
 */
import assert from 'node:assert/strict';
import {
  VAPI_CHAT_TRANSCRIPT_TOOL,
  applyChatToolPrompt,
  findTranscriptToolId,
  mergeChatTranscriptTool,
  mergeChatTranscriptToolIds,
  toolCalls,
  vapiChatServerMessages,
} from '../src/lib/vapiChatTools.ts';

process.env.VAPI_API_KEY = process.env.VAPI_API_KEY || 'test-vapi-key';
process.env.PUBLIC_SITE_DOMAIN = process.env.PUBLIC_SITE_DOMAIN || 'levineslaw.com';

const prompt = applyChatToolPrompt('You are the assistant.', true);
assert.match(prompt, /send_chat_transcript/);
assert.match(prompt, /Ending chat/);
assert.equal(applyChatToolPrompt(prompt, false), 'You are the assistant.');

const tools = mergeChatTranscriptTool([{ type: 'function', function: { name: 'other' } }], true);
assert.ok(tools);
assert.equal(tools?.some((tool) => (tool as { function?: { name?: string } }).function?.name === VAPI_CHAT_TRANSCRIPT_TOOL), true);
assert.equal(
  (tools?.find((tool) => (tool as { function?: { name?: string } }).function?.name === VAPI_CHAT_TRANSCRIPT_TOOL) as { type?: string })
    ?.type,
  'function',
);

assert.deepEqual(mergeChatTranscriptToolIds(['keep-me', 'tool-1'], 'tool-1', true), ['keep-me', 'tool-1']);
assert.deepEqual(mergeChatTranscriptToolIds(['keep-me', 'tool-1'], 'tool-1', false), ['keep-me']);
assert.equal(
  findTranscriptToolId([{ id: 'abc', type: 'function', function: { name: VAPI_CHAT_TRANSCRIPT_TOOL } }]),
  'abc',
);

const messages = vapiChatServerMessages(['status-update'], true);
assert.equal(messages.includes('tool-calls'), true);
assert.equal(messages.includes('chat.deleted'), true);
assert.equal(messages.includes('session.deleted'), true);

assert.deepEqual(
  toolCalls({
    toolCallList: [{ id: 'call_1', function: { name: VAPI_CHAT_TRANSCRIPT_TOOL, arguments: { summary: 'Need help' } } }],
  }),
  [{ id: 'call_1', name: VAPI_CHAT_TRANSCRIPT_TOOL, args: { summary: 'Need help' } }],
);

assert.deepEqual(
  toolCalls({
    toolWithToolCallList: [
      {
        type: 'function',
        function: { name: VAPI_CHAT_TRANSCRIPT_TOOL },
        toolCall: { id: 'call_2', function: { name: VAPI_CHAT_TRANSCRIPT_TOOL, arguments: '{"summary":"Foreclosure"}' } },
      },
    ],
  }),
  [{ id: 'call_2', name: VAPI_CHAT_TRANSCRIPT_TOOL, args: { summary: 'Foreclosure' } }],
);

console.log('verify-vapi-chat-transcript: ok');

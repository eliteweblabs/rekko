/**
 * Chat → project deep-link return stamps. Run with:
 *   node --import ./scripts/ts-extensionless-resolve.mjs --experimental-strip-types scripts/verify-chat-button-nav.ts
 */
import assert from 'node:assert/strict';
import {
  classifyChatButtonHref,
  parseAssistantChatButtons,
  parseWorkChatReturn,
  withChatReturnHref,
} from '../src/lib/chatResponseRenderer.ts';

const results: string[] = [];
let failures = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    results.push(`ok  ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`FAIL  ${name}: ${err instanceof Error ? err.message : err}`);
  }
}

test('stamps fromChat on admin work links', () => {
  const href = withChatReturnHref('/admin/?tab=work&slug=acme-site', 'chat_123');
  assert.equal(href, '/admin/?tab=work&slug=acme-site&fromChat=chat_123');
  assert.deepEqual(parseWorkChatReturn(href), { chatId: 'chat_123', fromFocus: false });
});

test('stamps fromFocus when opening work from the focus skin', () => {
  const href = withChatReturnHref('/admin/?tab=work&slug=acme-site', 'chat_123', { fromFocus: true });
  assert.ok(href.includes('fromChat=chat_123'));
  assert.ok(href.includes('fromFocus=1'));
  assert.deepEqual(parseWorkChatReturn(href), { chatId: 'chat_123', fromFocus: true });
});

test('leaves email and non-work admin links alone', () => {
  assert.equal(
    withChatReturnHref('/admin/?tab=email&email=abc', 'chat_123'),
    '/admin/?tab=email&email=abc',
  );
  assert.equal(withChatReturnHref('https://example.com/x', 'chat_123'), 'https://example.com/x');
});

test('no-ops without a chat id', () => {
  assert.equal(withChatReturnHref('/admin/?tab=work&slug=acme-site', ''), '/admin/?tab=work&slug=acme-site');
  assert.equal(parseWorkChatReturn('/admin/?tab=work&slug=acme-site'), null);
});

test('classifies vendor links as external', () => {
  assert.equal(classifyChatButtonHref('https://porkbun.com/account/login').kind, 'external');
  assert.equal(classifyChatButtonHref('/admin/?tab=email').kind, 'admin');
  assert.equal(classifyChatButtonHref('/c/abc-123').kind, 'portal');
});

test('parses reply buttons and hides the json fence', () => {
  const parsed = parseAssistantChatButtons(
    [
      'Delete the Acme site?',
      '```json',
      JSON.stringify([
        { type: 'reply', label: 'Yes, delete it', variant: 'danger' },
        { type: 'reply', label: 'No', variant: 'secondary' },
      ]),
      '```',
    ].join('\n'),
  );
  assert.equal(parsed.text, 'Delete the Acme site?');
  assert.deepEqual(
    parsed.replies.map((reply) => reply.label),
    ['Yes, delete it', 'No'],
  );
  assert.equal(parsed.replies[0]?.variant, 'danger');
  assert.equal(parsed.replies[0]?.text, 'Yes, delete it');
  assert.equal(parsed.replies[1]?.variant, 'secondary');
  assert.equal(parsed.buttons.length, 0);
});

test('reply text can differ from the label, and picks share a fence with links', () => {
  const parsed = parseAssistantChatButtons(
    [
      'Which client?',
      '```json',
      JSON.stringify([
        { type: 'reply', label: 'Acme Co', text: 'Acme Co' },
        { type: 'reply', label: 'Use Beacon', text: 'Beacon Hill' },
        { type: 'button', label: 'Open work', href: '/admin/?tab=work' },
      ]),
      '```',
    ].join('\n'),
  );
  assert.equal(parsed.replies[0]?.variant, 'primary');
  assert.equal(parsed.replies[1]?.text, 'Beacon Hill');
  assert.equal(parsed.replies[1]?.variant, 'secondary');
  assert.equal(parsed.buttons.length, 1);
  assert.equal(parsed.buttons[0]?.href, '/admin/?tab=work');
});

test('accepts a replies wrapper, caps the list, and drops empties', () => {
  const parsed = parseAssistantChatButtons(
    '```json\n' +
      JSON.stringify({
        type: 'replies',
        options: ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', '  ', { label: 'One' }],
      }) +
      '\n```',
  );
  assert.deepEqual(
    parsed.replies.map((reply) => reply.label),
    ['One', 'Two', 'Three', 'Four', 'Five', 'Six'],
  );
  assert.equal(parsed.replies[0]?.variant, 'primary');
  assert.equal(parsed.replies[5]?.variant, 'secondary');
});

for (const line of results) console.log(line);
if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log(`\n${results.length} passed`);

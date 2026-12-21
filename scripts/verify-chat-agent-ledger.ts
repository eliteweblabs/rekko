/**
 * Tool ledger + history digest helpers for admin chat memory.
 *   npx tsx scripts/verify-chat-agent-ledger.ts
 */
import assert from 'node:assert/strict';
import {
  formatPriorTurnToolLedger,
  stripEchoedToolLedger,
  summarizeToolResultForLedger,
  toolRunLooksOk,
} from '../src/lib/chatAgentLedger.ts';
assert.equal(
  formatPriorTurnToolLedger([
    { name: 'generate_image', ok: true, hint: '4 images', ms: 1200 },
  ]),
  '<internal_tool_memory>\n[Tools already run in this assistant turn: generate_image: ok (4 images) 1200ms]\n</internal_tool_memory>',
);

const genOk = summarizeToolResultForLedger(
  'generate_image',
  JSON.stringify({ ok: true, count: 2, images: [{ url: 'x' }, { url: 'y' }] }),
);
assert.equal(genOk, '2 images');

assert.equal(
  summarizeToolResultForLedger(
    'playwright_audit',
    JSON.stringify({
      url: 'https://capcofire.com/trimble-x7',
      desktop: { url: 'https://capcofire.com/trimble-x7' },
    }),
  ),
  undefined,
);

assert.equal(toolRunLooksOk(JSON.stringify({ error: 'nope' })), false);
assert.equal(toolRunLooksOk(JSON.stringify({ ok: true })), true);

assert.equal(
  stripEchoedToolLedger(
    '[Tools already run in this assistant turn: generate_image: ok (4 images) 1200ms]\n\nHere are the logos.',
  ),
  'Here are the logos.',
);
assert.equal(
  stripEchoedToolLedger(
    '[Tools already run in this Assistant turn: send_email: ok ({"success":true,"body":"Hi\\n\\nThere"}) 213ms]\n\n✅ **Email sent** to cs@example.com.',
  ),
  '✅ **Email sent** to cs@example.com.',
);
assert.equal(
  stripEchoedToolLedger(
    '<internal_tool_memory>\n[Tools already run in this assistant turn: read_github_file: ok 198ms]\n</internal_tool_memory>\n\nThe headline is updated.',
  ),
  'The headline is updated.',
);
assert.equal(
  stripEchoedToolLedger(
    '[Tools already run in this assistant turn: playwright_audit: ok ({"url":"https://capcofire.com/trimble-x7"',
  ),
  '',
);
assert.equal(stripEchoedToolLedger('Plain reply with no ledger.'), 'Plain reply with no ledger.');
assert.equal(
  stripEchoedToolLedger('[Tools already run in this assistant turn: send_email: ok]'),
  '',
);

console.log('verify-chat-agent-ledger: ok');

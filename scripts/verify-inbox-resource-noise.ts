/**
 * Inbox console noise: remote email fonts and sender icons that 404.
 * Run: node --import ./scripts/ts-extensionless-resolve.mjs --experimental-strip-types scripts/verify-inbox-resource-noise.ts
 */
import assert from 'node:assert/strict';
import { sanitizeEmailHtml } from '../src/lib/sanitizeEmailHtml.ts';
import { senderFaviconUrl } from '../src/lib/notificationFormat.ts';

const fedex = sanitizeEmailHtml(
  `<style>
    @font-face { font-family: 'FedEx Sans'; src: url(https://www.fedex.com/fonts/FedExSans_W-Light.woff2) format('woff2'); }
    @font-face { font-family: Local; src: url(data:font/woff2;base64,QQ==) format('woff2'); }
    @import url("https://www.fedex.com/fonts/fedex.css");
    body { color: #111; }
  </style><p style="font-family: FedEx Sans, Arial, sans-serif">Package</p>`,
);

assert.doesNotMatch(fedex, /fedex\.com/);
assert.match(fedex, /data:font\/woff2/);
assert.match(fedex, /color:\s*#111/);
assert.match(fedex, /Package/);

assert.equal(
  senderFaviconUrl('Amazon <shipment-tracking@amazon.com>'),
  '/api/brand-icon?domain=amazon.com&sz=64',
);
assert.equal(
  senderFaviconUrl('FedEx <tracking@message.fedex.com>'),
  'https://cdn.jsdelivr.net/npm/simple-icons@v16/icons/fedex.svg',
);
assert.equal(
  senderFaviconUrl('Jira <noreply@po.atlassian.net>'),
  'https://cdn.jsdelivr.net/npm/simple-icons@v16/icons/atlassian.svg',
);
assert.equal(
  senderFaviconUrl('Site <hello@mgrestaurantmanagement.com>'),
  '/api/brand-icon?domain=mgrestaurantmanagement.com&sz=64',
);
assert.equal(senderFaviconUrl('Person <me@gmail.com>'), null);

console.log('verify-inbox-resource-noise: ok');

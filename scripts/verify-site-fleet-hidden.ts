/**
 * Guard: Sites fleet hidden — dashboard tile filter.
 * Run: node --import ./scripts/ts-extensionless-resolve.mjs --experimental-strip-types scripts/verify-site-fleet-hidden.ts
 */
import assert from 'node:assert/strict';
import { mergeDashboardSiteCards } from '../src/lib/analyticsSiteMerge.ts';
import {
  filterHiddenDashboardSiteCards,
  isSiteFleetHidden,
  normalizeSiteFleetHiddenSiteId,
} from '../src/lib/siteFleetHidden.ts';

assert.equal(normalizeSiteFleetHiddenSiteId('https://www.example.com/'), 'example.com');

const hidden = {
  updatedAt: Date.now(),
  sites: {
    'example.com': { siteId: 'example.com', hiddenAt: Date.now() },
  },
};

assert.equal(isSiteFleetHidden(hidden, 'example.com'), true);
assert.equal(isSiteFleetHidden(hidden, 'reave.app'), false);

const row = {
  siteId: 'wired.com',
  label: 'wired.com',
  kind: 'agency' as const,
  registered: true,
  visitors: 1,
  pageviews: 1,
  realtimeVisitors: 0,
  change: null,
  dashboardUrl: null,
};

const merged = mergeDashboardSiteCards(
  [],
  [row, { ...row, siteId: 'example.com', label: 'example.com' }],
  { hiddenSiteIds: ['example.com'] },
);
assert.equal(merged.length, 1);
assert.equal(merged[0]?.siteId, 'wired.com');

const ghosts = mergeDashboardSiteCards([], [], {
  siteHealthSites: { 'ghost.com': { grade: 'B' }, 'example.com': { grade: 'C' } },
  hiddenSiteIds: ['example.com'],
});
assert.equal(ghosts.length, 1);
assert.equal(ghosts[0]?.siteId, 'ghost.com');

const cards = filterHiddenDashboardSiteCards(
  [
    { siteId: 'a.com', label: 'A', monitor: null, analytics: null },
    { siteId: 'b.com', label: 'B', monitor: null, analytics: null },
  ],
  ['b.com'],
);
assert.equal(cards.length, 1);
assert.equal(cards[0]?.siteId, 'a.com');

console.log('verify-site-fleet-hidden: ok');
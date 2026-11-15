/**
 * Guard: dashboard fleet hidden filter.
 * Run: node --import ./scripts/ts-extensionless-resolve.mjs --experimental-strip-types scripts/verify-site-fleet-hidden.ts
 */
import assert from 'node:assert/strict';
import {
  filterDashboardSiteCardsHidden,
  isSiteFleetHidden,
  normalizeSiteFleetHiddenSiteId,
} from '../src/lib/siteFleetHidden.ts';
import type { DashboardSiteCard } from '../src/lib/analyticsSiteMerge.ts';

assert.equal(normalizeSiteFleetHiddenSiteId('https://www.example.com/'), 'example.com');

const hidden = {
  updatedAt: Date.now(),
  sites: {
    'example.com': { siteId: 'example.com', hiddenAt: Date.now() },
  },
};

assert.equal(isSiteFleetHidden(hidden, 'example.com'), true);
assert.equal(isSiteFleetHidden(hidden, 'reave.app'), false);

const cards: DashboardSiteCard[] = [
  { siteId: 'example.com', label: 'Example', monitor: null, analytics: null },
  { siteId: 'reave.app', label: 'Reave', monitor: null, analytics: null },
];

const filtered = filterDashboardSiteCardsHidden(cards, hidden);
assert.equal(filtered.length, 1);
assert.equal(filtered[0]?.siteId, 'reave.app');

console.log('verify-site-fleet-hidden: ok');
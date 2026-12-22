/**
 * Email Lab natural-language search — "sort by hits" and related commands.
 * Run: npx tsx scripts/verify-email-rule-search.ts
 */
import assert from 'node:assert/strict';
import {
  compareRulesForEmailSearch,
  emailRuleSearchHint,
  needsEmailRuleInterpretation,
  parseEmailRuleSearch,
} from '../public/admin/rule-search.js';
import {
  applyEmailRuleSearchPlan,
  sanitizeEmailRuleSearchPlan,
} from '../src/lib/emailRuleSearch.ts';

const sortHits = parseEmailRuleSearch('Sort by hits');
assert.equal(sortHits.active, true);
assert.equal(sortHits.sort, 'hits-desc');
assert.equal(sortHits.text, '');
assert.equal(sortHits.pending, false);
assert.match(sortHits.summary, /most hits/i);

assert.equal(parseEmailRuleSearch('most hits').sort, 'hits-desc');
assert.equal(parseEmailRuleSearch('order by hits').sort, 'hits-desc');
assert.equal(parseEmailRuleSearch('hits').sort, 'hits-desc');
assert.equal(parseEmailRuleSearch('sort by hit count').sort, 'hits-desc');
assert.equal(parseEmailRuleSearch('fewest hits').sort, 'hits-asc');
assert.equal(parseEmailRuleSearch('sort by least hits').sort, 'hits-asc');

const pending = parseEmailRuleSearch('sort by');
assert.equal(pending.pending, true);
assert.equal(pending.text, '');
assert.equal(pending.active, false);

const typing = parseEmailRuleSearch('s');
assert.equal(typing.pending, false);
assert.equal(typing.active, false);
assert.equal(typing.text, 's');

const phrase = parseEmailRuleSearch('verification code');
assert.equal(phrase.active, false);
assert.equal(phrase.text, 'verification code');
assert.equal(phrase.sort, 'priority');

const unused = parseEmailRuleSearch('unused');
assert.equal(unused.unused, true);
assert.equal(unused.text, '');

assert.equal(parseEmailRuleSearch('0 hits').unused, true);
assert.equal(parseEmailRuleSearch('never matched').unused, true);

const combo = parseEmailRuleSearch('delete rules sort by hits');
assert.equal(combo.sort, 'hits-desc');
assert.equal(combo.process, 'delete');
assert.equal(combo.text, '');

const scoped = parseEmailRuleSearch('universal unused');
assert.equal(scoped.scope, 'universal');
assert.equal(scoped.unused, true);

const mixed = parseEmailRuleSearch('verification sort by hits');
assert.equal(mixed.sort, 'hits-desc');
assert.equal(mixed.text, 'verification');

const bareDelete = parseEmailRuleSearch('delete');
assert.equal(bareDelete.active, false);
assert.equal(bareDelete.text, 'delete');

assert.equal(parseEmailRuleSearch('recently matched').sort, 'last-matched');
assert.equal(parseEmailRuleSearch('newest first').sort, 'created-desc');
assert.equal(parseEmailRuleSearch('sort by name').sort, 'name-asc');
assert.equal(parseEmailRuleSearch('sort by priority').priority, true);

const createdDate = parseEmailRuleSearch('sort by created date');
assert.equal(createdDate.sort, 'created-desc');
assert.equal(createdDate.text, '');
assert.equal(createdDate.active, true);
assert.equal(needsEmailRuleInterpretation('sort by created date', createdDate), false);
assert.equal(needsEmailRuleInterpretation('which rules never matched?'), true);
assert.equal(needsEmailRuleInterpretation('verification code'), false);

const rules = [
  { id: 'a', title: 'Low', hitCount: 2, sortOrder: 0, lastMatchedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'b', title: 'High', hitCount: 70, sortOrder: 1, lastMatchedAt: '2026-06-01T00:00:00.000Z', createdAt: '2026-03-01T00:00:00.000Z' },
  { id: 'c', title: 'Mid', hitCount: 43, sortOrder: 2, lastMatchedAt: null, createdAt: '2026-02-01T00:00:00.000Z' },
];

assert.deepEqual(
  [...rules].sort((a, b) => compareRulesForEmailSearch(a, b, 'hits-desc')).map((r) => r.id),
  ['b', 'c', 'a'],
);
assert.deepEqual(
  [...rules].sort((a, b) => compareRulesForEmailSearch(a, b, 'hits-asc')).map((r) => r.id),
  ['a', 'c', 'b'],
);
assert.deepEqual(
  [...rules].sort((a, b) => compareRulesForEmailSearch(a, b, 'priority')).map((r) => r.id),
  ['a', 'b', 'c'],
);
assert.deepEqual(
  [...rules].sort((a, b) => compareRulesForEmailSearch(a, b, 'last-matched')).map((r) => r.id),
  ['b', 'a', 'c'],
);

assert.equal(emailRuleSearchHint(parseEmailRuleSearch('')), 'Ask anything — try “which rules never matched?”');
assert.match(emailRuleSearchHint(sortHits), /most hits/i);

const plan = sanitizeEmailRuleSearchPlan({
  summary: 'Unused delete rules',
  unused: true,
  process: 'delete',
  sort: 'hits-desc',
  minHits: 'nope',
  ids: ['b', 'missing', 'a'],
});
assert.equal(plan.unused, true);
assert.equal(plan.process, 'delete');
assert.equal(plan.sort, 'hits-desc');
assert.equal(plan.minHits, null);
assert.deepEqual(plan.ids, ['b', 'missing', 'a']);

const catalog = [
  { id: 'a', title: 'Low delete', status: 'DELETE', scope: 'personal' as const, hitCount: 2, sortOrder: 0, enabled: true, notify: false, matchMode: 'any' as const, phrases: ['sale'], fields: ['subject' as const], createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'b', title: 'High keep', status: 'CUSTOM', scope: 'universal' as const, hitCount: 70, sortOrder: 1, enabled: true, notify: false, matchMode: 'any' as const, phrases: ['otp'], fields: ['body' as const], createdAt: '2026-03-01T00:00:00.000Z' },
  { id: 'c', title: 'Unused delete', status: 'DELETE', scope: 'personal' as const, hitCount: 0, sortOrder: 2, enabled: true, notify: false, matchMode: 'any' as const, phrases: ['promo'], fields: ['body' as const], createdAt: '2026-02-01T00:00:00.000Z' },
];

assert.deepEqual(
  applyEmailRuleSearchPlan(catalog, sanitizeEmailRuleSearchPlan({ unused: true, process: 'delete' })).map((r) => r.id),
  ['c'],
);
assert.deepEqual(
  applyEmailRuleSearchPlan(catalog, sanitizeEmailRuleSearchPlan({ ids: ['b', 'a'] })).map((r) => r.id),
  ['b', 'a'],
);
assert.deepEqual(
  applyEmailRuleSearchPlan(
    catalog,
    sanitizeEmailRuleSearchPlan({ sort: 'created-desc', ids: ['a', 'b', 'c'] }),
  ).map((r) => r.id),
  ['b', 'c', 'a'],
);
assert.deepEqual(
  applyEmailRuleSearchPlan(catalog, sanitizeEmailRuleSearchPlan({ minHits: 10, sort: 'hits-desc' })).map((r) => r.id),
  ['b'],
);

console.log('verify-email-rule-search: ok');

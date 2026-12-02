/**
 * Guard: URL-hosted NFC digital cards — query parse/serialize + link resolvers.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildUrlCardAbsoluteUrl,
  buildUrlCardLinks,
  buildUrlCardPath,
  estimateNdefUriBytes,
  resolveCashAppUrl,
  resolveInstagramUrl,
  resolveVenmoUrl,
  urlCardDisplayName,
  urlCardFieldsFromSearchParams,
  urlCardHasIdentity,
  urlCardSearchParamsFromFields,
} from '../src/lib/urlCard.ts';

const fields = urlCardFieldsFromSearchParams(
  new URLSearchParams(
    'fname=Thomas&lname=Rekko&phone=5035550100&ig=thomasrekko&venmo=thomas&cashapp=$rekko&web=rekko.studio',
  ),
);

assert.equal(fields.fname, 'Thomas');
assert.equal(fields.lname, 'Rekko');
assert.equal(urlCardDisplayName(fields), 'Thomas Rekko');
assert.equal(urlCardHasIdentity(fields), true);
assert.equal(resolveInstagramUrl(fields.ig), 'https://instagram.com/thomasrekko');
assert.equal(resolveVenmoUrl(fields.venmo), 'https://venmo.com/u/thomas');
assert.equal(resolveCashAppUrl(fields.cashapp), 'https://cash.app/$rekko');

const links = buildUrlCardLinks(fields);
assert.ok(links.some((l) => l.id === 'call' && l.href === 'tel:5035550100'));
assert.ok(links.some((l) => l.id === 'ig'));
assert.ok(links.some((l) => l.id === 'venmo'));
assert.ok(links.some((l) => l.id === 'cashapp'));
assert.ok(links.some((l) => l.id === 'web' && l.href === 'https://rekko.studio'));

const path = buildUrlCardPath(fields);
assert.match(path, /^\/cards\?/);
assert.match(path, /fname=Thomas/);
assert.match(path, /ig=thomasrekko/);

const absolute = buildUrlCardAbsoluteUrl('https://rekko.studio', fields);
assert.equal(absolute.startsWith('https://rekko.studio/cards?'), true);
assert.ok(estimateNdefUriBytes(absolute) > 40);

const roundTrip = urlCardFieldsFromSearchParams(urlCardSearchParamsFromFields(fields));
assert.equal(roundTrip.fname, 'Thomas');
assert.equal(roundTrip.ig, 'thomasrekko');

assert.equal(
  urlCardHasIdentity(urlCardFieldsFromSearchParams(new URLSearchParams())),
  false,
);

// Friendly aliases
const aliased = urlCardFieldsFromSearchParams(
  new URLSearchParams('first=Ada&last=Lovelace&instagram=ada&linkedin=in/ada&twitter=ada'),
);
assert.equal(aliased.fname, 'Ada');
assert.equal(aliased.lname, 'Lovelace');
assert.equal(aliased.ig, 'ada');
assert.equal(aliased.li, 'in/ada');
assert.equal(aliased.x, 'ada');

const page = readFileSync(new URL('../src/pages/cards.astro', import.meta.url), 'utf8');
assert.match(page, /urlCardFieldsFromSearchParams/);
assert.match(page, /initUrlCardBuilder/);
assert.match(page, /NFC digital cards/);

const client = readFileSync(new URL('../src/client/urlCardBuilder.ts', import.meta.url), 'utf8');
assert.match(client, /NDEFWriter/);
assert.match(client, /buildUrlCardAbsoluteUrl/);

console.log('ok — url card parse, links, NFC builder wiring');

/**
 * Natural-language Email Lab search.
 * "Sort by hits" is a command, not a substring filter.
 */

const FILLER = new Set([
  'a',
  'all',
  'an',
  'and',
  'by',
  'find',
  'just',
  'list',
  'me',
  'only',
  'please',
  'rule',
  'rules',
  'show',
  'the',
  'them',
  'these',
  'those',
  'with',
  'which',
  'what',
  'who',
  'how',
  'any',
  'about',
]);

const COMMAND_PREFIXES = [
  'sort by hits',
  'sort by most hits',
  'sort by highest hits',
  'sort by fewest hits',
  'sort by least hits',
  'sort by last matched',
  'sort by last hit',
  'sort by recently matched',
  'sort by created',
  'sort by created date',
  'sort by creation date',
  'sort by newest',
  'sort by oldest',
  'sort by name',
  'sort by title',
  'sort by priority',
  'order by hits',
  'order by most hits',
  'ranked by hits',
  'most hits',
  'highest hits',
  'fewest hits',
  'least hits',
  'lowest hits',
  'recently matched',
  'last matched',
  'newest first',
  'oldest first',
  'unused',
  'never matched',
  'never hit',
  '0 hits',
  'zero hits',
  'no hits',
  'disabled',
  'turned off',
  'expired',
  'delete rules',
  'archive rules',
  'receipt rules',
  'keep rules',
  'personal rules',
  'universal rules',
  'only delete',
  'only archive',
  'only receipt',
  'only keep',
  'only personal',
  'only universal',
];

function normalizeQuery(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[“”"'`]/g, '')
    .replace(/[_/,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function consume(state, re) {
  const match = state.rest.match(re);
  if (!match) return false;
  state.rest = `${state.rest.slice(0, match.index)} ${state.rest.slice(match.index + match[0].length)}`;
  state.rest = state.rest.replace(/\s+/g, ' ');
  return true;
}

function isCommandPrefix(query) {
  if (!query || query.length < 4) return false;
  // Only hold incomplete ask/sort phrases. Bare "delete" / "universal" stay text search.
  const asking =
    /^(sort|order|rank|most|fewest|least|highest|lowest|recently|last|newest|oldest|never|zero|turned|disabled|expired)\b/.test(
      query,
    ) || /^0(\s|$)/.test(query);
  if (!asking) return false;
  return COMMAND_PREFIXES.some((phrase) => phrase.startsWith(query) && phrase !== query);
}

function leftoverText(rest, { keepProcessWords }) {
  const tokens = String(rest || '')
    .split(' ')
    .map((t) => t.trim())
    .filter(Boolean)
    .filter((t) => !FILLER.has(t));
  if (!keepProcessWords) return tokens.join(' ');
  return tokens
    .filter((t) => !['delete', 'archive', 'receipt', 'keep', 'personal', 'universal', 'catalog'].includes(t))
    .join(' ');
}

function summaryFor(parsed) {
  const bits = [];
  if (parsed.scope === 'universal') bits.push('Universal');
  if (parsed.scope === 'personal') bits.push('Personal');
  if (parsed.process === 'delete') bits.push('Delete');
  if (parsed.process === 'archive') bits.push('Archive');
  if (parsed.process === 'receipt') bits.push('Receipt');
  if (parsed.process === 'classify') bits.push('Keep');
  if (parsed.unused) bits.push('Unused');
  if (parsed.used) bits.push('Has hits');
  if (parsed.enabled === false) bits.push('Off');
  if (parsed.enabled === true) bits.push('On');
  if (parsed.expired) bits.push('Expired');
  if (parsed.priority) bits.push('default priority order');
  if (parsed.sort === 'hits-desc') bits.push('sorted by most hits');
  if (parsed.sort === 'hits-asc') bits.push('sorted by fewest hits');
  if (parsed.sort === 'last-matched') bits.push('sorted by last matched');
  if (parsed.sort === 'created-desc') bits.push('newest first');
  if (parsed.sort === 'created-asc') bits.push('oldest first');
  if (parsed.sort === 'name-asc') bits.push('sorted A–Z');
  if (parsed.sort === 'name-desc') bits.push('sorted Z–A');
  if (parsed.text) bits.push(`matching “${parsed.text}”`);
  if (!bits.length) return '';
  const text = bits.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * @param {string} raw
 * @returns {{
 *   raw: string,
 *   text: string,
 *   sort: 'priority' | 'hits-desc' | 'hits-asc' | 'last-matched' | 'created-desc' | 'created-asc' | 'name-asc' | 'name-desc',
 *   priority: boolean,
 *   unused: boolean,
 *   used: boolean,
 *   enabled: boolean | null,
 *   expired: boolean,
 *   process: 'delete' | 'archive' | 'receipt' | 'classify' | null,
 *   scope: 'personal' | 'universal' | null,
 *   pending: boolean,
 *   active: boolean,
 *   summary: string,
 * }}
 */
export function parseEmailRuleSearch(raw) {
  const original = String(raw ?? '');
  const query = normalizeQuery(original);
  const parsed = {
    raw: original,
    text: original.trim(),
    sort: 'priority',
    priority: false,
    unused: false,
    used: false,
    enabled: null,
    expired: false,
    process: null,
    scope: null,
    pending: false,
    active: false,
    summary: '',
  };
  if (!query) {
    parsed.text = '';
    return parsed;
  }

  const state = { rest: ` ${query} ` };

  if (
    consume(state, /\s(?:sort|order|rank)(?:ed)?\s+by\s+(?:the\s+)?(?:fewest|least|lowest)\s+hits?\s/) ||
    consume(state, /\s(?:fewest|least|lowest)\s+hits?(?:\s+first)?\s/) ||
    consume(state, /\shits?\s+(?:asc(?:ending)?|low(?:est)?(?:\s+first)?)\s/)
  ) {
    parsed.sort = 'hits-asc';
  } else if (
    consume(state, /\s(?:sort|order|rank)(?:ed)?\s+by\s+(?:the\s+)?(?:most\s+|highest\s+)?(?:hit\s+count|hits?)\s/) ||
    consume(state, /\s(?:most|highest|top)\s+hits?(?:\s+first)?\s/) ||
    consume(state, /\shits?\s+(?:desc(?:ending)?|high(?:est)?(?:\s+first)?|first)\s/) ||
    consume(state, /^\s*hits?\s*$/)
  ) {
    parsed.sort = 'hits-desc';
  } else if (
    consume(state, /\s(?:sort|order|rank)(?:ed)?\s+by\s+(?:last\s+matched(?:\s+date)?|last\s+hit|recently\s+matched|recently\s+used)\s/) ||
    consume(state, /\s(?:recently\s+matched|last\s+matched(?:\s+date)?|last\s+hit|recently\s+used)\s/)
  ) {
    parsed.sort = 'last-matched';
  } else if (
    consume(state, /\s(?:sort|order|rank)(?:ed)?\s+by\s+(?:newest|created(?:\s+date)?|creation(?:\s+date)?|date\s+created|recently\s+created)\s/) ||
    consume(state, /\s(?:newest(?:\s+first)?|recently\s+created|created\s+date|creation\s+date)\s/)
  ) {
    parsed.sort = 'created-desc';
  } else if (
    consume(state, /\s(?:sort|order|rank)(?:ed)?\s+by\s+oldest(?:\s+created)?(?:\s+date)?\s/) ||
    consume(state, /\soldest(?:\s+first)?\s/)
  ) {
    parsed.sort = 'created-asc';
  } else if (
    consume(state, /\s(?:sort|order|rank)(?:ed)?\s+by\s+(?:name|title)\s+z\s*(?:to|-)\s*a\s/) ||
    consume(state, /\sz\s*(?:to|-)\s*a\s/)
  ) {
    parsed.sort = 'name-desc';
  } else if (
    consume(state, /\s(?:sort|order|rank)(?:ed)?\s+by\s+(?:name|title)\s/) ||
    consume(state, /\s(?:alphabetically|a\s*(?:to|-)\s*z)\s/)
  ) {
    parsed.sort = 'name-asc';
  } else if (
    consume(state, /\s(?:sort|order|rank)(?:ed)?\s+by\s+(?:priority|order|default)\s/) ||
    consume(state, /\s(?:default\s+order|evaluation\s+order)\s/)
  ) {
    parsed.sort = 'priority';
    parsed.priority = true;
    parsed.active = true;
  }

  if (consume(state, /\s(?:never\s+matched|never\s+hit|unused|zero\s+hits|0\s+hits|no\s+hits)\s/)) {
    parsed.unused = true;
  } else if (consume(state, /\s(?:has\s+hits|with\s+hits|used\s+rules|matched\s+rules)\s/)) {
    parsed.used = true;
  }

  if (consume(state, /\s(?:turned\s+off|disabled|off\s+rules)\s/)) {
    parsed.enabled = false;
  } else if (consume(state, /\s(?:enabled|on\s+rules|active\s+rules)\s/)) {
    parsed.enabled = true;
  }

  if (consume(state, /\sexpired(?:\s+rules)?\s/)) {
    parsed.expired = true;
  }

  const commandish =
    parsed.sort !== 'priority' ||
    parsed.unused ||
    parsed.used ||
    parsed.enabled != null ||
    parsed.expired ||
    /\s(?:only|just|show|list|find)\s/.test(` ${query} `) ||
    /\srules?\s/.test(` ${query} `);

  if (commandish) {
    if (consume(state, /\s(?:only\s+|just\s+)?(?:delete|deleted)(?:\s+rules?)?\s/) || consume(state, /\sdelete\s+only\s/)) {
      parsed.process = 'delete';
    } else if (consume(state, /\s(?:only\s+|just\s+)?archive(?:d)?(?:\s+rules?)?\s/) || consume(state, /\sarchive\s+only\s/)) {
      parsed.process = 'archive';
    } else if (consume(state, /\s(?:only\s+|just\s+)?receipts?(?:\s+rules?)?\s/) || consume(state, /\sreceipt\s+only\s/)) {
      parsed.process = 'receipt';
    } else if (consume(state, /\s(?:only\s+|just\s+)?keep(?:\s+rules?)?\s/) || consume(state, /\skeep\s+only\s/)) {
      parsed.process = 'classify';
    }

    if (consume(state, /\s(?:only\s+|just\s+)?universal(?:\s+rules?)?\s/) || consume(state, /\suniversal\s+only\s/) || consume(state, /\scatalog(?:\s+rules?)?\s/)) {
      parsed.scope = 'universal';
    } else if (consume(state, /\s(?:only\s+|just\s+)?personal(?:\s+rules?)?\s/) || consume(state, /\spersonal\s+only\s/)) {
      parsed.scope = 'personal';
    }
  }

  parsed.active =
    parsed.active ||
    parsed.priority ||
    parsed.sort !== 'priority' ||
    parsed.unused ||
    parsed.used ||
    parsed.enabled != null ||
    parsed.expired ||
    parsed.process != null ||
    parsed.scope != null;

  if (!parsed.active && isCommandPrefix(query)) {
    parsed.pending = true;
    parsed.text = '';
    parsed.summary = 'Keep typing — try “sort by hits”';
    return parsed;
  }

  if (!parsed.active) {
    parsed.text = original.trim();
    return parsed;
  }

  parsed.text = leftoverText(state.rest, { keepProcessWords: true });
  parsed.summary = summaryFor(parsed);
  return parsed;
}

function timeValue(iso) {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

function hitCount(rule) {
  return Math.max(0, Number(rule?.hitCount) || 0);
}

function ruleName(rule) {
  return String(rule?.title || rule?.status || '').trim().toLowerCase();
}

function priorityTie(a, b) {
  return (a?.sortOrder ?? 0) - (b?.sortOrder ?? 0) || String(a?.id || '').localeCompare(String(b?.id || ''));
}

/** @param {'priority' | 'hits-desc' | 'hits-asc' | 'last-matched' | 'created-desc' | 'created-asc' | 'name-asc' | 'name-desc'} sort */
export function compareRulesForEmailSearch(a, b, sort = 'priority') {
  if (sort === 'hits-desc') return hitCount(b) - hitCount(a) || priorityTie(a, b);
  if (sort === 'hits-asc') return hitCount(a) - hitCount(b) || priorityTie(a, b);
  if (sort === 'last-matched') return timeValue(b?.lastMatchedAt) - timeValue(a?.lastMatchedAt) || priorityTie(a, b);
  if (sort === 'created-desc') return timeValue(b?.createdAt) - timeValue(a?.createdAt) || priorityTie(a, b);
  if (sort === 'created-asc') return timeValue(a?.createdAt) - timeValue(b?.createdAt) || priorityTie(a, b);
  if (sort === 'name-asc') return ruleName(a).localeCompare(ruleName(b)) || priorityTie(a, b);
  if (sort === 'name-desc') return ruleName(b).localeCompare(ruleName(a)) || priorityTie(a, b);
  return priorityTie(a, b);
}

export function emailRuleSearchHint(parsed) {
  if (!parsed) return 'Ask anything — try “which rules never matched?”';
  if (parsed.pending) return parsed.summary || 'Keep typing…';
  if (parsed.active && parsed.summary) return parsed.summary;
  return 'Ask anything — try “which rules never matched?”';
}

/** True when the query looks like a question the local parser did not fully settle. */
export function needsEmailRuleInterpretation(raw, parsed = parseEmailRuleSearch(raw)) {
  const query = normalizeQuery(raw);
  if (!query || query.length < 3) return false;
  if (parsed?.pending) return false;
  if (parsed?.active && !parsed.text) return false;
  if (parsed?.active && parsed.text) return true;
  if (/[?]/.test(query)) return true;
  if (/^(who|what|which|when|where|why|how|show|list|find|give|tell|can|do|does|is|are)\b/.test(query)) {
    return true;
  }
  if (/\b(sort|order|rank|hits?|unused|created|newest|oldest|expired|disabled|matched)\b/.test(query)) {
    return true;
  }
  return query.split(' ').length >= 4;
}

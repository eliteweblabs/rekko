/**
 * Interpret open-ended Email Lab questions and turn them into a rule list.
 */
import { AUTO_AGENT_MODELS } from './agentModel';
import { runWithAgentContext } from './agentContext';
import { createAnthropicMessage } from './anthropicMessages';
import { isAnthropicLlmConfigured } from './anthropicEndpoint';
import type { EmailRuleRecord } from './emailRuleStore';

export const EMAIL_RULE_SEARCH_SORTS = [
  'priority',
  'hits-desc',
  'hits-asc',
  'last-matched',
  'created-desc',
  'created-asc',
  'name-asc',
  'name-desc',
] as const;

export type EmailRuleSearchSort = (typeof EMAIL_RULE_SEARCH_SORTS)[number];

export type EmailRuleSearchPlan = {
  summary: string;
  sort: EmailRuleSearchSort;
  text: string;
  unused: boolean;
  used: boolean;
  enabled: boolean | null;
  expired: boolean;
  process: 'delete' | 'archive' | 'receipt' | 'classify' | null;
  scope: 'personal' | 'universal' | null;
  minHits: number | null;
  maxHits: number | null;
  createdAfter: string | null;
  createdBefore: string | null;
  lastMatchedAfter: string | null;
  lastMatchedBefore: string | null;
  field: 'from' | 'subject' | 'body' | null;
  notify: boolean | null;
  forward: boolean | null;
  ids: string[] | null;
};

const SORT_SET = new Set<string>(EMAIL_RULE_SEARCH_SORTS);

function asBool(value: unknown): boolean | null {
  if (value === true || value === false) return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

function asNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asIso(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function asSort(value: unknown): EmailRuleSearchSort {
  const raw = String(value ?? '').trim();
  return SORT_SET.has(raw) ? (raw as EmailRuleSearchSort) : 'priority';
}

function asProcess(value: unknown): EmailRuleSearchPlan['process'] {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'delete' || raw === 'archive' || raw === 'receipt' || raw === 'classify' || raw === 'keep') {
    return raw === 'keep' ? 'classify' : raw;
  }
  return null;
}

function asScope(value: unknown): EmailRuleSearchPlan['scope'] {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'personal' || raw === 'universal') return raw;
  return null;
}

function asField(value: unknown): EmailRuleSearchPlan['field'] {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'from' || raw === 'subject' || raw === 'body') return raw;
  return null;
}

export function emptyEmailRuleSearchPlan(): EmailRuleSearchPlan {
  return {
    summary: '',
    sort: 'priority',
    text: '',
    unused: false,
    used: false,
    enabled: null,
    expired: false,
    process: null,
    scope: null,
    minHits: null,
    maxHits: null,
    createdAfter: null,
    createdBefore: null,
    lastMatchedAfter: null,
    lastMatchedBefore: null,
    field: null,
    notify: null,
    forward: null,
    ids: null,
  };
}

export function sanitizeEmailRuleSearchPlan(raw: unknown): EmailRuleSearchPlan {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ids = Array.isArray(src.ids)
    ? [...new Set(src.ids.map((id) => String(id || '').trim()).filter(Boolean))]
    : null;
  return {
    summary: String(src.summary ?? '').trim().slice(0, 160),
    sort: asSort(src.sort),
    text: String(src.text ?? '').trim().slice(0, 120),
    unused: src.unused === true,
    used: src.used === true,
    enabled: asBool(src.enabled),
    expired: src.expired === true,
    process: asProcess(src.process),
    scope: asScope(src.scope),
    minHits: asNumber(src.minHits),
    maxHits: asNumber(src.maxHits),
    createdAfter: asIso(src.createdAfter),
    createdBefore: asIso(src.createdBefore),
    lastMatchedAfter: asIso(src.lastMatchedAfter),
    lastMatchedBefore: asIso(src.lastMatchedBefore),
    field: asField(src.field),
    notify: asBool(src.notify),
    forward: asBool(src.forward),
    ids: ids && ids.length ? ids : null,
  };
}

function ruleProcess(rule: EmailRuleRecord): EmailRuleSearchPlan['process'] {
  const status = String(rule.status || '').toUpperCase();
  if (status === 'DELETE' || status === 'JUNK') return 'delete';
  if (status === 'AUTO_ARCHIVED') return 'archive';
  if (status === 'RECEIPT') return 'receipt';
  return 'classify';
}

function hitCount(rule: EmailRuleRecord): number {
  return Math.max(0, Number(rule.hitCount) || 0);
}

function timeValue(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

function isExpired(rule: EmailRuleRecord, now = Date.now()): boolean {
  if (!rule.expiresAt) return false;
  const t = new Date(rule.expiresAt).getTime();
  return Number.isFinite(t) && t <= now;
}

function haystack(rule: EmailRuleRecord): string {
  return [
    rule.title,
    rule.status,
    rule.description,
    rule.scope,
    rule.forwardTo,
    ruleProcess(rule),
    ...(rule.phrases || []),
    ...(rule.exceptPhrases || []),
    ...(rule.fields || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function compareRules(a: EmailRuleRecord, b: EmailRuleRecord, sort: EmailRuleSearchSort): number {
  const priority = (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.id).localeCompare(String(b.id));
  if (sort === 'hits-desc') return hitCount(b) - hitCount(a) || priority;
  if (sort === 'hits-asc') return hitCount(a) - hitCount(b) || priority;
  if (sort === 'last-matched') return timeValue(b.lastMatchedAt) - timeValue(a.lastMatchedAt) || priority;
  if (sort === 'created-desc') return timeValue(b.createdAt) - timeValue(a.createdAt) || priority;
  if (sort === 'created-asc') return timeValue(a.createdAt) - timeValue(b.createdAt) || priority;
  const nameA = String(a.title || a.status || '').toLowerCase();
  const nameB = String(b.title || b.status || '').toLowerCase();
  if (sort === 'name-asc') return nameA.localeCompare(nameB) || priority;
  if (sort === 'name-desc') return nameB.localeCompare(nameA) || priority;
  return priority;
}

function matchesPlan(rule: EmailRuleRecord, plan: EmailRuleSearchPlan, now: number): boolean {
  if (plan.unused && hitCount(rule) > 0) return false;
  if (plan.used && hitCount(rule) === 0) return false;
  if (plan.enabled === false && rule.enabled !== false) return false;
  if (plan.enabled === true && rule.enabled === false) return false;
  if (plan.expired && !isExpired(rule, now)) return false;
  if (plan.process && ruleProcess(rule) !== plan.process) return false;
  if (plan.scope && (rule.scope === 'universal' ? 'universal' : 'personal') !== plan.scope) return false;
  if (plan.minHits != null && hitCount(rule) < plan.minHits) return false;
  if (plan.maxHits != null && hitCount(rule) > plan.maxHits) return false;
  if (plan.createdAfter && timeValue(rule.createdAt) < timeValue(plan.createdAfter)) return false;
  if (plan.createdBefore && timeValue(rule.createdAt) > timeValue(plan.createdBefore)) return false;
  if (plan.lastMatchedAfter && timeValue(rule.lastMatchedAt) < timeValue(plan.lastMatchedAfter)) return false;
  if (plan.lastMatchedBefore && (!rule.lastMatchedAt || timeValue(rule.lastMatchedAt) > timeValue(plan.lastMatchedBefore))) {
    return false;
  }
  if (plan.field && !(rule.fields || []).includes(plan.field)) return false;
  if (plan.notify === true && !(rule.notify || rule.notifyPush || rule.notifyDashboard)) return false;
  if (plan.notify === false && (rule.notify || rule.notifyPush || rule.notifyDashboard)) return false;
  if (plan.forward === true && !rule.forwardTo) return false;
  if (plan.forward === false && rule.forwardTo) return false;
  if (plan.text && !haystack(rule).includes(plan.text.toLowerCase())) return false;
  return true;
}

function planHasFilters(plan: EmailRuleSearchPlan): boolean {
  return Boolean(
    plan.text ||
      plan.unused ||
      plan.used ||
      plan.enabled != null ||
      plan.expired ||
      plan.process ||
      plan.scope ||
      plan.minHits != null ||
      plan.maxHits != null ||
      plan.createdAfter ||
      plan.createdBefore ||
      plan.lastMatchedAfter ||
      plan.lastMatchedBefore ||
      plan.field ||
      plan.notify != null ||
      plan.forward != null,
  );
}

export function applyEmailRuleSearchPlan(
  rules: EmailRuleRecord[],
  plan: EmailRuleSearchPlan,
  now = Date.now(),
): EmailRuleRecord[] {
  let matched = rules.filter((rule) => matchesPlan(rule, plan, now));
  if (plan.ids?.length) {
    const allow = new Set(plan.ids);
    const subset = matched.filter((rule) => allow.has(String(rule.id)));
    // A full id list is usually a guessed reorder — keep the filtered set and sort it.
    if (subset.length && subset.length < matched.length) {
      if (plan.sort === 'priority') {
        const allowOrder = new Map(plan.ids.map((id, index) => [id, index]));
        return subset.sort(
          (a, b) => (allowOrder.get(String(a.id)) ?? 0) - (allowOrder.get(String(b.id)) ?? 0),
        );
      }
      matched = subset;
    } else if (
      subset.length === matched.length &&
      !planHasFilters(plan) &&
      plan.sort === 'priority'
    ) {
      const byId = new Map(matched.map((rule) => [String(rule.id), rule]));
      return plan.ids.map((id) => byId.get(id)).filter((rule): rule is EmailRuleRecord => Boolean(rule));
    }
  }
  return matched.sort((a, b) => compareRules(a, b, plan.sort));
}

function compactRule(rule: EmailRuleRecord): Record<string, unknown> {
  return {
    id: rule.id,
    title: rule.title || rule.status,
    status: rule.status,
    scope: rule.scope === 'universal' ? 'universal' : 'personal',
    process: ruleProcess(rule),
    hits: hitCount(rule),
    lastMatchedAt: rule.lastMatchedAt || null,
    createdAt: rule.createdAt || null,
    enabled: rule.enabled !== false,
    expired: isExpired(rule),
    notify: Boolean(rule.notify || rule.notifyPush || rule.notifyDashboard),
    forwardTo: rule.forwardTo || null,
    fields: rule.fields || [],
    phrases: (rule.phrases || []).slice(0, 8),
  };
}

function extractJsonObject(text: string): unknown {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('Model did not return JSON');
  }
}

export async function interpretEmailRuleSearch(
  query: string,
  rules: EmailRuleRecord[],
): Promise<{ plan: EmailRuleSearchPlan; ids: string[]; summary: string }> {
  const q = String(query || '').trim().slice(0, 240);
  if (!q) {
    const plan = emptyEmailRuleSearchPlan();
    return { plan, ids: rules.map((rule) => String(rule.id)), summary: '' };
  }
  if (!isAnthropicLlmConfigured()) {
    throw new Error('Rule search interpreter is not configured');
  }

  const today = new Date().toISOString();
  const system = `You interpret Email Lab questions about inbox rules.
Return ONLY a JSON object. No markdown.
Today is ${today}.
Understand whatever the owner asks: sorting, filtering, unused rules, dates, hits, forwarding, notify, scope, process, phrases, or a mix.
If they are just looking up a phrase, set "text" to that phrase and leave other filters empty.
If you pick specific rules, return their ids in the order they should appear.
Never invent ids. Use only ids from the catalog.
Schema:
{
  "summary": "short UI line describing the result",
  "sort": "priority|hits-desc|hits-asc|last-matched|created-desc|created-asc|name-asc|name-desc",
  "text": "",
  "unused": false,
  "used": false,
  "enabled": null,
  "expired": false,
  "process": null,
  "scope": null,
  "minHits": null,
  "maxHits": null,
  "createdAfter": null,
  "createdBefore": null,
  "lastMatchedAfter": null,
  "lastMatchedBefore": null,
  "field": null,
  "notify": null,
  "forward": null,
  "ids": null
}
Dates must be ISO-8601 or null. process is delete|archive|receipt|classify|null. scope is personal|universal|null. field is from|subject|body|null.`;

  const user = `Question: ${q}\n\nRules:\n${JSON.stringify(rules.map(compactRule))}`;

  const result = await runWithAgentContext({ bypassSleepMode: true }, () =>
    createAnthropicMessage({
      model: AUTO_AGENT_MODELS.light,
      max_tokens: 800,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  );
  if (!result.ok) {
    throw new Error(result.text || 'Could not interpret that question');
  }
  const text =
    (result.data.content as Array<{ type: string; text?: string }> | undefined)
      ?.find((part) => part.type === 'text')
      ?.text?.trim() ?? '';
  const plan = sanitizeEmailRuleSearchPlan(extractJsonObject(text));
  if (plan.ids) {
    const known = new Set(rules.map((rule) => String(rule.id)));
    plan.ids = plan.ids.filter((id) => known.has(id));
    if (!plan.ids.length) plan.ids = null;
  }
  const matched = applyEmailRuleSearchPlan(rules, plan);
  const countLabel = `${matched.length} matching ${matched.length === 1 ? 'rule' : 'rules'}`;
  const summary = plan.summary.trim();
  const contradicted =
    matched.length > 0 && /^(no\b|none\b|0\b|nothing\b)/i.test(summary);
  return {
    plan,
    ids: matched.map((rule) => String(rule.id)),
    summary: !summary || contradicted ? countLabel : summary,
  };
}

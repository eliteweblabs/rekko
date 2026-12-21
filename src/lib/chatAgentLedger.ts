/**
 * Compact record of tools executed during one agent turn — persisted on the
 * assistant message (agent_usage.tools_run) and replayed into model context on
 * later turns (tool calls themselves are not stored in chat history).
 */

export type AgentToolRunEntry = {
  name: string;
  ok: boolean;
  ms?: number;
  /** Short human/model hint — e.g. "4 images", "committed abc1234" */
  hint?: string;
};

export function summarizeToolResultForLedger(toolName: string, rawResult: string): AgentToolRunEntry['hint'] {
  const trimmed = rawResult.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed.error) return 'error';
    if (toolName === 'generate_image' || toolName === 'generate_image_variations') {
      const count =
        typeof parsed.count === 'number'
          ? parsed.count
          : Array.isArray(parsed.images)
            ? parsed.images.length
            : undefined;
      if (count != null) return count === 1 ? '1 image' : `${count} images`;
    }
    if (parsed.ok === true && typeof parsed.slug === 'string') return parsed.slug.slice(0, 40);
    if (parsed.ok === true && typeof parsed.commit_sha === 'string') {
      return String(parsed.commit_sha).slice(0, 12);
    }
    // Later turns only need the tool name; skip dumping the raw payload.
    return undefined;
  } catch {
    /* plain text tool output */
  }
  if (/^\s*[{\[]/.test(trimmed)) return undefined;
  if (trimmed.length <= 80) return trimmed;
  return `${trimmed.slice(0, 77)}…`;
}

export function toolRunLooksOk(rawResult: string): boolean {
  const t = rawResult.trim();
  if (!t) return false;
  if (/^\s*\{/.test(t)) {
    try {
      const parsed = JSON.parse(t) as Record<string, unknown>;
      if (parsed.error) return false;
      if (parsed.ok === false) return false;
      return true;
    } catch {
      return true;
    }
  }
  if (/^error:/i.test(t)) return false;
  return true;
}

const INTERNAL_TOOL_MEMORY_OPEN = '<internal_tool_memory>';
const INTERNAL_TOOL_MEMORY_CLOSE = '</internal_tool_memory>';

/** Prefix injected when rebuilding Anthropic messages from stored assistant turns. */
export function formatPriorTurnToolLedger(entries: AgentToolRunEntry[] | undefined | null): string {
  if (!entries?.length) return '';
  const parts = entries.map((e) => {
    const status = e.ok ? 'ok' : 'failed';
    const hint = e.hint ? ` (${e.hint})` : '';
    const ms = e.ms != null && e.ms > 0 ? ` ${e.ms}ms` : '';
    return `${e.name}: ${status}${hint}${ms}`;
  });
  return `${INTERNAL_TOOL_MEMORY_OPEN}\n[Tools already run in this assistant turn: ${parts.join('; ')}]\n${INTERNAL_TOOL_MEMORY_CLOSE}`;
}

const TOOL_LEDGER_PREFIX_RE = /^\[Tools already run in this assistant turn:/i;
const INTERNAL_TOOL_MEMORY_OPEN_RE = /^<internal_tool_memory>/i;
const INTERNAL_TOOL_MEMORY_CLOSE_RE = /<\/internal_tool_memory>/i;

/** Index of the `]` that closes a leading `[…]` ledger, or -1 while it is still streaming. */
function findLedgerBracketClose(body: string): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === '\\') {
        escape = true;
        continue;
      }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Drop a model-echoed tool ledger from user-facing assistant text.
 * The ledger is injected into model context only — it is not a chat reply.
 * Incomplete prefixes are hidden too, so a live stream never types the dump.
 */
export function stripEchoedToolLedger(text: string): string {
  if (!text) return text;
  let rest = text.replace(/^\uFEFF/, '');
  let stripped = false;
  while (true) {
    const lead = rest.match(/^\s*/)?.[0] ?? '';
    const body = rest.slice(lead.length);
    if (INTERNAL_TOOL_MEMORY_OPEN_RE.test(body)) {
      const close = body.match(INTERNAL_TOOL_MEMORY_CLOSE_RE);
      if (!close || close.index == null) return '';
      rest = body.slice(close.index + close[0].length);
      stripped = true;
      continue;
    }
    if (TOOL_LEDGER_PREFIX_RE.test(body)) {
      const closeAt = findLedgerBracketClose(body);
      if (closeAt === -1) return '';
      rest = body.slice(closeAt + 1);
      stripped = true;
      continue;
    }
    break;
  }
  return stripped ? rest.replace(/^\s+/, '') : text;
}

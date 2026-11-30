/**
 * Server-side HTML sanitizer for inbound email bodies.
 * Strips scripts, active content, event handlers, and javascript: URLs.
 */
import { load } from 'cheerio';

const FORBIDDEN_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'meta',
  'link',
  'base',
  'frame',
  'frameset',
  'applet',
  'svg',
]);

const URL_ATTRS = new Set(['href', 'src', 'xlink:href', 'formaction', 'action', 'background']);

type HtmlElement = {
  tagName?: string;
  attribs?: Record<string, string>;
};

function isUnsafeUrl(value: string): boolean {
  const v = value.trim().replace(/\s+/g, '').toLowerCase();
  return (
    v.startsWith('javascript:') ||
    v.startsWith('vbscript:') ||
    v.startsWith('data:text/html') ||
    v.startsWith('data:application/')
  );
}

function isUnsafeCss(value: string): boolean {
  const v = value.replace(/\s+/g, '').toLowerCase();
  return (
    v.includes('javascript:') ||
    v.includes('vbscript:') ||
    v.includes('expression(') ||
    v.includes('behavior:') ||
    v.includes('-moz-binding')
  );
}

/**
 * Drop remote @font-face / @import rules. Inbox HTML is rendered in a srcdoc
 * iframe under the app CSP (`font-src 'self' fonts.gstatic.com data:`), so a
 * FedEx (or any brand) webfont becomes a console error and never paints.
 * Local and data-URI faces stay; the font-family stack still falls back.
 */
export function stripRemoteFontFaces(css: string): string {
  let out = '';
  let i = 0;
  const lower = css.toLowerCase();
  while (i < css.length) {
    const atFace = lower.indexOf('@font-face', i);
    const atImport = lower.indexOf('@import', i);
    let next = -1;
    let kind: 'face' | 'import' | null = null;
    if (atFace >= 0 && (atImport < 0 || atFace < atImport)) {
      next = atFace;
      kind = 'face';
    } else if (atImport >= 0) {
      next = atImport;
      kind = 'import';
    }
    if (next < 0 || !kind) {
      out += css.slice(i);
      break;
    }
    out += css.slice(i, next);
    if (kind === 'face') {
      const brace = css.indexOf('{', next);
      if (brace < 0) {
        out += css.slice(next);
        break;
      }
      let depth = 0;
      let j = brace;
      for (; j < css.length; j++) {
        if (css[j] === '{') depth += 1;
        else if (css[j] === '}') {
          depth -= 1;
          if (depth === 0) {
            j += 1;
            break;
          }
        }
      }
      const block = css.slice(next, j);
      if (!/url\(\s*['"]?\s*https?:/i.test(block)) out += block;
      i = j;
    } else {
      const semi = css.indexOf(';', next);
      const end = semi < 0 ? css.length : semi + 1;
      const stmt = css.slice(next, end);
      if (!/https?:/i.test(stmt)) out += stmt;
      i = end;
    }
  }
  return out;
}

/** Sanitize inbound/stored email HTML for safe inbox rendering. */
export function sanitizeEmailHtml(html: string, opts?: { keepStyles?: boolean }): string {
  const trimmed = html.trim();
  if (!trimmed) return '';
  const keepStyles = opts?.keepStyles !== false;

  const $ = load(trimmed, null, false);

  FORBIDDEN_TAGS.forEach((tag) => {
    $(tag).remove();
  });

  $('style').each((_, el) => {
    const css = $(el).html() ?? '';
    const next = stripRemoteFontFaces(css);
    if (next !== css) $(el).html(next);
  });

  $('*').each((_, rawEl) => {
    const el = rawEl as HtmlElement;
    const tag = el.tagName?.toLowerCase();
    if (tag && FORBIDDEN_TAGS.has(tag)) {
      $(rawEl).remove();
      return;
    }
    const attribs = el.attribs;
    if (!attribs) return;
    for (const [name, value] of Object.entries(attribs)) {
      const lower = name.toLowerCase();
      if (lower.startsWith('on')) {
        $(rawEl).removeAttr(name);
        continue;
      }
      if (lower === 'style') {
        if (!keepStyles || (typeof value === 'string' && isUnsafeCss(value))) {
          $(rawEl).removeAttr(name);
        }
        continue;
      }
      if (URL_ATTRS.has(lower) && typeof value === 'string' && isUnsafeUrl(value)) {
        $(rawEl).removeAttr(name);
      }
    }
  });

  return $.root().html()?.trim() ?? '';
}

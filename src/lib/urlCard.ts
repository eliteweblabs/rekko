/**
 * URL-hosted digital business cards for NFC tags.
 * Everything lives in the query string — no DB row required.
 *
 * Example: /cards?fname=Thomas&lname=Rekko&phone=5035550100&ig=thomasrekko&venmo=thomasrekko
 */

export const URL_CARD_PATH = '/cards';

/** Short query keys kept compact for NTAG213 URI budgets. */
export type UrlCardFields = {
  fname: string;
  lname: string;
  title: string;
  company: string;
  phone: string;
  email: string;
  address: string;
  web: string;
  note: string;
  photo: string;
  ig: string;
  fb: string;
  x: string;
  li: string;
  yt: string;
  tt: string;
  gh: string;
  th: string;
  wa: string;
  tg: string;
  cal: string;
  venmo: string;
  cashapp: string;
  paypal: string;
};

export const EMPTY_URL_CARD: UrlCardFields = {
  fname: '',
  lname: '',
  title: '',
  company: '',
  phone: '',
  email: '',
  address: '',
  web: '',
  note: '',
  photo: '',
  ig: '',
  fb: '',
  x: '',
  li: '',
  yt: '',
  tt: '',
  gh: '',
  th: '',
  wa: '',
  tg: '',
  cal: '',
  venmo: '',
  cashapp: '',
  paypal: '',
};

const FIELD_KEYS = Object.keys(EMPTY_URL_CARD) as (keyof UrlCardFields)[];

export type UrlCardLinkKind = 'contact' | 'social' | 'pay' | 'web' | 'cal';

export type UrlCardLink = {
  id: string;
  kind: UrlCardLinkKind;
  label: string;
  meta?: string;
  href: string;
  /** simple-icons slug when a brand mark should show */
  brandSlug?: string;
  /** IOS_ICONS key for generic chrome */
  iconKey?: string;
};

function trimField(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function stripAt(handle: string): string {
  return handle.replace(/^@+/, '').trim();
}

function stripCashPrefix(handle: string): string {
  return handle.replace(/^\$+/, '').trim();
}

/** True when the value already looks like an absolute or protocol-relative URL. */
export function looksLikeUrl(raw: string): boolean {
  const t = raw.trim();
  if (!t) return false;
  if (/^https?:\/\//i.test(t) || /^\/\//.test(t)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return true;
  return false;
}

export function normalizeHttpUrl(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  if (/^\/\//.test(t)) return `https:${t}`;
  return `https://${t.replace(/^\/+/, '')}`;
}

function handleOrUrl(raw: string, toUrl: (handle: string) => string): string {
  const t = trimField(raw);
  if (!t) return '';
  if (looksLikeUrl(t)) return normalizeHttpUrl(t);
  return toUrl(t);
}

export function formatPhoneDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const n = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (n.length === 10) return `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`;
  return raw.trim();
}

export function phoneTelHref(raw: string): string {
  const stripped = raw.replace(/[^\d+]/g, '');
  if (stripped.replace(/\D/g, '').length < 3) return '';
  return `tel:${stripped}`;
}

export function phoneSmsHref(raw: string): string {
  const stripped = raw.replace(/[^\d+]/g, '');
  if (stripped.replace(/\D/g, '').length < 3) return '';
  return `sms:${stripped}`;
}

export function emailMailtoHref(raw: string): string {
  const email = trimField(raw);
  if (!email || !email.includes('@')) return '';
  return `mailto:${email}`;
}

export function resolveInstagramUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://instagram.com/${stripAt(h)}`);
}

export function resolveFacebookUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://facebook.com/${stripAt(h)}`);
}

export function resolveXUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://x.com/${stripAt(h)}`);
}

export function resolveLinkedInUrl(raw: string): string {
  return handleOrUrl(raw, (h) => {
    const handle = stripAt(h).replace(/^in\//i, '');
    return `https://linkedin.com/in/${handle}`;
  });
}

export function resolveYouTubeUrl(raw: string): string {
  return handleOrUrl(raw, (h) => {
    const handle = stripAt(h);
    return handle.startsWith('c/') || handle.startsWith('channel/')
      ? `https://youtube.com/${handle}`
      : `https://youtube.com/@${handle}`;
  });
}

export function resolveTikTokUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://tiktok.com/@${stripAt(h)}`);
}

export function resolveGitHubUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://github.com/${stripAt(h)}`);
}

export function resolveThreadsUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://threads.net/@${stripAt(h)}`);
}

export function resolveWhatsAppUrl(raw: string): string {
  const t = trimField(raw);
  if (!t) return '';
  if (looksLikeUrl(t)) return normalizeHttpUrl(t);
  const digits = t.replace(/\D/g, '');
  if (digits.length < 8) return '';
  return `https://wa.me/${digits}`;
}

export function resolveTelegramUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://t.me/${stripAt(h)}`);
}

export function resolveCalUrl(raw: string): string {
  return handleOrUrl(raw, (h) => {
    const handle = stripAt(h).replace(/^cal\.com\//i, '');
    return `https://cal.com/${handle}`;
  });
}

export function resolveVenmoUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://venmo.com/u/${stripAt(h)}`);
}

export function resolveCashAppUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://cash.app/$${stripCashPrefix(stripAt(h))}`);
}

export function resolvePayPalUrl(raw: string): string {
  return handleOrUrl(raw, (h) => `https://paypal.me/${stripAt(h)}`);
}

export function urlCardDisplayName(fields: UrlCardFields): string {
  const first = trimField(fields.fname);
  const last = trimField(fields.lname);
  const full = [first, last].filter(Boolean).join(' ').trim();
  if (full) return full;
  const company = trimField(fields.company);
  if (company) return company;
  return 'Digital card';
}

export function urlCardHasIdentity(fields: UrlCardFields): boolean {
  return (
    trimField(fields.fname) !== '' ||
    trimField(fields.lname) !== '' ||
    trimField(fields.company) !== '' ||
    trimField(fields.phone) !== '' ||
    trimField(fields.email) !== '' ||
    trimField(fields.web) !== '' ||
    trimField(fields.ig) !== '' ||
    trimField(fields.fb) !== '' ||
    trimField(fields.x) !== '' ||
    trimField(fields.li) !== '' ||
    trimField(fields.yt) !== '' ||
    trimField(fields.tt) !== '' ||
    trimField(fields.gh) !== '' ||
    trimField(fields.th) !== '' ||
    trimField(fields.wa) !== '' ||
    trimField(fields.tg) !== '' ||
    trimField(fields.cal) !== '' ||
    trimField(fields.venmo) !== '' ||
    trimField(fields.cashapp) !== '' ||
    trimField(fields.paypal) !== ''
  );
}

export function urlCardFieldsFromSearchParams(params: {
  get(name: string): string | null;
}): UrlCardFields {
  const out: UrlCardFields = { ...EMPTY_URL_CARD };
  for (const key of FIELD_KEYS) {
    out[key] = trimField(params.get(key));
  }
  // Friendly aliases
  if (!out.fname) out.fname = trimField(params.get('first'));
  if (!out.lname) out.lname = trimField(params.get('last'));
  if (!out.web) out.web = trimField(params.get('website')) || trimField(params.get('url'));
  if (!out.cashapp) out.cashapp = trimField(params.get('cash'));
  if (!out.x) out.x = trimField(params.get('twitter'));
  if (!out.li) out.li = trimField(params.get('linkedin'));
  if (!out.tt) out.tt = trimField(params.get('tiktok'));
  if (!out.ig) out.ig = trimField(params.get('instagram'));
  if (!out.fb) out.fb = trimField(params.get('facebook'));
  if (!out.gh) out.gh = trimField(params.get('github'));
  if (!out.wa) out.wa = trimField(params.get('whatsapp'));
  if (!out.tg) out.tg = trimField(params.get('telegram'));
  if (!out.th) out.th = trimField(params.get('threads'));
  if (!out.cal) out.cal = trimField(params.get('calendar')) || trimField(params.get('calcom'));
  if (!out.note) out.note = trimField(params.get('bio'));
  if (!out.title) out.title = trimField(params.get('role')) || trimField(params.get('job'));
  if (!out.company) out.company = trimField(params.get('org')) || trimField(params.get('biz'));
  return out;
}

export function urlCardSearchParamsFromFields(fields: UrlCardFields): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of FIELD_KEYS) {
    const value = trimField(fields[key]);
    if (value) params.set(key, value);
  }
  return params;
}

export function buildUrlCardPath(fields: UrlCardFields, opts?: { build?: boolean }): string {
  const params = urlCardSearchParamsFromFields(fields);
  if (opts?.build) params.set('build', '1');
  const qs = params.toString();
  return qs ? `${URL_CARD_PATH}?${qs}` : URL_CARD_PATH;
}

export function buildUrlCardAbsoluteUrl(
  origin: string,
  fields: UrlCardFields,
  opts?: { build?: boolean },
): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}${buildUrlCardPath(fields, opts)}`;
}

/** Rough NDEF URI payload size (bytes) for NFC tag budgeting. */
export function estimateNdefUriBytes(absoluteUrl: string): number {
  // NDEF URI record: 1 status byte + URI (no scheme compression counted here — conservative).
  return 1 + new TextEncoder().encode(absoluteUrl).length;
}

/** NTAG213 user memory is 144 bytes; leave headroom for NDEF framing. Soft warn above 120. */
export const URL_CARD_NFC_SOFT_LIMIT = 120;
export const URL_CARD_NFC_HARD_LIMIT = 137;

export function buildUrlCardLinks(fields: UrlCardFields): UrlCardLink[] {
  const links: UrlCardLink[] = [];

  const phone = trimField(fields.phone);
  const tel = phoneTelHref(phone);
  if (tel) {
    links.push({
      id: 'call',
      kind: 'contact',
      label: 'Call',
      meta: formatPhoneDisplay(phone),
      href: tel,
      iconKey: 'phone',
    });
    links.push({
      id: 'text',
      kind: 'contact',
      label: 'Text',
      meta: formatPhoneDisplay(phone),
      href: phoneSmsHref(phone),
      iconKey: 'message',
    });
  }

  const email = trimField(fields.email);
  const mailto = emailMailtoHref(email);
  if (mailto) {
    links.push({
      id: 'email',
      kind: 'contact',
      label: 'Email',
      meta: email,
      href: mailto,
      iconKey: 'mail',
    });
  }

  const web = trimField(fields.web);
  if (web) {
    const href = normalizeHttpUrl(web);
    links.push({
      id: 'web',
      kind: 'web',
      label: 'Website',
      meta: href.replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
      href,
      iconKey: 'globe',
    });
  }

  const address = trimField(fields.address);
  if (address) {
    links.push({
      id: 'maps',
      kind: 'contact',
      label: 'Directions',
      meta: address,
      href: `https://maps.apple.com/?daddr=${encodeURIComponent(address)}&dirflg=d`,
      iconKey: 'map-pin',
    });
  }

  const socials: Array<{
    id: string;
    label: string;
    brandSlug: string;
    href: string;
    meta?: string;
  }> = [
    { id: 'ig', label: 'Instagram', brandSlug: 'instagram', href: resolveInstagramUrl(fields.ig), meta: stripAt(fields.ig) },
    { id: 'fb', label: 'Facebook', brandSlug: 'facebook', href: resolveFacebookUrl(fields.fb), meta: stripAt(fields.fb) },
    { id: 'x', label: 'X', brandSlug: 'x', href: resolveXUrl(fields.x), meta: stripAt(fields.x) },
    { id: 'li', label: 'LinkedIn', brandSlug: 'linkedin', href: resolveLinkedInUrl(fields.li), meta: stripAt(fields.li) },
    { id: 'yt', label: 'YouTube', brandSlug: 'youtube', href: resolveYouTubeUrl(fields.yt), meta: stripAt(fields.yt) },
    { id: 'tt', label: 'TikTok', brandSlug: 'tiktok', href: resolveTikTokUrl(fields.tt), meta: stripAt(fields.tt) },
    { id: 'th', label: 'Threads', brandSlug: 'threads', href: resolveThreadsUrl(fields.th), meta: stripAt(fields.th) },
    { id: 'gh', label: 'GitHub', brandSlug: 'github', href: resolveGitHubUrl(fields.gh), meta: stripAt(fields.gh) },
    { id: 'wa', label: 'WhatsApp', brandSlug: 'whatsapp', href: resolveWhatsAppUrl(fields.wa) },
    { id: 'tg', label: 'Telegram', brandSlug: 'telegram', href: resolveTelegramUrl(fields.tg), meta: stripAt(fields.tg) },
  ];
  for (const s of socials) {
    if (!s.href) continue;
    links.push({
      id: s.id,
      kind: 'social',
      label: s.label,
      meta: looksLikeUrl(trimField(fields[s.id as keyof UrlCardFields] || '')) ? undefined : s.meta,
      href: s.href,
      brandSlug: s.brandSlug,
    });
  }

  const cal = resolveCalUrl(fields.cal);
  if (cal) {
    links.push({
      id: 'cal',
      kind: 'cal',
      label: 'Book a time',
      meta: looksLikeUrl(fields.cal) ? undefined : stripAt(fields.cal),
      href: cal,
      brandSlug: 'caldotcom',
      iconKey: 'calendar',
    });
  }

  const pays: Array<{ id: string; label: string; brandSlug: string; href: string; meta?: string }> = [
    {
      id: 'venmo',
      label: 'Venmo',
      brandSlug: 'venmo',
      href: resolveVenmoUrl(fields.venmo),
      meta: stripAt(fields.venmo),
    },
    {
      id: 'cashapp',
      label: 'Cash App',
      brandSlug: 'cashapp',
      href: resolveCashAppUrl(fields.cashapp),
      meta: fields.cashapp ? `$${stripCashPrefix(stripAt(fields.cashapp))}` : undefined,
    },
    {
      id: 'paypal',
      label: 'PayPal',
      brandSlug: 'paypal',
      href: resolvePayPalUrl(fields.paypal),
      meta: stripAt(fields.paypal),
    },
  ];
  for (const p of pays) {
    if (!p.href) continue;
    links.push({
      id: p.id,
      kind: 'pay',
      label: p.label,
      meta: looksLikeUrl(trimField(fields[p.id as keyof UrlCardFields] || '')) ? undefined : p.meta,
      href: p.href,
      brandSlug: p.brandSlug,
    });
  }

  return links;
}

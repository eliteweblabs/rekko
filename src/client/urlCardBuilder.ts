/**
 * /cards builder — live URL preview, copy, open, Web NFC write (Chrome Android).
 */
import {
  buildUrlCardAbsoluteUrl,
  EMPTY_URL_CARD,
  estimateNdefUriBytes,
  URL_CARD_NFC_HARD_LIMIT,
  URL_CARD_NFC_SOFT_LIMIT,
  urlCardDisplayName,
  urlCardHasIdentity,
  type UrlCardFields,
} from '../lib/urlCard';

type NdefRecordInit = {
  recordType: string;
  mediaType?: string;
  data?: string | BufferSource;
  lang?: string;
};

type NdefWriteOptions = {
  records: NdefRecordInit[];
  overwrite?: boolean;
};

type NdefWriterLike = {
  write: (message: NdefWriteOptions | string, options?: { overwrite?: boolean }) => Promise<void>;
};

function $(id: string): HTMLElement | null {
  return document.getElementById(id);
}

function inputValue(id: string): string {
  const el = $(id);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return el.value.trim();
  }
  return '';
}

function readFields(): UrlCardFields {
  return {
    fname: inputValue('uc-fname'),
    lname: inputValue('uc-lname'),
    title: inputValue('uc-title'),
    company: inputValue('uc-company'),
    phone: inputValue('uc-phone'),
    email: inputValue('uc-email'),
    address: inputValue('uc-address'),
    web: inputValue('uc-web'),
    note: inputValue('uc-note'),
    photo: inputValue('uc-photo'),
    ig: inputValue('uc-ig'),
    fb: inputValue('uc-fb'),
    x: inputValue('uc-x'),
    li: inputValue('uc-li'),
    yt: inputValue('uc-yt'),
    tt: inputValue('uc-tt'),
    gh: inputValue('uc-gh'),
    th: inputValue('uc-th'),
    wa: inputValue('uc-wa'),
    tg: inputValue('uc-tg'),
    cal: inputValue('uc-cal'),
    venmo: inputValue('uc-venmo'),
    cashapp: inputValue('uc-cashapp'),
    paypal: inputValue('uc-paypal'),
  };
}

function pageOrigin(): string {
  const root = $('uc-builder');
  const fromData = root?.getAttribute('data-origin')?.trim();
  if (fromData) return fromData.replace(/\/+$/, '');
  return window.location.origin.replace(/\/+$/, '');
}

function webNfcCanWrite(): boolean {
  if (typeof window === 'undefined') return false;
  if (!window.isSecureContext) return false;
  return typeof (globalThis as typeof globalThis & { NDEFWriter?: unknown }).NDEFWriter !== 'undefined';
}

async function writeUrlToNfc(url: string): Promise<void> {
  const NdefWriterCtor = (globalThis as typeof globalThis & { NDEFWriter?: new () => NdefWriterLike })
    .NDEFWriter;
  if (!NdefWriterCtor) throw new Error('Web NFC is not available on this device.');
  const writer = new NdefWriterCtor();
  await writer.write({ records: [{ recordType: 'url', data: url }] }, { overwrite: true });
}

function showStatus(message: string, isError = false): void {
  const el = $('uc-status');
  if (!el) return;
  el.textContent = message;
  el.hidden = !message;
  el.classList.toggle('uc-status--err', isError);
}

function setDisabled(id: string, disabled: boolean): void {
  const el = $(id);
  if (el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement) {
    if ('disabled' in el) el.disabled = disabled;
    el.setAttribute('aria-disabled', disabled ? 'true' : 'false');
    el.classList.toggle('is-disabled', disabled);
  }
}

function updateUi(): void {
  const fields = readFields();
  const has = urlCardHasIdentity(fields);
  const origin = pageOrigin();
  const url = has ? buildUrlCardAbsoluteUrl(origin, fields) : '';
  const bytes = url ? estimateNdefUriBytes(url) : 0;

  const urlEl = $('uc-url-out');
  if (urlEl instanceof HTMLInputElement || urlEl instanceof HTMLTextAreaElement) {
    urlEl.value = url;
  } else if (urlEl) {
    urlEl.textContent = url || 'Fill in a name, phone, or link to generate a URL.';
  }

  const nameEl = $('uc-preview-name');
  if (nameEl) nameEl.textContent = has ? urlCardDisplayName(fields) : 'Your name';

  const subEl = $('uc-preview-sub');
  if (subEl) {
    const title = fields.title.trim();
    const company = fields.company.trim();
    const sub = [title, company].filter(Boolean).join(' · ');
    subEl.textContent = sub || (has ? 'Tap actions appear on the live card' : 'Add contact + socials');
  }

  const bytesEl = $('uc-bytes');
  if (bytesEl) {
    if (!url) {
      bytesEl.textContent = '';
      bytesEl.hidden = true;
    } else {
      bytesEl.hidden = false;
      bytesEl.textContent = `~${bytes} bytes on tag`;
      bytesEl.classList.toggle('uc-bytes--warn', bytes > URL_CARD_NFC_SOFT_LIMIT);
      bytesEl.classList.toggle('uc-bytes--danger', bytes > URL_CARD_NFC_HARD_LIMIT);
    }
  }

  setDisabled('uc-copy', !has);
  setDisabled('uc-open', !has);
  setDisabled('uc-write', !has);

  const openBtn = $('uc-open');
  if (openBtn instanceof HTMLAnchorElement) {
    openBtn.href = url || '#';
  }
}

export function initUrlCardBuilder(): void {
  const form = $('uc-form');
  if (!form) return;

  const canWrite = webNfcCanWrite();
  const writeBtn = $('uc-write');
  const writeHint = $('uc-write-hint');
  const androidHint = $('uc-android-hint');

  if (canWrite) {
    if (writeBtn instanceof HTMLButtonElement) writeBtn.hidden = false;
    if (androidHint) androidHint.hidden = false;
    if (writeHint) writeHint.hidden = true;
  } else {
    if (writeBtn) writeBtn.hidden = true;
    if (writeHint) writeHint.hidden = false;
    if (androidHint) androidHint.hidden = true;
  }

  let debounce: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(updateUi, 60);
  };

  form.addEventListener('input', schedule);
  form.addEventListener('change', schedule);
  updateUi();

  $('uc-copy')?.addEventListener('click', async () => {
    const fields = readFields();
    if (!urlCardHasIdentity(fields)) {
      showStatus('Add at least a name, phone, or link first.', true);
      return;
    }
    const url = buildUrlCardAbsoluteUrl(pageOrigin(), fields);
    try {
      await navigator.clipboard.writeText(url);
      showStatus('URL copied — paste it into NFC Tools as a URL/URI record.');
    } catch {
      const out = $('uc-url-out');
      if (out instanceof HTMLInputElement || out instanceof HTMLTextAreaElement) {
        out.focus();
        out.select();
      }
      showStatus('Could not copy automatically — select the URL and copy manually.', true);
    }
  });

  writeBtn?.addEventListener('click', async () => {
    const fields = readFields();
    if (!urlCardHasIdentity(fields)) {
      showStatus('Add at least a name, phone, or link before writing.', true);
      return;
    }
    if (!webNfcCanWrite()) return;
    const url = buildUrlCardAbsoluteUrl(pageOrigin(), fields);
    const bytes = estimateNdefUriBytes(url);
    if (bytes > URL_CARD_NFC_HARD_LIMIT) {
      showStatus(
        `URL is ~${bytes} bytes — too long for a typical NTAG213. Shorten handles or drop fields.`,
        true,
      );
      return;
    }
    showStatus('Hold a blank NFC tag against the back of your phone…');
    try {
      await writeUrlToNfc(url);
      showStatus(
        bytes > URL_CARD_NFC_SOFT_LIMIT
          ? `Wrote URL (~${bytes} bytes). Prefer NTAG215/216 if reads are flaky.`
          : 'Tag written. Tap it with any phone to open the card.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Write failed.';
      showStatus(msg, true);
    }
  });

  // Keep EMPTY_URL_CARD referenced so tree-shaking doesn't drop shared shape docs.
  void EMPTY_URL_CARD;
}

/**
 * Shared file uploader.
 * Local preview, progress, and the multipart POST used by project notes,
 * the project file repository, the media library, the media picker, and email.
 */
import { trySilentAdminSessionRefresh } from './shared.js?v=20261207a';
import { iosIcon } from './admin-ui.js?v=20260908a';

/**
 * @param {string} url
 * @param {File} file
 * @param {{ field?: string, headers?: Record<string, string>, onProgress?: (ratio: number) => void, _retried?: boolean }} [opts]
 * @returns {Promise<any>}
 */
export function uploadWithProgress(url, file, opts = {}) {
  const field = opts.field || 'file';
  const headers = opts.headers || {};
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const retried = opts._retried === true;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    for (const [key, value] of Object.entries(headers)) {
      if (value != null && value !== '') xhr.setRequestHeader(key, value);
    }
    xhr.upload.addEventListener('progress', (ev) => {
      if (!onProgress || !ev.lengthComputable || ev.total <= 0) return;
      onProgress(Math.max(0, Math.min(1, ev.loaded / ev.total)));
    });
    xhr.addEventListener('load', () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status === 401 && !retried) {
        Promise.resolve(trySilentAdminSessionRefresh())
          .then((ok) => {
            if (!ok) {
              reject(new Error('Session expired'));
              return;
            }
            return uploadWithProgress(url, file, { ...opts, _retried: true });
          })
          .then((data2) => {
            if (data2 !== undefined) resolve(data2);
          })
          .catch(reject);
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
        return;
      }
      reject(new Error(data.error || `HTTP ${xhr.status}`));
    });
    xhr.addEventListener('error', () => reject(new Error('Upload failed')));
    xhr.addEventListener('abort', () => reject(new Error('Upload cancelled')));
    const form = new FormData();
    form.append(field, file);
    xhr.send(form);
  });
}

export function isPreviewableImageFile(file) {
  const type = String(file?.type || '').trim().toLowerCase();
  if (type.startsWith('image/') && type !== 'image/svg+xml') return true;
  return /\.(jpe?g|png|gif|webp|avif)$/i.test(file?.name || '');
}

/**
 * @param {HTMLElement} parent
 * @returns {HTMLElement|null}
 */
export function ensureUploadStrip(parent) {
  if (!(parent instanceof HTMLElement)) return null;
  let strip = parent.querySelector(':scope > .upl-strip');
  if (!(strip instanceof HTMLElement)) {
    strip = document.createElement('div');
    strip.className = 'upl-strip';
    parent.prepend(strip);
  }
  return strip;
}

function mountVeil(tile, frame, revoke) {
  const veil = document.createElement('div');
  veil.className = 'upl-veil';
  veil.innerHTML =
    '<span class="upl-shimmer" aria-hidden="true"></span>' +
    '<span class="upl-bar" aria-hidden="true"><span class="upl-bar-fill"></span></span>' +
    '<span class="upl-label">Uploading</span>';
  frame.appendChild(veil);
  const label = veil.querySelector('.upl-label');

  const unwrap = () => {
    tile.classList.remove(
      'upl-tile',
      'upl-tile--inline',
      'upl-tile--thumb',
      'upl-tile--busy',
      'upl-tile--metered',
      'upl-tile--fail',
    );
    veil.remove();
    const img = frame.querySelector('img');
    if (img) tile.insertBefore(img, frame);
    frame.remove();
    tile.removeAttribute('aria-busy');
    tile.removeAttribute('aria-valuenow');
    tile.removeAttribute('aria-valuetext');
  };

  return {
    el: tile,
    setProgress(ratio) {
      const p = Math.max(0, Math.min(1, Number(ratio) || 0));
      tile.classList.add('upl-tile--metered');
      tile.style.setProperty('--upl-p', String(p));
      tile.setAttribute('aria-valuenow', String(Math.round(p * 100)));
      const text = p >= 1 ? 'Finishing' : `Uploading ${Math.round(p * 100)}%`;
      tile.setAttribute('aria-valuetext', text);
      if (label) label.textContent = text;
    },
    succeed() {
      tile.classList.remove('upl-tile--busy');
      tile.classList.add('upl-tile--done');
      if (label) label.textContent = 'Done';
    },
    fail() {
      tile.classList.remove('upl-tile--busy');
      tile.classList.add('upl-tile--fail');
      tile.removeAttribute('aria-busy');
      if (label) label.textContent = 'Couldn’t upload';
    },
    /**
     * Swap in the stored URL, then drop the uploading chrome.
     * @param {string} url
     * @param {string} [alt]
     */
    reveal(url, alt) {
      const img = frame.querySelector('img');
      if (!(img instanceof HTMLImageElement) || !url) {
        unwrap();
        revoke();
        return Promise.resolve();
      }
      if (alt) img.alt = alt;
      return new Promise((resolve) => {
        const done = () => {
          unwrap();
          revoke();
          resolve();
        };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        if (img.getAttribute('src') === url) done();
        else img.src = url;
      });
    },
    revoke,
  };
}

/**
 * Immediate local preview with a progress veil.
 * `layout: 'inline'` fits the photo to the column (project notes).
 * `layout: 'thumb'` is a square tile (files, library, email).
 * @param {File} file
 * @param {{ layout?: 'inline'|'thumb' }} [opts]
 */
export function createUploadPreview(file, opts = {}) {
  const layout = opts.layout === 'thumb' ? 'thumb' : 'inline';
  const tile = document.createElement(layout === 'inline' ? 'figure' : 'div');
  tile.className = `upl-tile upl-tile--${layout} upl-tile--busy`;
  tile.contentEditable = 'false';
  tile.setAttribute('aria-busy', 'true');
  tile.setAttribute('aria-valuemin', '0');
  tile.setAttribute('aria-valuemax', '100');
  tile.setAttribute('aria-valuetext', `Uploading ${file?.name || 'file'}`);

  const frame = document.createElement('div');
  frame.className = 'upl-frame';

  let objectUrl = null;
  if (file && isPreviewableImageFile(file)) {
    objectUrl = URL.createObjectURL(file);
    const img = document.createElement('img');
    img.className = layout === 'inline' ? 'wk-md-img upl-img' : 'upl-img';
    img.alt = file.name || 'Uploading image';
    img.src = objectUrl;
    img.draggable = false;
    frame.appendChild(img);
  } else {
    const doc = document.createElement('div');
    doc.className = 'upl-doc';
    const name = file?.name || 'File';
    doc.innerHTML = `${iosIcon('file-text', 28)}<span class="upl-doc-name"></span>`;
    const nameEl = doc.querySelector('.upl-doc-name');
    if (nameEl) nameEl.textContent = name;
    frame.appendChild(doc);
  }

  tile.appendChild(frame);
  const revoke = () => {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  };
  return mountVeil(tile, frame, revoke);
}

/**
 * Veil an image that is already in the document (pasted blob, for example).
 * @param {HTMLElement} figure
 */
export function attachUploadVeil(figure) {
  figure.classList.add('upl-tile', 'upl-tile--inline', 'upl-tile--busy');
  figure.contentEditable = 'false';
  figure.setAttribute('aria-busy', 'true');
  figure.setAttribute('aria-valuemin', '0');
  figure.setAttribute('aria-valuemax', '100');
  let frame = figure.querySelector(':scope > .upl-frame');
  if (!(frame instanceof HTMLElement)) {
    frame = document.createElement('div');
    frame.className = 'upl-frame';
    const img = figure.querySelector('img');
    if (img) frame.appendChild(img);
    figure.appendChild(frame);
  }
  return mountVeil(figure, frame, () => {});
}

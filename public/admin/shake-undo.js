/**
 * Shake-to-undo for reversible admin actions (notification dismiss, email send,
 * email delete / archive / junk / receipt, and the same for drafts).
 *
 * Flow: optimistic UI → short undo window → commit. Shake (when motion is available)
 * or tapping Undo cancels the commit and runs the undo callback.
 *
 * Pass hiddenIds to keep rows out of a list refresh during the window, and
 * replacements to keep an optimistic patched record in place of the server copy.
 *
 * queueUndoableDelete() is the immediate-commit path for entities whose trash
 * control already requires a second tap (confirmDelete) and does not use this toast.
 *
 * iOS 13+ requires DeviceMotionEvent.requestPermission() from a user gesture; call
 * ensureShakePermission() from the dismiss tap/swipe before queueing.
 */

import { createTimingRing, iosIcon, restartTimingRing, stopTimingRing } from './admin-ui.js?v=20260825h';

const UNDO_WINDOW_MS = 5000;
const SHAKE_THRESHOLD = 18;
const SHAKE_COOLDOWN_MS = 900;
const MOTION_PREF_KEY = 'reave-motion-permission';
/** Ignore momentary hides (desktop PWA titlebar / permission dialogs). */
const VISIBILITY_COMMIT_MS = 400;

/** @type {{ key: string, commit: () => (void|Promise<void>), undo: () => (void|Promise<void>), onCommitError?: (err: unknown) => (void|Promise<void>), timer: ReturnType<typeof setTimeout>, hiddenIds: string[], replacementIds: string[] } | null} */
let pending = null;
let shakeListening = false;
let lastShakeAt = 0;
let lastAcc = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let toastTimer = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let visibilityCommitTimer = null;

function motionPermissionCached() {
  try {
    return sessionStorage.getItem(MOTION_PREF_KEY) || '';
  } catch {
    return '';
  }
}

function cacheMotionPermission(value) {
  try {
    sessionStorage.setItem(MOTION_PREF_KEY, value);
  } catch {
    /* ignore */
  }
}

export function shakeMotionSupported() {
  return typeof window !== 'undefined' && typeof window.DeviceMotionEvent !== 'undefined';
}

/** Handhelds only — desktop still exposes DeviceMotionEvent and may prompt. */
function isShakeDevice() {
  if (typeof window === 'undefined') return false;
  if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')) return true;
  return Boolean(window.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches);
}

/** True when we can (or already may) listen for shakes. */
export function shakeUndoLikelyAvailable() {
  if (!isShakeDevice() || !shakeMotionSupported()) return false;
  const cached = motionPermissionCached();
  if (cached === 'denied') return false;
  return true;
}

/**
 * Request motion permission if needed. Safe to call from a click/touch handler.
 * @returns {Promise<boolean>}
 */
export async function ensureShakePermission() {
  if (!isShakeDevice() || !shakeMotionSupported()) return false;
  const cached = motionPermissionCached();
  if (cached === 'granted') {
    startShakeListening();
    return true;
  }
  if (cached === 'denied') return false;

  const request = window.DeviceMotionEvent?.requestPermission;
  if (typeof request === 'function') {
    try {
      const state = await request.call(window.DeviceMotionEvent);
      const granted = state === 'granted';
      cacheMotionPermission(granted ? 'granted' : 'denied');
      if (granted) startShakeListening();
      return granted;
    } catch {
      cacheMotionPermission('denied');
      return false;
    }
  }

  cacheMotionPermission('granted');
  startShakeListening();
  return true;
}

function onDeviceMotion(event) {
  if (!pending) return;
  const acc = event.accelerationIncludingGravity || event.acceleration;
  if (!acc || acc.x == null || acc.y == null || acc.z == null) return;

  if (lastAcc) {
    const delta =
      Math.abs(acc.x - lastAcc.x) + Math.abs(acc.y - lastAcc.y) + Math.abs(acc.z - lastAcc.z);
    if (delta >= SHAKE_THRESHOLD) {
      const now = Date.now();
      if (now - lastShakeAt >= SHAKE_COOLDOWN_MS) {
        lastShakeAt = now;
        void performPendingUndo();
      }
    }
  }
  lastAcc = { x: acc.x, y: acc.y, z: acc.z };
}

function startShakeListening() {
  if (shakeListening || !shakeMotionSupported()) return;
  if (motionPermissionCached() === 'denied') return;
  window.addEventListener('devicemotion', onDeviceMotion, { passive: true });
  shakeListening = true;
}

function stopShakeListeningIfIdle() {
  if (!shakeListening || pending) return;
  window.removeEventListener('devicemotion', onDeviceMotion);
  shakeListening = false;
  lastAcc = null;
}

function hideUndoToast() {
  const toast = document.getElementById('ch-undo-toast');
  if (!toast) return;
  stopTimingRing(toast);
  toast.classList.remove('ch-toast-visible');
  toast.setAttribute('aria-hidden', 'true');
  toast.inert = true;
  if (toast.contains(document.activeElement)) {
    document.activeElement?.blur?.();
  }
  clearTimeout(toastTimer);
  /* Drop the node after the fade so an invisible pill cannot sit over the header. */
  toastTimer = setTimeout(() => {
    toastTimer = null;
    if (toast.isConnected && !toast.classList.contains('ch-toast-visible')) {
      toast.remove();
    }
  }, 220);
}

function showUndoToast(onUndo) {
  let toast = document.getElementById('ch-undo-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'ch-undo-toast';
    toast.className = 'ch-toast ch-undo-toast';
    toast.setAttribute('role', 'group');
    toast.setAttribute('aria-hidden', 'true');
    toast.inert = true;
    document.body.appendChild(toast);
  }

  stopTimingRing(toast);
  toast.replaceChildren();
  toast.setAttribute('aria-label', 'Undo available');
  toast.removeAttribute('aria-hidden');
  toast.inert = false;

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'ch-undo-action';
  undoBtn.setAttribute('aria-label', 'Undo');

  const ring = createTimingRing({ size: 20, durationMs: UNDO_WINDOW_MS, autoplay: false });
  const label = document.createElement('span');
  label.className = 'ch-undo-label';
  label.textContent = 'Undo';
  undoBtn.append(ring, label);
  undoBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onUndo();
  });

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'ch-undo-dismiss';
  dismissBtn.setAttribute('aria-label', 'Dismiss');
  dismissBtn.innerHTML = iosIcon('x', 12);
  dismissBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void flushPendingCommit();
  });

  toast.append(undoBtn, dismissBtn);
  toast.classList.remove('ch-toast-anchored');
  toast.style.left = '';
  toast.style.top = '';

  toast.classList.add('ch-toast-visible');
  restartTimingRing(ring);

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    hideUndoToast();
  }, UNDO_WINDOW_MS);
}

async function flushPendingCommit() {
  if (!pending) return;
  const current = pending;
  clearTimeout(current.timer);
  pending = null;
  hideUndoToast();
  stopShakeListeningIfIdle();
  let failed = null;
  try {
    await current.commit();
  } catch (e) {
    failed = e;
  } finally {
    // Drop holds before the error restore so a list refresh cannot hide the rows again.
    releaseUndoHolds(current.hiddenIds, current.replacementIds);
  }
  if (!failed || typeof current.onCommitError !== 'function') return;
  try {
    await current.onCommitError(failed);
  } catch {
    /* ignore */
  }
}

async function performPendingUndo() {
  if (!pending) return;
  const current = pending;
  clearTimeout(current.timer);
  pending = null;
  hideUndoToast();
  stopShakeListeningIfIdle();
  releaseUndoHolds(current.hiddenIds, current.replacementIds);
  try {
    await current.undo();
  } catch {
    /* ignore */
  }
}

/**
 * Queue a single undoable action. A new queue call commits any previous pending action first.
 * hiddenIds stay out of list refreshes until commit or undo. replacements overlay the
 * server row with the optimistic record for the same window.
 * @param {{
 *   key: string,
 *   commit: () => (void|Promise<void>),
 *   undo: () => (void|Promise<void>),
 *   hiddenIds?: string[],
 *   replacements?: Array<[string, unknown]>,
 *   onCommitError?: (err: unknown) => (void|Promise<void>),
 * }} opts
 */
export async function queueShakeUndo(opts) {
  const key = String(opts?.key || '').trim();
  const commit = opts?.commit;
  const undo = opts?.undo;
  if (!key || typeof commit !== 'function' || typeof undo !== 'function') return;

  const hiddenIds = cleanHoldIds(opts.hiddenIds);
  const replacements = Array.isArray(opts.replacements) ? opts.replacements : [];
  const replacementIds = cleanHoldIds(replacements.map((pair) => pair?.[0]));
  const onCommitError = opts?.onCommitError;
  applyUndoHolds(hiddenIds, replacements);

  if (pending) await flushPendingCommit();
  // The flushed action releases its own ids. Re-apply in case they overlapped.
  applyUndoHolds(hiddenIds, replacements);

  startShakeListening();

  const timer = setTimeout(() => {
    void flushPendingCommit();
  }, UNDO_WINDOW_MS);

  pending = { key, commit, undo, onCommitError, timer, hiddenIds, replacementIds };
  showUndoToast(() => {
    void performPendingUndo();
  });
}

/** Keys currently waiting to commit (so dashboard refresh can hide them). */
export function pendingShakeUndoKey() {
  return pending?.key || '';
}

export function isShakeUndoPendingKey(key) {
  return Boolean(key && pending?.key === key);
}

/** Commit immediately if something is pending (page hide / navigation). */
export function flushShakeUndoCommit() {
  return flushPendingCommit();
}

/** Ids hidden during the undo window so a list refresh cannot resurrect them. */
const hiddenUntilCommit = new Set();

export function isHiddenUntilCommit(id) {
  return hiddenUntilCommit.has(String(id || ''));
}

export function filterHiddenUntilCommit(items, getId) {
  if (!hiddenUntilCommit.size || !Array.isArray(items)) return items;
  return items.filter((item) => !hiddenUntilCommit.has(String(getId(item))));
}

function rememberHiddenIds(ids) {
  for (const id of ids) hiddenUntilCommit.add(id);
}

function forgetHiddenIds(ids) {
  for (const id of ids) hiddenUntilCommit.delete(id);
}

/** Optimistic records that must win over a list refresh until commit or undo. */
const heldReplacements = new Map();

function cleanHoldIds(ids) {
  return (Array.isArray(ids) ? ids : []).map((id) => String(id || '').trim()).filter(Boolean);
}

function applyUndoHolds(hiddenIds, replacements) {
  rememberHiddenIds(hiddenIds);
  for (const pair of replacements) {
    const id = String(pair?.[0] || '').trim();
    if (!id) continue;
    if (pair[1] == null) heldReplacements.delete(id);
    else heldReplacements.set(id, pair[1]);
  }
}

function releaseUndoHolds(hiddenIds, replacementIds) {
  forgetHiddenIds(hiddenIds || []);
  for (const id of replacementIds || []) heldReplacements.delete(id);
}

/**
 * List refresh helper: drop rows hidden until commit, and overlay optimistic patches.
 * @param {Array} items
 * @param {(item: any) => string} getId
 */
export function applyHeldMailState(items, getId) {
  const filtered = filterHiddenUntilCommit(items, getId);
  if (!heldReplacements.size || !Array.isArray(filtered)) return filtered;
  return filtered.map((item) => {
    const id = String(getId(item) || '');
    return heldReplacements.has(id) ? heldReplacements.get(id) : item;
  });
}

/**
 * Optimistic delete: hide now, commit immediately. Restore only on API failure.
 * Confirm-delete controls already require a second tap, so no undo toast.
 * A new call commits any previous pending shake-undo action first.
 *
 * @param {{
 *   key: string,
 *   ids?: Array<string|number>,
 *   hide: () => void,
 *   restore: () => (void|Promise<void>),
 *   commit: () => (void|Promise<void>),
 *   onCommitError?: (err: Error) => (void|Promise<void>),
 * }} opts
 */
export async function queueUndoableDelete(opts) {
  const key = String(opts?.key || '').trim();
  const hide = opts?.hide;
  const restore = opts?.restore;
  const commit = opts?.commit;
  const onCommitError = opts?.onCommitError;
  if (!key || typeof hide !== 'function' || typeof restore !== 'function' || typeof commit !== 'function') {
    return;
  }
  const ids = (Array.isArray(opts.ids) ? opts.ids : [])
    .map((id) => String(id || '').trim())
    .filter(Boolean);

  if (pending) await flushPendingCommit();

  rememberHiddenIds(ids);
  try {
    hide();
  } catch (e) {
    forgetHiddenIds(ids);
    throw e;
  }

  try {
    await commit();
    forgetHiddenIds(ids);
  } catch (e) {
    forgetHiddenIds(ids);
    await restore();
    if (typeof onCommitError === 'function') await onCommitError(e);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void flushPendingCommit();
  });
  document.addEventListener('visibilitychange', () => {
    if (visibilityCommitTimer) {
      clearTimeout(visibilityCommitTimer);
      visibilityCommitTimer = null;
    }
    if (!document.hidden) return;
    visibilityCommitTimer = setTimeout(() => {
      visibilityCommitTimer = null;
      if (document.hidden) void flushPendingCommit();
    }, VISIBILITY_COMMIT_MS);
  });
}

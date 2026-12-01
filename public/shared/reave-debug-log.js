/**
 * Structured client debug log — ring buffer, console, optional HUD, localStorage export.
 *
 * Enable all channels:
 *   localStorage.setItem('reave:debug-log', '1')
 *   ?debugLog=1
 *
 * Disable:
 *   localStorage.setItem('reave:debug-log', '0')
 *
 * PWA refresh channel also follows pwa-refresh-debug rules (standalone PWA by default).
 *
 * Console: window.__reaveDebugLog.copyAll() | .exportAll() | .get('pwa-refresh').entries()
 *
 * Footer DBG arms capture and shows a selectable on-page trace strip + console echo
 * (for copying after a main-thread freeze — arm *before* reproducing).
 */

const LS_ENABLE_KEY = 'reave:debug-log';
const LS_FORCE_SESSION = 'reave:debug-log-force';
const LS_DRAWER_SESSION = 'reave:debug-drawer-active';
/** Panel expanded (non-modal dock); capture can run while this is closed. */
const LS_DRAWER_OPEN = 'reave:debug-drawer-open';
/** User turned off footer capture via DBG — default is on until this is set. */
const LS_CAPTURE_OFF = 'reave:debug-capture-off';
const LS_PERSIST_KEY = 'reave:debug-log-buffer';
const MAX_MEMORY = 400;
const MAX_PERSIST = 120;
const HUD_MAX_ROWS = 200;
const SINK_MAX_LINES = 10;
const SINK_MSG_MAX = 100;
const WATCHDOG_GAP_MS = 250;
const CONSOLE_ARM_BANNER = '[reave:debug] ARMED — traces stream here and in the on-page strip (select text to copy).';

/** @typedef {'debug' | 'info' | 'warn' | 'error' | 'event' | 'trace'} DebugLevel */

const LS_DIAG_BUFFER = 'reave:diag-trace-buffer';
const LS_DIAG_GLOBAL = 'reave:diag';
const LS_DIAG_MODULES = 'reave:diag:modules';

/** @type {Map<string, ReaveDebugLog>} */
const channels = new Map();

function isStandaloneDisplayMode() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.navigator.standalone === true
  );
}

function debugDrawerSessionActive() {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(LS_DRAWER_SESSION) === '1';
  } catch {
    return false;
  }
}

function readGlobalForceEnable() {
  if (typeof window === 'undefined') return false;
  if (debugDrawerSessionActive()) return true;
  try {
    if (sessionStorage.getItem(LS_FORCE_SESSION) === '1') return true;
  } catch {
    /* ignore */
  }
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get('debugLog') === '1') {
      sessionStorage.setItem(LS_FORCE_SESSION, '1');
      return true;
    }
  } catch {
    /* ignore */
  }
  try {
    const v = localStorage.getItem(LS_ENABLE_KEY);
    if (v === '0') return false;
    if (v === '1') return true;
  } catch {
    /* ignore */
  }
  return false;
}

function globalDisabled() {
  try {
    return localStorage.getItem(LS_ENABLE_KEY) === '0';
  } catch {
    return false;
  }
}

function readPersistedBuffer() {
  try {
    const raw = localStorage.getItem(LS_PERSIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePersistedBuffer(entries) {
  try {
    localStorage.setItem(LS_PERSIST_KEY, JSON.stringify(entries.slice(-MAX_PERSIST)));
  } catch {
    /* ignore */
  }
}

function levelColor(level) {
  switch (level) {
    case 'error':
      return '#fca5a5';
    case 'warn':
      return '#fcd34d';
    case 'event':
      return '#93c5fd';
    case 'trace':
      return '#67e8f9';
    case 'debug':
      return '#94a3b8';
    default:
      return '#e2e8f0';
  }
}

function diagnosticHudEnabled() {
  try {
    const v = localStorage.getItem(LS_DIAG_GLOBAL);
    if (v === 'on' || v === '1' || v === 'true') return true;
    if (v === 'off' || v === '0' || v === 'false') return false;
    const mods = readJsonLocal(LS_DIAG_MODULES, {});
    return Object.values(mods).some((x) => x === true);
  } catch {
    return false;
  }
}

function readJsonLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function shouldShowDebugHud() {
  return pwaRefreshChannelEnabled() || readGlobalForceEnable() || diagnosticHudEnabled();
}

/**
 * Call trace lines from reave-diagnostic.js (shared HUD + persist merge on export).
 * @param {Record<string, unknown>} entry
 */
export function ingestDiagnosticEntry(entry) {
  if (!entry?.module || !entry?.fn) return;
  const depth = Number(entry.depth) || 0;
  const indent = '  '.repeat(depth);
  const arrow =
    entry.kind === 'enter' ? '→' : entry.kind === 'leave' ? '←' : entry.kind === 'event' ? '•' : '·';
  const ms = entry.ms != null ? ` ${entry.ms}ms` : '';
  const msg = entry.message ? ` ${entry.message}` : '';
  const detail = { ...entry };
  delete detail.at;
  delete detail.module;
  delete detail.fn;
  delete detail.kind;
  delete detail.depth;
  delete detail.message;
  delete detail.ms;
  const message = `${indent}${arrow} ${entry.module}.${entry.fn}${ms}${msg}`;
  const logEntry = {
    at: typeof entry.at === 'string' ? entry.at : new Date().toISOString(),
    level: 'trace',
    channel: String(entry.module),
    message,
    detail: Object.keys(detail).length ? detail : undefined,
  };
  appendHudRow(logEntry);
  try {
    const merged = readPersistedBuffer().concat(logEntry).slice(-MAX_PERSIST);
    writePersistedBuffer(merged);
  } catch {
    /* ignore */
  }
}

export function ensureDebugHud() {
  return ensureHudShell();
}

function formatConsoleLine(entry) {
  const parts = [`[${entry.channel}]`, entry.message];
  if (entry.detail && Object.keys(entry.detail).length) {
    parts.push(JSON.stringify(entry.detail));
  }
  return parts.join(' ');
}

function hudMountEl() {
  return document.getElementById('reave-debug-log-hud-mount') || document.getElementById('reave-trace-hud-mount');
}

export class ReaveDebugLog {
  /**
   * @param {string} channel
   * @param {{ hud?: boolean; persist?: boolean; enabled?: () => boolean }} [options]
   */
  constructor(channel, options = {}) {
    this.channel = channel;
    this.hudEnabled = options.hud !== false;
    this.persistEnabled = options.persist !== false;
    /** @type {() => boolean} */
    this._enabledFn = options.enabled || (() => readGlobalForceEnable());
    /** @type {Array<{ at: string; level: DebugLevel; channel: string; message: string; detail?: Record<string, unknown> }>} */
    this._entries = [];
  }

  enabled() {
    if (globalDisabled()) return false;
    return this._enabledFn();
  }

  /** @param {DebugLevel} level @param {string} message @param {Record<string, unknown>} [detail] */
  _push(level, message, detail) {
    if (!this.enabled()) return;
    const entry = {
      at: new Date().toISOString(),
      level,
      channel: this.channel,
      message,
      detail: detail && Object.keys(detail).length ? detail : undefined,
    };
    this._entries.push(entry);
    while (this._entries.length > MAX_MEMORY) this._entries.shift();

    if (this.persistEnabled) {
      const merged = readPersistedBuffer().concat(entry).slice(-MAX_PERSIST);
      writePersistedBuffer(merged);
    }

    const line = formatConsoleLine(entry);
    const withTs = `${entry.at} ${line}`;
    const sinkActive = debugDrawerSessionActive() || readGlobalForceEnable();
    if (level === 'error') console.error(sinkActive ? `[reave:debug] ${withTs}` : line, detail || '');
    else if (level === 'warn') console.warn(sinkActive ? `[reave:debug] ${withTs}` : line, detail || '');
    else if (level === 'debug') console.debug(sinkActive ? `[reave:debug] ${withTs}` : line, detail || '');
    else console.info(sinkActive ? `[reave:debug] ${withTs}` : line, detail || '');

    if (this.hudEnabled) appendHudRow(entry);
  }

  debug(message, detail) {
    this._push('debug', message, detail);
  }

  info(message, detail) {
    this._push('info', message, detail);
  }

  warn(message, detail) {
    this._push('warn', message, detail);
  }

  error(message, detail) {
    this._push('error', message, detail);
  }

  /** High-signal navigation / state transition (reload causes, auth forks). */
  event(message, detail) {
    this._push('event', message, detail);
  }

  entries() {
    return this._entries.slice();
  }

  exportText() {
    return this._entries
      .map((e) => {
        const base = `${e.at} [${e.level}] ${e.message}`;
        return e.detail ? `${base} ${JSON.stringify(e.detail)}` : base;
      })
      .join('\n');
  }

  async copyExport() {
    const text = this.exportText();
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
}

/** @param {string} channel @param {{ hud?: boolean; persist?: boolean; enabled?: () => boolean }} [options] */
export function getDebugLog(channel, options) {
  const key = channel;
  if (!channels.has(key)) {
    channels.set(key, new ReaveDebugLog(channel, options));
  }
  return channels.get(key);
}

function pwaRefreshChannelEnabled() {
  if (readGlobalForceEnable()) return true;
  try {
    if (localStorage.getItem('reave-pwa-refresh-debug') === '0') return false;
  } catch {
    /* ignore */
  }
  try {
    if (sessionStorage.getItem('reave-pwa-refresh-debug-force') === '1') return true;
  } catch {
    /* ignore */
  }
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get('pwaRefreshDebug') === '1') return true;
  } catch {
    /* ignore */
  }
  return isStandaloneDisplayMode();
}

function diagnosticModuleEnabled(moduleId) {
  try {
    const g = localStorage.getItem(LS_DIAG_GLOBAL);
    if (g === 'on' || g === '1' || g === 'true') return true;
    if (g === 'off' || g === '0' || g === 'false') return false;
    const mods = readJsonLocal(LS_DIAG_MODULES, {});
    return mods[moduleId] === true;
  } catch {
    return false;
  }
}

export function getPwaRefreshLog() {
  return getDebugLog('pwa-refresh', {
    enabled: () => pwaRefreshChannelEnabled() || diagnosticModuleEnabled('pwa'),
  });
}

export function getAuthDebugLog() {
  return getDebugLog('auth', {
    enabled: () =>
      readGlobalForceEnable() || pwaRefreshChannelEnabled() || diagnosticModuleEnabled('auth'),
  });
}

let hudReady = false;
/** @type {HTMLElement | null} */
let debugDrawerEl = null;
/** @type {HTMLButtonElement | null} */
let debugDrawerToggleBtn = null;
/** @type {HTMLElement | null} */
let debugCopySinkEl = null;
/** @type {string[]} */
let copySinkLines = [];
let watchdogRaf = 0;
let watchdogLastFrame = 0;

function debugLogBodyEl() {
  return document.querySelector('[data-debug-log-body]');
}

function armDebugCaptureSession() {
  try {
    sessionStorage.setItem(LS_DRAWER_SESSION, '1');
    sessionStorage.setItem(LS_FORCE_SESSION, '1');
    sessionStorage.setItem('reave:diag-session', JSON.stringify({ mode: 'on' }));
  } catch {
    /* ignore */
  }
  window.__reaveDiag?.enableAll?.();
  window.__reaveDiag?.installFetchTrace?.();
}

function disarmDebugCaptureSession() {
  try {
    sessionStorage.removeItem(LS_DRAWER_SESSION);
    sessionStorage.removeItem(LS_FORCE_SESSION);
    sessionStorage.removeItem(LS_DRAWER_OPEN);
  } catch {
    /* ignore */
  }
}

function persistCaptureOffPreference(off) {
  try {
    if (off) localStorage.setItem(LS_CAPTURE_OFF, '1');
    else localStorage.removeItem(LS_CAPTURE_OFF);
  } catch {
    /* ignore */
  }
}

function shouldDefaultDebugCaptureOnBoot() {
  if (!hudMountEl()) return false;
  if (globalDisabled()) return false;
  try {
    return localStorage.getItem(LS_CAPTURE_OFF) !== '1';
  } catch {
    return true;
  }
}

function formatCopySinkLine(entry) {
  const detail =
    entry.detail && Object.keys(entry.detail).length ? ` ${JSON.stringify(entry.detail)}` : '';
  return `${entry.at} [${entry.channel}] ${entry.message}${detail}`;
}

function shortenSinkLineForBar(line) {
  const trimmed = String(line || '').trim();
  if (trimmed.length <= SINK_MSG_MAX) return trimmed;
  return `${trimmed.slice(0, SINK_MSG_MAX - 1)}…`;
}

function breadcrumbsExportText() {
  return copySinkLines.join('\n');
}

async function copyBreadcrumbsToClipboard() {
  const text = breadcrumbsExportText();
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    debugCopySinkEl?.classList.add('is-copied');
    window.setTimeout(() => debugCopySinkEl?.classList.remove('is-copied'), 700);
    return true;
  } catch {
    return false;
  }
}

function copySinkTrackEl() {
  return document.getElementById('reave-debug-copy-sink-track');
}

function makeCrumbChip(line, animateIn) {
  const chip = document.createElement('span');
  chip.className = `reave-debug-crumb-chip${animateIn ? ' reave-debug-crumb-chip--new' : ''}`;
  chip.textContent = shortenSinkLineForBar(line);
  chip.title = line;
  return chip;
}

function ensureCopySink() {
  if (typeof document === 'undefined') return null;
  if (debugCopySinkEl) return debugCopySinkEl;

  const root = document.createElement('div');
  root.id = 'reave-debug-copy-sink';
  root.className = 'reave-debug-copy-sink';
  root.hidden = true;
  root.title = 'Tap to copy breadcrumbs to clipboard';

  const track = document.createElement('div');
  track.id = 'reave-debug-copy-sink-track';
  track.className = 'reave-debug-copy-sink-track';
  track.setAttribute('role', 'log');
  track.setAttribute('aria-live', 'polite');
  track.setAttribute('aria-relevant', 'additions');
  root.appendChild(track);

  root.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    void copyBreadcrumbsToClipboard();
  });

  document.body.appendChild(root);
  debugCopySinkEl = root;
  return root;
}

/**
 * @param {boolean} [fullRebuild]
 * @param {boolean} [animateNew]
 */
function renderCopySink(fullRebuild = true, animateNew = false) {
  ensureCopySink();
  const track = copySinkTrackEl();
  if (!track) return;

  if (fullRebuild) {
    track.replaceChildren();
    for (const line of copySinkLines) {
      track.appendChild(makeCrumbChip(line, false));
    }
  } else if (animateNew && copySinkLines.length) {
    track.insertBefore(makeCrumbChip(copySinkLines[0], true), track.firstChild);
    while (track.childElementCount > SINK_MAX_LINES) {
      track.lastElementChild?.remove();
    }
  }

  track.scrollTo({ left: 0, behavior: animateNew ? 'smooth' : 'auto' });
}

/** @param {{ at: string; level: DebugLevel; channel: string; message: string; detail?: Record<string, unknown> }} entry */
function appendCopySinkLine(entry) {
  if (!isDebugModeArmed()) return;
  ensureCopySink();
  copySinkLines.unshift(formatCopySinkLine(entry));
  while (copySinkLines.length > SINK_MAX_LINES) copySinkLines.pop();
  renderCopySink(false, true);
}

function hydrateCopySink() {
  copySinkLines = collectHudEntries()
    .slice(-SINK_MAX_LINES)
    .map(formatCopySinkLine)
    .reverse();
  renderCopySink(true, false);
}

function clearCopySink() {
  copySinkLines = [];
  renderCopySink(true, false);
}

function announceDebugArmedToConsole() {
  try {
    console.warn(CONSOLE_ARM_BANNER);
    console.info('[reave:debug] Filter console with: reave:debug');
  } catch {
    /* ignore */
  }
}

function syncDebugChrome() {
  const armed = isDebugModeArmed();
  if (debugDrawerEl) {
    debugDrawerEl.hidden = true;
    debugDrawerEl.setAttribute('aria-hidden', 'true');
  }
  const sink = ensureCopySink();
  if (sink) {
    sink.hidden = !armed;
    sink.setAttribute('aria-hidden', armed ? 'false' : 'true');
    document.documentElement.classList.toggle('reave-debug-crumb-on', armed);
  }
  debugDrawerToggleBtn?.classList.toggle('is-debug-armed', armed);
  debugDrawerToggleBtn?.classList.remove('is-debug-panel-open');
  debugDrawerToggleBtn?.setAttribute('aria-expanded', armed ? 'true' : 'false');
}

function ensureDebugDrawer() {
  if (typeof document === 'undefined') return null;
  if (debugDrawerEl) return debugDrawerEl;

  const root = document.createElement('div');
  root.id = 'reave-debug-drawer';
  root.className = 'reave-debug-drawer is-collapsed';
  root.hidden = true;
  root.setAttribute('aria-hidden', 'true');

  const panel = document.createElement('aside');
  panel.className = 'reave-debug-drawer-panel';
  panel.setAttribute('aria-label', 'Debug feed');

  const collapsedTab = document.createElement('button');
  collapsedTab.type = 'button';
  collapsedTab.className = 'reave-debug-drawer-tab';
  collapsedTab.title = 'Show debug feed';
  collapsedTab.setAttribute('aria-label', 'Expand debug feed');
  collapsedTab.innerHTML =
    '<span class="reave-debug-drawer-tab-label">LOG</span><span class="reave-debug-drawer-tab-pulse" aria-hidden="true"></span>';
  collapsedTab.addEventListener('click', () => setDebugPanelExpanded(true));

  const header = document.createElement('div');
  header.className = 'reave-debug-drawer-header';

  const title = document.createElement('div');
  title.className = 'reave-debug-drawer-title';
  title.textContent = 'Debug feed';

  const actions = document.createElement('div');
  actions.className = 'reave-debug-drawer-actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'reave-debug-drawer-action';
  copyBtn.textContent = 'Copy';
  copyBtn.addEventListener('click', async () => {
    const ok = await copyAllDebugText();
    copyBtn.textContent = ok ? 'Copied' : 'Failed';
    window.setTimeout(() => {
      copyBtn.textContent = 'Copy';
    }, 1600);
  });

  const collapseBtn = document.createElement('button');
  collapseBtn.type = 'button';
  collapseBtn.className = 'reave-debug-drawer-action';
  collapseBtn.textContent = 'Hide';
  collapseBtn.addEventListener('click', () => setDebugPanelExpanded(false));

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'reave-debug-drawer-action reave-debug-drawer-action--stop';
  stopBtn.textContent = 'Stop';
  stopBtn.addEventListener('click', () => setDebugModeArmed(false));

  actions.append(copyBtn, collapseBtn, stopBtn);
  header.append(title, actions);

  const scroll = document.createElement('div');
  scroll.className = 'reave-debug-drawer-scroll';
  scroll.id = 'reave-debug-log-hud-panel';

  const body = document.createElement('div');
  body.dataset.debugLogBody = '1';
  scroll.appendChild(body);

  panel.append(collapsedTab, header, scroll);
  root.appendChild(panel);
  document.body.appendChild(root);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isDebugPanelExpanded()) {
      e.preventDefault();
      setDebugPanelExpanded(false);
    }
  });
  debugDrawerEl = root;
  return root;
}

/** @returns {Array<{ at: string; level: DebugLevel; channel: string; message: string; detail?: Record<string, unknown> }>} */
function collectHudEntries() {
  /** @type {Array<{ at: string; level: DebugLevel; channel: string; message: string; detail?: Record<string, unknown> }>} */
  const merged = [];
  const seen = new Set();

  const push = (entry) => {
    if (!entry?.at) return;
    const key = `${entry.at}|${entry.channel}|${entry.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(entry);
  };

  for (const e of readPersistedBuffer()) {
    push({
      at: String(e.at),
      level: e.level || 'info',
      channel: String(e.channel || 'log'),
      message: String(e.message || ''),
      detail: e.detail,
    });
  }

  const trace = readJsonLocal(LS_DIAG_BUFFER, []);
  if (Array.isArray(trace)) {
    for (const e of trace) {
      if (!e?.module || !e?.fn) continue;
      const depth = Number(e.depth) || 0;
      const indent = '  '.repeat(depth);
      const arrow =
        e.kind === 'enter' ? '→' : e.kind === 'leave' ? '←' : e.kind === 'event' ? '•' : '·';
      const ms = e.ms != null ? ` ${e.ms}ms` : '';
      const msg = e.message ? ` ${e.message}` : '';
      push({
        at: typeof e.at === 'string' ? e.at : new Date().toISOString(),
        level: 'trace',
        channel: String(e.module),
        message: `${indent}${arrow} ${e.fn}${ms}${msg}`,
      });
    }
  }

  for (const log of channels.values()) {
    for (const e of log.entries()) push(e);
  }

  merged.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return merged.slice(-HUD_MAX_ROWS);
}

function hydrateDebugLogBody() {
  const body = debugLogBodyEl();
  if (!body) return;
  body.replaceChildren();
  for (const entry of collectHudEntries()) {
    body.appendChild(makeHudRowEl(entry));
  }
  body.parentElement && (body.parentElement.scrollTop = body.parentElement.scrollHeight);
}

/** @param {{ at: string; level: DebugLevel; channel: string; message: string; detail?: Record<string, unknown> }} entry */
function makeHudRowEl(entry) {
  const row = document.createElement('div');
  row.className = 'reave-debug-drawer-line';
  const detail =
    entry.detail && Object.keys(entry.detail).length ? ` ${JSON.stringify(entry.detail)}` : '';
  row.textContent = `${entry.at.slice(11, 19)} [${entry.channel}] ${entry.message}${detail}`;
  row.style.color = levelColor(entry.level || 'info');
  return row;
}

function startMainThreadWatchdog() {
  if (watchdogRaf) return;
  watchdogLastFrame = performance.now();
  const log = getDebugLog('watchdog', { enabled: () => debugDrawerSessionActive() || readGlobalForceEnable() });
  const loop = (t) => {
    const gap = t - watchdogLastFrame;
    if (gap >= WATCHDOG_GAP_MS) {
      log.warn(`main thread gap ${Math.round(gap)}ms`, { gapMs: Math.round(gap) });
    }
    watchdogLastFrame = t;
    watchdogRaf = requestAnimationFrame(loop);
  };
  watchdogRaf = requestAnimationFrame(loop);
}

function stopMainThreadWatchdog() {
  if (!watchdogRaf) return;
  cancelAnimationFrame(watchdogRaf);
  watchdogRaf = 0;
}

export function isDebugModeArmed() {
  return debugDrawerSessionActive();
}

export function isDebugPanelExpanded() {
  try {
    return sessionStorage.getItem(LS_DRAWER_OPEN) === '1';
  } catch {
    return false;
  }
}

/** @deprecated use isDebugPanelExpanded */
export function isDebugDrawerOpen() {
  return isDebugModeArmed() && isDebugPanelExpanded();
}

export function setDebugModeArmed(armed) {
  if (armed) {
    persistCaptureOffPreference(false);
    ensureCopySink();
    armDebugCaptureSession();
    hydrateCopySink();
    announceDebugArmedToConsole();
    startMainThreadWatchdog();
    syncDebugChrome();
    getDebugLog('debug-mode', { enabled: () => true }).event('debug capture armed');
  } else {
    persistCaptureOffPreference(true);
    stopMainThreadWatchdog();
    disarmDebugCaptureSession();
    clearCopySink();
    syncDebugChrome();
    try {
      console.info('[reave:debug] stopped');
    } catch {
      /* ignore */
    }
  }
}

export function setDebugPanelExpanded(expanded) {
  if (!isDebugModeArmed()) {
    if (expanded) setDebugModeArmed(true);
    else return;
  }
  ensureDebugDrawer();
  try {
    if (expanded) sessionStorage.setItem(LS_DRAWER_OPEN, '1');
    else sessionStorage.removeItem(LS_DRAWER_OPEN);
  } catch {
    /* ignore */
  }
  hydrateDebugLogBody();
  syncDebugChrome();
  if (expanded) {
    getDebugLog('debug-mode', { enabled: () => true }).event('debug panel expanded');
  }
}

export function toggleDebugModeArmed() {
  setDebugModeArmed(!isDebugModeArmed());
}

export function toggleDebugPanelExpanded() {
  setDebugPanelExpanded(!isDebugPanelExpanded());
}

/** Footer DBG toggles breadcrumb bar + capture on/off. */
export function onFooterDebugBtnClick() {
  toggleDebugModeArmed();
}

/** @deprecated use setDebugPanelExpanded / setDebugModeArmed */
export function setDebugDrawerOpen(open) {
  if (open) {
    setDebugModeArmed(true);
    setDebugPanelExpanded(true);
  } else {
    setDebugPanelExpanded(false);
  }
}

/** @deprecated */
export function toggleDebugDrawer() {
  onFooterDebugBtnClick();
}

function restoreDebugModeFromSession() {
  try {
    if (sessionStorage.getItem(LS_DRAWER_SESSION) !== '1') return;
    setDebugModeArmed(true);
  } catch {
    /* ignore */
  }
}

function ensureHudShell() {
  if (typeof document === 'undefined') return null;
  if (document.getElementById('reave-debug-log-hud')) {
    return document.getElementById('reave-debug-log-hud');
  }

  const mount = hudMountEl();
  const inFooter = Boolean(mount);
  if (!inFooter && !shouldShowDebugHud()) return null;

  if (!inFooter) ensureDebugDrawer();

  const hud = document.createElement('div');
  hud.id = 'reave-debug-log-hud';
  if (inFooter) {
    hud.className = 'reave-debug-log-hud-in-footer';
  } else {
    hud.style.cssText = 'position:fixed;left:0.65rem;bottom:0.65rem;z-index:99997;';
  }

  const hit = document.createElement('div');
  hit.className = inFooter ? 'reave-debug-log-hud-hit' : '';
  if (!inFooter) hit.style.cssText = 'position:relative;display:inline-flex;';

  const panel = document.createElement('div');
  panel.id = 'reave-debug-log-hud-flyout';
  panel.setAttribute('aria-hidden', 'true');
  if (inFooter) {
    panel.hidden = true;
  } else {
    panel.style.cssText =
      'position:absolute;left:0;bottom:calc(100% + 0.35rem);width:min(26rem,calc(100vw - 1.3rem));max-height:42vh;overflow:auto;padding:0.45rem 0.55rem;border-radius:8px;' +
      'background:rgba(15,23,42,0.96);color:#e2e8f0;font:500 0.68rem/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;' +
      'border:1px solid rgba(148,163,184,0.35);box-shadow:0 8px 24px rgba(0,0,0,0.35);' +
      'opacity:0;visibility:hidden;transform:translateY(4px);transition:opacity 0.15s ease,visibility 0.15s ease,transform 0.15s ease;pointer-events:none;';
  }

  const title = document.createElement('div');
  title.textContent = 'debug · trace log';
  if (!inFooter) title.style.cssText = 'font-weight:700;margin-bottom:0.25rem;color:#93c5fd;';
  panel.appendChild(title);

  const flyoutBody = document.createElement('div');
  flyoutBody.dataset.debugLogFlyout = '1';
  panel.appendChild(flyoutBody);

  const btn = document.createElement('button');
  btn.type = 'button';
  if (inFooter) {
    btn.title = 'Toggle debug breadcrumbs bar + console (tap before reproducing a freeze)';
    btn.className = 'footer-nav-btn reave-debug-log-hud-btn';
  } else {
    btn.title = 'Debug/trace log — hover to expand; double-click to copy';
    btn.style.cssText =
      'display:flex;align-items:center;justify-content:center;width:2.25rem;height:2.25rem;padding:0;border-radius:999px;' +
      'border:1px solid rgba(148,163,184,0.35);background:rgba(15,23,42,0.88);color:#a5b4fc;cursor:pointer;' +
      'box-shadow:0 4px 14px rgba(0,0,0,0.28);font:700 0.62rem/1 ui-monospace,monospace;';
  }
  btn.setAttribute('aria-label', 'Debug log');
  btn.setAttribute('aria-expanded', 'false');
  btn.textContent = inFooter ? 'DBG' : '⌁';
  debugDrawerToggleBtn = btn;

  if (inFooter) {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      onFooterDebugBtnClick();
    });
  } else {
    const showPanel = () => {
      panel.style.opacity = '1';
      panel.style.visibility = 'visible';
      panel.style.transform = 'translateY(0)';
      panel.style.pointerEvents = 'auto';
      panel.setAttribute('aria-hidden', 'false');
      btn.setAttribute('aria-expanded', 'true');
    };
    const hidePanel = () => {
      panel.style.opacity = '0';
      panel.style.visibility = 'hidden';
      panel.style.transform = 'translateY(4px)';
      panel.style.pointerEvents = 'none';
      panel.setAttribute('aria-hidden', 'true');
      btn.setAttribute('aria-expanded', 'false');
    };
    hit.addEventListener('mouseenter', showPanel);
    hit.addEventListener('mouseleave', hidePanel);
    hit.addEventListener('focusin', showPanel);
    hit.addEventListener('focusout', (e) => {
      if (!hit.contains(e.relatedTarget)) hidePanel();
    });
    btn.addEventListener('click', () => onFooterDebugBtnClick());
  }

  btn.addEventListener('dblclick', async (e) => {
    e.preventDefault();
    const ok = await copyAllDebugText();
    btn.title = ok ? 'Copied debug log to clipboard' : 'Copy failed — see console';
  });

  if (!inFooter) hit.appendChild(panel);
  hit.appendChild(btn);
  hud.appendChild(hit);
  (mount || document.body)?.appendChild(hud);
  hudReady = true;
  restoreDebugModeFromSession();
  return hud;
}

/** @param {{ at: string; level: DebugLevel; channel: string; message: string; detail?: Record<string, unknown> }} entry */
function appendHudRow(entry) {
  ensureHudShell();
  const body = debugLogBodyEl();
  if (!body) return;
  const scroll = body.parentElement;
  while (body.childElementCount >= HUD_MAX_ROWS) {
    body.firstElementChild?.remove();
  }
  body.appendChild(makeHudRowEl(entry));
  appendCopySinkLine(entry);
  if (scroll && isDebugModeArmed()) {
    scroll.scrollTop = scroll.scrollHeight;
  }
  const flyout = document.querySelector('[data-debug-log-flyout]');
  if (flyout) {
    while (flyout.childElementCount >= HUD_MAX_ROWS) {
      flyout.firstElementChild?.remove();
    }
    flyout.appendChild(makeHudRowEl(entry));
    flyout.scrollTop = flyout.scrollHeight;
  }
}

function formatPersistedLines(entries) {
  return entries
    .map((e) => {
      const base = `${e.at} [${e.channel}/${e.level}] ${e.message}`;
      return e.detail ? `${base} ${JSON.stringify(e.detail)}` : base;
    })
    .join('\n');
}

function readDiagnosticPersistedLines() {
  const trace = readJsonLocal(LS_DIAG_BUFFER, []);
  if (!Array.isArray(trace) || !trace.length) return '';
  return trace
    .map((e) => {
      const depth = Number(e.depth) || 0;
      const indent = '  '.repeat(depth);
      const arrow =
        e.kind === 'enter' ? '→' : e.kind === 'leave' ? '←' : e.kind === 'event' ? '•' : '·';
      const ms = e.ms != null ? ` ${e.ms}ms` : '';
      const msg = e.message ? ` ${e.message}` : '';
      const rest = { ...e };
      delete rest.at;
      delete rest.module;
      delete rest.fn;
      delete rest.kind;
      delete rest.depth;
      delete rest.ms;
      delete rest.message;
      const tail = Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : '';
      return `${e.at} [trace/${e.module}] ${indent}${arrow} ${e.fn}${ms}${msg}${tail}`;
    })
    .join('\n');
}

export function exportAllDebugText() {
  const diagLines = readDiagnosticPersistedLines();
  const persisted = readPersistedBuffer();
  if (persisted.length || diagLines) {
    const parts = [];
    if (diagLines) parts.push('--- diagnostic trace ---\n' + diagLines);
    if (persisted.length) parts.push('--- log ---\n' + formatPersistedLines(persisted));
    return parts.join('\n\n');
  }
  const lines = [];
  for (const log of channels.values()) {
    lines.push(...log.entries());
  }
  lines.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return lines
    .map((e) => {
      const base = `${e.at} [${e.channel}/${e.level}] ${e.message}`;
      return e.detail ? `${base} ${JSON.stringify(e.detail)}` : base;
    })
    .join('\n');
}

export async function copyAllDebugText() {
  try {
    await navigator.clipboard.writeText(exportAllDebugText());
    return true;
  } catch {
    return false;
  }
}

export function clearPersistedDebugLog() {
  try {
    localStorage.removeItem(LS_PERSIST_KEY);
  } catch {
    /* ignore */
  }
}

function bootFooterDebugHud() {
  if (!hudMountEl()) return;
  ensureHudShell();
  if (shouldDefaultDebugCaptureOnBoot() && !isDebugModeArmed()) {
    setDebugModeArmed(true);
  }
}

if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootFooterDebugHud, { once: true });
  } else {
    bootFooterDebugHud();
  }

  window.__reaveDebugLog = {
    get: getDebugLog,
    pwa: getPwaRefreshLog,
    auth: getAuthDebugLog,
    exportAll: exportAllDebugText,
    copyAll: copyAllDebugText,
    copyBreadcrumbs: copyBreadcrumbsToClipboard,
    clearPersisted: clearPersistedDebugLog,
    ensureHud: ensureHudShell,
    arm: () => setDebugModeArmed(true),
    disarm: () => setDebugModeArmed(false),
    toggleArm: toggleDebugModeArmed,
    isArmed: isDebugModeArmed,
    expandPanel: () => setDebugPanelExpanded(true),
    collapsePanel: () => setDebugPanelExpanded(false),
    togglePanel: toggleDebugPanelExpanded,
    isPanelExpanded: isDebugPanelExpanded,
    openDrawer: () => {
      setDebugModeArmed(true);
      setDebugPanelExpanded(true);
    },
    closeDrawer: () => setDebugPanelExpanded(false),
    toggleDrawer: onFooterDebugBtnClick,
    isDrawerOpen: isDebugDrawerOpen,
    /** Full call trace API lives on window.__reaveDiag (reave-diagnostic.js). */
    diag: () => window.__reaveDiag,
  };
}

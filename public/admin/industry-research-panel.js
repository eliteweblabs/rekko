/**
 * Industry Trend Posts — client watchlists + draft queue.
 */
import {
  initSidebarLayout,
  syncAdminSplitView,
  attachIosPullToRefresh,
  createBrandBtn,
  createIosIconBtn,
} from './admin-ui.js?v=20261222a';
import { escHtml, adminFetch, readAdminJson, mountPanelSkeleton } from './shared.js?v=20260810a';
import { osAlert } from './os-dialog.js?v=20260826a';

const state = {
  view: 'drafts',
  filter: 'inbox',
  watchlists: [],
  drafts: [],
  summary: {},
  activeDraftId: null,
  activeWatchlistId: null,
  editingWatchlist: false,
};

const CADENCE_LABELS = { day: 'Daily', week: 'Weekly', month: 'Monthly' };
const STATUS_LABELS = {
  draft: 'Draft',
  approved: 'Approved',
  pushed: 'Saved to site',
  dismissed: 'Dismissed',
};

export function initIndustryResearchPanel(_deps) {
  /* reserved */
}

function rootEl() {
  return document.getElementById('trend-posts-panel');
}

function activeDraft() {
  return state.drafts.find((d) => d.id === state.activeDraftId) || null;
}

function activeWatchlist() {
  return state.watchlists.find((w) => w.id === state.activeWatchlistId) || null;
}

function watchlistForDraft(draft) {
  return state.watchlists.find((w) => w.id === draft?.watchlistId) || null;
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

function renderWatchlistForm(row) {
  const w = row || {
    clientName: '',
    industry: '',
    keywords: [],
    cadence: 'week',
    siteUrl: '',
    websiteRepo: '',
    delivery: 'copy',
    voiceNotes: '',
    enabled: true,
  };
  return (
    `<section class="tp-form prof-card">` +
    `<h3 class="tp-form-title">${row ? 'Edit watchlist' : 'New watchlist'}</h3>` +
    `<label class="prof-field"><span class="prof-label">Client name</span>` +
    `<input id="tp-client" class="prof-input" value="${escHtml(w.clientName || '')}" /></label>` +
    `<label class="prof-field"><span class="prof-label">Industry</span>` +
    `<input id="tp-industry" class="prof-input" value="${escHtml(w.industry || '')}" placeholder="plumbing" /></label>` +
    `<label class="prof-field"><span class="prof-label">Keywords (one per line)</span>` +
    `<textarea id="tp-keywords" class="prof-input prof-textarea" rows="4">${escHtml((w.keywords || []).join('\n'))}</textarea></label>` +
    `<label class="prof-field"><span class="prof-label">Cadence</span>` +
    `<select id="tp-cadence" class="prof-input">` +
    ['day', 'week', 'month']
      .map((c) => `<option value="${c}"${w.cadence === c ? ' selected' : ''}>${CADENCE_LABELS[c]}</option>`)
      .join('') +
    `</select></label>` +
    `<label class="prof-field"><span class="prof-label">Client site URL</span>` +
    `<input id="tp-site" class="prof-input" value="${escHtml(w.siteUrl || '')}" placeholder="https://example.com" /></label>` +
    `<label class="prof-field"><span class="prof-label">Website repo</span>` +
    `<input id="tp-repo" class="prof-input" value="${escHtml(w.websiteRepo || '')}" placeholder="eliteweblabs/client-site" /></label>` +
    `<label class="prof-field"><span class="prof-label">After review</span>` +
    `<select id="tp-delivery" class="prof-input">` +
    `<option value="copy"${w.delivery !== 'github' ? ' selected' : ''}>Copy / export</option>` +
    `<option value="github"${w.delivery === 'github' ? ' selected' : ''}>Save draft file to site repo</option>` +
    `</select></label>` +
    `<label class="prof-field"><span class="prof-label">Voice notes</span>` +
    `<textarea id="tp-voice" class="prof-input prof-textarea" rows="3">${escHtml(w.voiceNotes || '')}</textarea></label>` +
    `<label class="prof-check-row"><input type="checkbox" id="tp-enabled"${w.enabled !== false ? ' checked' : ''} /><span>Run on schedule</span></label>` +
    `<div class="tp-form-actions" id="tp-form-actions"></div>` +
    `</section>`
  );
}

function renderWatchlistRow(row) {
  const active = row.id === state.activeWatchlistId ? ' tp-row--active' : '';
  const last = row.lastRunAt
    ? `${formatDate(row.lastRunAt)}${row.lastRunError ? ` — ${row.lastRunError}` : ''}`
    : 'Not run yet';
  return (
    `<button type="button" class="tp-row${active}" data-watchlist-id="${escHtml(row.id)}">` +
    `<span class="tp-row-main">` +
    `<strong>${escHtml(row.clientName)}</strong>` +
    `<span class="tp-row-meta">${escHtml(row.industry || 'No industry')} · ${escHtml(CADENCE_LABELS[row.cadence] || row.cadence)}${row.enabled ? '' : ' · paused'}</span>` +
    `<span class="tp-row-snippet">${escHtml((row.keywords || []).join(', ') || 'No keywords')}</span>` +
    `</span>` +
    `<span class="tp-row-date">${escHtml(last)}</span>` +
    `</button>`
  );
}

function renderDraftRow(draft) {
  const active = draft.id === state.activeDraftId ? ' tp-row--active' : '';
  const client = watchlistForDraft(draft)?.clientName || 'Client';
  return (
    `<button type="button" class="tp-row${active}" data-draft-id="${escHtml(draft.id)}">` +
    `<span class="tp-row-main">` +
    `<strong>${escHtml(draft.title)}</strong>` +
    `<span class="tp-row-meta">${escHtml(client)} · ${escHtml(STATUS_LABELS[draft.status] || draft.status)}</span>` +
    `<span class="tp-row-snippet">${escHtml(draft.excerpt || draft.body.slice(0, 90))}</span>` +
    `</span>` +
    `<span class="tp-row-date">${escHtml(formatDate(draft.createdAt))}</span>` +
    `</button>`
  );
}

function renderDraftDetail(draft) {
  if (!draft) {
    return `<div class="de-pane-empty-body"><p>Select a draft, or add a client watchlist.</p></div>`;
  }
  const client = watchlistForDraft(draft);
  const sources = (draft.sources || [])
    .map(
      (s) =>
        `<li><a href="${escHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escHtml(s.title || s.url)}</a>` +
        (s.snippet ? `<span class="tp-source-snippet">${escHtml(s.snippet)}</span>` : '') +
        `</li>`,
    )
    .join('');
  return (
    `<div class="tp-detail">` +
    `<header class="tp-detail-head">` +
    `<h2>${escHtml(draft.title)}</h2>` +
    `<p class="prof-hint">${escHtml(client?.clientName || 'Client')} · ${escHtml(formatDate(draft.createdAt))} · ${escHtml(STATUS_LABELS[draft.status] || draft.status)}</p>` +
    `</header>` +
    `<label class="prof-field"><span class="prof-label">Title</span>` +
    `<input id="tp-draft-title" class="prof-input" value="${escHtml(draft.title)}" /></label>` +
    `<label class="prof-field"><span class="prof-label">Excerpt</span>` +
    `<textarea id="tp-draft-excerpt" class="prof-input prof-textarea" rows="2">${escHtml(draft.excerpt || '')}</textarea></label>` +
    `<label class="prof-field"><span class="prof-label">Body</span>` +
    `<textarea id="tp-draft-body" class="prof-input prof-textarea" rows="14">${escHtml(draft.body || '')}</textarea></label>` +
    (sources ? `<div class="tp-sources"><h3>Sources</h3><ul>${sources}</ul></div>` : '') +
    (draft.pushCommitUrl
      ? `<p class="prof-hint">Saved to ${escHtml(draft.pushRepo || '')} · <a href="${escHtml(draft.pushCommitUrl)}" target="_blank" rel="noopener noreferrer">commit</a></p>`
      : '') +
    (draft.pushError ? `<p class="prof-hint">${escHtml(draft.pushError)}</p>` : '') +
    `<div class="tp-detail-actions" id="tp-draft-actions"></div>` +
    `</div>`
  );
}

function renderWatchlistDetail(row) {
  if (state.editingWatchlist || !row) return renderWatchlistForm(row);
  const last = row.lastRunAt
    ? `Last run: ${formatDate(row.lastRunAt)}${row.lastRunError ? ` — ${row.lastRunError}` : row.lastRunNote ? ` — ${row.lastRunNote}` : ''}`
    : 'Not run yet.';
  return (
    `<div class="tp-detail">` +
    `<header class="tp-detail-head">` +
    `<h2>${escHtml(row.clientName)}</h2>` +
    `<p class="prof-hint">${escHtml(row.industry || 'No industry')} · ${escHtml(CADENCE_LABELS[row.cadence] || row.cadence)}</p>` +
    `</header>` +
    `<p>${escHtml((row.keywords || []).join(', ') || 'No keywords yet.')}</p>` +
    `<p class="prof-hint">${escHtml(row.siteUrl || 'No site URL')} · ${escHtml(row.websiteRepo || 'Copy only')}</p>` +
    `<p class="prof-hint">${escHtml(last)}</p>` +
    `<div class="tp-detail-actions" id="tp-watch-actions"></div>` +
    `</div>`
  );
}

function renderPanel() {
  const root = rootEl();
  if (!root) return;

  const listHtml =
    state.view === 'watchlists'
      ? state.watchlists.length
        ? state.watchlists.map(renderWatchlistRow).join('')
        : '<p class="prof-hint tp-empty">Add a client watchlist to start researching.</p>'
      : state.drafts.length
        ? state.drafts.map(renderDraftRow).join('')
        : '<p class="prof-hint tp-empty">No drafts yet. Add a watchlist and run research.</p>';

  const paneHtml =
    state.view === 'watchlists'
      ? renderWatchlistDetail(state.editingWatchlist && !state.activeWatchlistId ? null : activeWatchlist())
      : renderDraftDetail(activeDraft());

  root.innerHTML =
    `<div class="tp-layout ch-split">` +
    `<div class="ch-sidebar tp-sidebar">` +
    `<div class="tp-sidebar-head">` +
    `<h1 class="prof-title">Trend Posts</h1>` +
    `<p class="prof-subtitle">Industry research drafts for client sites. Review here, then copy or save a draft file to the site repo.</p>` +
    `<div class="tp-toolbar">` +
    `<span class="tp-summary">${Number(state.summary.inbox ?? 0)} open · ${Number(state.summary.watchlists ?? 0)} clients</span>` +
    `<div class="tp-toolbar-btns" id="tp-toolbar-btns"></div>` +
    `</div>` +
    `<div class="tp-tabs">` +
    `<button type="button" class="tp-tab${state.view === 'drafts' ? ' tp-tab--active' : ''}" data-view="drafts">Drafts</button>` +
    `<button type="button" class="tp-tab${state.view === 'watchlists' ? ' tp-tab--active' : ''}" data-view="watchlists">Watchlists</button>` +
    `</div>` +
    `<div class="tp-list" id="tp-list">${listHtml}</div>` +
    `</div>` +
    `<div class="ch-pane tp-pane" id="tp-detail-pane">${paneHtml}</div>` +
    `</div>`;

  mountChrome(root);
  bindEvents(root);
  initSidebarLayout();
  syncAdminSplitView('trend-posts');
}

function mountChrome(root) {
  const toolbar = root.querySelector('#tp-toolbar-btns');
  if (toolbar) {
    toolbar.appendChild(
      createIosIconBtn({
        iconKey: 'plus',
        label: 'New watchlist',
        onClick: () => {
          state.view = 'watchlists';
          state.activeWatchlistId = null;
          state.editingWatchlist = true;
          renderPanel();
        },
      }),
    );
    toolbar.appendChild(
      createBrandBtn({
        variant: 'glass',
        label: 'Run due',
        onClick: () => runResearch(null),
      }),
    );
  }

  const formActions = root.querySelector('#tp-form-actions');
  if (formActions) {
    formActions.appendChild(
      createBrandBtn({
        variant: 'filled',
        label: 'Save watchlist',
        onClick: () => saveWatchlist(root),
      }),
    );
    formActions.appendChild(
      createBrandBtn({
        variant: 'glass',
        label: 'Cancel',
        onClick: () => {
          state.editingWatchlist = false;
          renderPanel();
        },
      }),
    );
  }

  const watchActions = root.querySelector('#tp-watch-actions');
  const watch = activeWatchlist();
  if (watchActions && watch) {
    watchActions.appendChild(
      createBrandBtn({
        variant: 'filled',
        label: 'Run now',
        onClick: () => runResearch(watch.id),
      }),
    );
    watchActions.appendChild(
      createBrandBtn({
        variant: 'glass',
        label: 'Edit',
        onClick: () => {
          state.editingWatchlist = true;
          renderPanel();
        },
      }),
    );
    watchActions.appendChild(
      createBrandBtn({
        variant: 'danger',
        label: 'Delete',
        onClick: () => deleteWatchlist(watch.id),
      }),
    );
  }

  const draftActions = root.querySelector('#tp-draft-actions');
  const draft = activeDraft();
  if (draftActions && draft) {
    draftActions.appendChild(
      createBrandBtn({
        variant: 'filled',
        label: 'Save edits',
        onClick: () => saveDraft(root, draft.id),
      }),
    );
    draftActions.appendChild(
      createBrandBtn({
        variant: 'glass',
        label: 'Copy',
        onClick: () => copyDraft(root, draft),
      }),
    );
    const client = watchlistForDraft(draft);
    if (client?.websiteRepo) {
      draftActions.appendChild(
        createBrandBtn({
          variant: 'glass',
          label: 'Save to site repo',
          onClick: () => pushDraft(root, draft.id),
        }),
      );
    }
    draftActions.appendChild(
      createBrandBtn({
        variant: 'danger',
        label: 'Dismiss',
        onClick: () => dismissDraft(draft.id),
      }),
    );
  }
}

async function apiGet() {
  const res = await adminFetch(`/api/admin/industry-research?status=${encodeURIComponent(state.filter)}`, {
    cache: 'no-store',
  });
  return readAdminJson(res);
}

async function apiPost(body) {
  const res = await adminFetch('/api/admin/industry-research', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readAdminJson(res);
}

function applyPayload(data) {
  state.watchlists = data.watchlists || [];
  state.drafts = data.drafts || [];
  state.summary = data.summary || state.summary;
}

async function saveWatchlist(root) {
  try {
    const data = await apiPost({
      action: 'save_watchlist',
      id: state.activeWatchlistId || undefined,
      clientName: root.querySelector('#tp-client')?.value ?? '',
      industry: root.querySelector('#tp-industry')?.value ?? '',
      keywords: root.querySelector('#tp-keywords')?.value ?? '',
      cadence: root.querySelector('#tp-cadence')?.value ?? 'week',
      siteUrl: root.querySelector('#tp-site')?.value ?? '',
      websiteRepo: root.querySelector('#tp-repo')?.value ?? '',
      delivery: root.querySelector('#tp-delivery')?.value ?? 'copy',
      voiceNotes: root.querySelector('#tp-voice')?.value ?? '',
      enabled: !!root.querySelector('#tp-enabled')?.checked,
    });
    if (!data.ok) throw new Error(data.error || 'Save failed');
    applyPayload(data);
    state.activeWatchlistId = data.watchlist?.id ?? state.activeWatchlistId;
    state.editingWatchlist = false;
    osAlert('Watchlist saved.', 'success');
    renderPanel();
  } catch (e) {
    osAlert(e.message || 'Save failed', 'error');
  }
}

async function deleteWatchlist(id) {
  try {
    const data = await apiPost({ action: 'delete_watchlist', id });
    if (!data.ok) throw new Error(data.error || 'Delete failed');
    applyPayload(data);
    state.activeWatchlistId = state.watchlists[0]?.id ?? null;
    osAlert('Watchlist deleted.', 'success');
    renderPanel();
  } catch (e) {
    osAlert(e.message || 'Delete failed', 'error');
  }
}

async function runResearch(watchlistId) {
  try {
    const data = await apiPost({ action: 'run', watchlistId: watchlistId || undefined });
    if (!data.ok && data.error) throw new Error(data.error);
    applyPayload(data);
    state.view = 'drafts';
    state.filter = 'inbox';
    state.activeDraftId = state.drafts[0]?.id ?? null;
    const drafted = Number(data.result?.drafted ?? 0);
    osAlert(drafted ? `Wrote ${drafted} draft${drafted === 1 ? '' : 's'}.` : data.result?.skipped || 'No new drafts.', drafted ? 'success' : 'info');
    renderPanel();
  } catch (e) {
    osAlert(e.message || 'Research failed', 'error');
  }
}

async function saveDraft(root, id) {
  try {
    const data = await apiPost({
      action: 'update_draft',
      id,
      title: root.querySelector('#tp-draft-title')?.value ?? '',
      excerpt: root.querySelector('#tp-draft-excerpt')?.value ?? '',
      body: root.querySelector('#tp-draft-body')?.value ?? '',
    });
    if (!data.ok) throw new Error(data.error || 'Save failed');
    applyPayload(data);
    osAlert('Draft saved.', 'success');
    renderPanel();
  } catch (e) {
    osAlert(e.message || 'Save failed', 'error');
  }
}

async function copyDraft(root, draft) {
  const title = root.querySelector('#tp-draft-title')?.value ?? draft.title;
  const body = root.querySelector('#tp-draft-body')?.value ?? draft.body;
  try {
    await navigator.clipboard.writeText(`${title}\n\n${body}`);
    osAlert('Copied draft.', 'success');
  } catch {
    osAlert('Could not copy.', 'error');
  }
}

async function pushDraft(root, id) {
  try {
    const data = await apiPost({
      action: 'push_draft',
      id,
      title: root.querySelector('#tp-draft-title')?.value ?? '',
      excerpt: root.querySelector('#tp-draft-excerpt')?.value ?? '',
      body: root.querySelector('#tp-draft-body')?.value ?? '',
    });
    if (!data.ok) throw new Error(data.error || 'Save to site repo failed');
    applyPayload(data);
    osAlert('Draft file saved to the client site repo.', 'success');
    renderPanel();
  } catch (e) {
    osAlert(e.message || 'Save to site repo failed', 'error');
  }
}

async function dismissDraft(id) {
  try {
    const data = await apiPost({ action: 'update_draft', id, status: 'dismissed' });
    if (!data.ok) throw new Error(data.error || 'Dismiss failed');
    applyPayload(data);
    state.drafts = state.drafts.filter((d) => d.id !== id);
    state.activeDraftId = state.drafts[0]?.id ?? null;
    osAlert('Draft dismissed.', 'success');
    renderPanel();
  } catch (e) {
    osAlert(e.message || 'Dismiss failed', 'error');
  }
}

function bindEvents(root) {
  root.querySelectorAll('.tp-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.view = tab.getAttribute('data-view') === 'watchlists' ? 'watchlists' : 'drafts';
      state.editingWatchlist = false;
      renderPanel();
    });
  });

  root.querySelectorAll('[data-draft-id]').forEach((row) => {
    row.addEventListener('click', () => {
      state.activeDraftId = row.getAttribute('data-draft-id');
      renderPanel();
    });
  });

  root.querySelectorAll('[data-watchlist-id]').forEach((row) => {
    row.addEventListener('click', () => {
      state.activeWatchlistId = row.getAttribute('data-watchlist-id');
      state.editingWatchlist = false;
      renderPanel();
    });
  });

  const list = root.querySelector('#tp-list');
  if (list instanceof HTMLElement) {
    attachIosPullToRefresh(list, () => loadIndustryResearchTab({ keepSelection: true }));
  }
}

export async function loadIndustryResearchTab(opts = {}) {
  const root = rootEl();
  if (!root) return;
  if (!root.querySelector('.tp-layout')) {
    mountPanelSkeleton(root, 'list', 'Loading trend posts…', {
      contentSelector: '.ch-list',
      wrapper: (sk) => `<div class="tp-layout ch-split"><div class="ch-sidebar">${sk}</div><div class="ch-pane"></div></div>`,
    });
  }
  try {
    const data = await apiGet();
    if (!data.ok) throw new Error(data.error || 'Failed to load');
    applyPayload(data);
    if (!opts.keepSelection) {
      state.activeDraftId = state.drafts[0]?.id ?? null;
      state.activeWatchlistId = state.watchlists[0]?.id ?? null;
    } else {
      if (state.activeDraftId && !state.drafts.some((d) => d.id === state.activeDraftId)) {
        state.activeDraftId = state.drafts[0]?.id ?? null;
      }
      if (state.activeWatchlistId && !state.watchlists.some((w) => w.id === state.activeWatchlistId)) {
        state.activeWatchlistId = state.watchlists[0]?.id ?? null;
      }
    }
    renderPanel();
  } catch (e) {
    root.innerHTML =
      `<div class="profile-panel-scroll"><div class="prof-card">` +
      `<h1 class="prof-title">Trend Posts</h1>` +
      `<p class="dash-empty">Could not load: ${escHtml(e.message)}</p></div></div>`;
  }
}

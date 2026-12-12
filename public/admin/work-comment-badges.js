/**
 * work-comment-badges.js
 *
 * Handles all client-comment notification UI:
 *   - Footer badge on the Projects nav button (#footer-work-badge)
 *   - Urgent dashboard banner (matches the email urgent alert format)
 *   - Per-row count bubble on each project list item
 *   - Auto-clear on ack (when staff opens the comments section)
 *
 * Self-polls /api/admin/badges every 60 s, reads pendingComments,
 * pendingCommentsBySlug, pendingCommentsFirst from the response.
 *
 * Auto-clear: work-panel.js dispatches a "work-comments-acked" CustomEvent
 * on `document` with detail { slug } when the comment ack POST succeeds.
 */

const BANNER_ATTR = 'data-work-comment-banner';
const ROW_BADGE_CLASS = 'wk-comment-count-badge';
const BANNER_DEDUP_ATTR = 'data-wc-banner-active';
const POLL_MS = 60_000;

/** Current known state — updated each poll cycle. */
let _pendingCount = 0;
let _bySlug = {};
let _first = null;
let _pollTimer = null;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isDashboardActive() {
  return (
    !!document.querySelector('.dash-scroll') ||
    !!document.querySelector('.admin-panel[data-panel="dashboard"].is-active')
  );
}

function getDashScroll() {
  return (
    document.querySelector('.dash-scroll') ||
    document.querySelector('.admin-panel[data-panel="dashboard"] .panel-scroll') ||
    document.querySelector('[data-panel="dashboard"]')
  );
}

// ---------------------------------------------------------------------------
// Footer badge
// ---------------------------------------------------------------------------

function renderWorkFooterBadge(n) {
  const badge = document.getElementById('footer-work-badge');
  const btn = document.getElementById('footer-nav-work');
  if (!badge || !btn) return;

  if (n > 0) {
    badge.hidden = false;
    badge.textContent = n > 99 ? '99+' : String(n);
    btn.setAttribute('aria-label', `Projects (${n} unread comment${n === 1 ? '' : 's'})`);
  } else {
    badge.hidden = true;
    badge.textContent = '0';
    btn.setAttribute('aria-label', 'Projects');
  }
}

// ---------------------------------------------------------------------------
// Per-row badges in the work list
// ---------------------------------------------------------------------------

function syncWorkRowBadges(bySlug) {
  document.querySelectorAll('[data-slug]').forEach((row) => {
    const slug = row.dataset.slug;
    if (!slug) return;

    const count = bySlug[slug] ?? 0;
    let badge = row.querySelector(`.${ROW_BADGE_CLASS}`);

    if (count > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = `${ROW_BADGE_CLASS} count-badge count-badge--xs`;
        // Inject after ch-item-date inside ch-item-row
        const dateEl = row.querySelector('.ch-item-date');
        if (dateEl) {
          dateEl.after(badge);
        } else {
          const titleRow = row.querySelector('.ch-item-row');
          if (titleRow) titleRow.appendChild(badge);
        }
      }
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.hidden = false;
      badge.setAttribute('aria-label', `${count} unread comment${count === 1 ? '' : 's'}`);
    } else if (badge) {
      badge.hidden = true;
    }
  });
}

// ---------------------------------------------------------------------------
// Dashboard banner
// ---------------------------------------------------------------------------

function getOrCreateAlertsWrap(scroll) {
  let wrap = scroll.querySelector('.dash-review-alerts');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'dash-review-alerts';
    scroll.insertBefore(wrap, scroll.firstChild);
  }
  return wrap;
}

function navigateToWorkSlug(slug) {
  // Try the shell's exposed navigateToWork first (set by os-map-loader)
  if (window.__reaveShell?.navigateToWork) {
    window.__reaveShell.navigateToWork(slug);
    return;
  }
  // Fallback: click Projects tab then open the slug
  const workBtn = document.getElementById('footer-nav-work');
  if (workBtn) workBtn.click();
  setTimeout(() => {
    document.dispatchEvent(
      new CustomEvent('reave:open-work-slug', { detail: { slug } }),
    );
  }, 150);
}

function buildCommentBanner(first, totalCount) {
  const countLine =
    totalCount === 1
      ? `1 unread comment`
      : `${totalCount} unread comments`;

  const preview = String(first.text || '').trim().slice(0, 100);
  const previewHtml = preview
    ? `<p>${escHtml(preview)}${first.text && first.text.length > 100 ? '…' : ''}</p>`
    : '';

  const banner = document.createElement('div');
  banner.className = 'admin-setup-alert admin-setup-alert--urgent';
  banner.setAttribute('role', 'alert');
  banner.setAttribute(BANNER_ATTR, first.slug);

  const copy = document.createElement('div');
  copy.className = 'admin-setup-alert-copy';
  copy.innerHTML =
    `<strong>🗨 ${escHtml(first.authorName)} commented · ${escHtml(countLine)}</strong>` +
    `<p class="admin-setup-alert-project">` +
    `<span class="admin-setup-alert-kicker">Project</span>` +
    `<button type="button" class="project-link-chip admin-setup-alert-project-link">${escHtml(first.jobTitle)}</button>` +
    `</p>` +
    previewHtml;

  const projectLink = copy.querySelector('.admin-setup-alert-project-link');
  if (projectLink) {
    projectLink.addEventListener('click', () => {
      banner.remove();
      document.body.removeAttribute(BANNER_DEDUP_ATTR);
      navigateToWorkSlug(first.slug);
    });
  }

  copy.addEventListener('click', (ev) => {
    if (ev.target.closest('.admin-setup-alert-project-link')) return;
    banner.remove();
    document.body.removeAttribute(BANNER_DEDUP_ATTR);
    navigateToWorkSlug(first.slug);
  });

  // Dismiss X button — same SVG os-map-loader's buildAdminNotice uses
  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'ios-icon-btn admin-setup-alert-dismiss';
  dismissBtn.setAttribute('aria-label', 'Dismiss');
  dismissBtn.innerHTML =
    `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
    `stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  dismissBtn.addEventListener('click', () => {
    banner.remove();
    document.body.removeAttribute(BANNER_DEDUP_ATTR);
  });

  banner.appendChild(copy);
  banner.appendChild(dismissBtn);
  return banner;
}

function showCommentBanner(first, totalCount) {
  if (!first) return;
  const scroll = getDashScroll();
  if (!scroll) return;

  // Dedup — only one comment banner at a time
  if (document.body.hasAttribute(BANNER_DEDUP_ATTR)) return;
  if (scroll.querySelector(`[${BANNER_ATTR}]`)) return;

  document.body.setAttribute(BANNER_DEDUP_ATTR, '1');
  const wrap = getOrCreateAlertsWrap(scroll);
  const banner = buildCommentBanner(first, totalCount);
  wrap.insertBefore(banner, wrap.firstChild);
}

function clearCommentBanners() {
  document.querySelectorAll(`[${BANNER_ATTR}]`).forEach((el) => el.remove());
  document.body.removeAttribute(BANNER_DEDUP_ATTR);
}

function clearCommentBannerForSlug(slug) {
  document.querySelectorAll(`[${BANNER_ATTR}="${CSS.escape(slug)}"]`).forEach((el) => el.remove());
  if (!document.querySelector(`[${BANNER_ATTR}]`)) {
    document.body.removeAttribute(BANNER_DEDUP_ATTR);
  }
}

// ---------------------------------------------------------------------------
// Sync — apply a stats payload from the badges endpoint
// ---------------------------------------------------------------------------

function applyStats(stats) {
  if (!stats || typeof stats !== 'object') return;

  const count = Math.max(0, Number(stats.pendingComments) || 0);
  const bySlug = stats.pendingCommentsBySlug || {};
  const first = stats.pendingCommentsFirst || null;

  _pendingCount = count;
  _bySlug = bySlug;
  _first = first;

  renderWorkFooterBadge(count);
  syncWorkRowBadges(bySlug);

  if (count > 0 && isDashboardActive() && first) {
    showCommentBanner(first, count);
  } else if (count === 0) {
    clearCommentBanners();
  }
}

// ---------------------------------------------------------------------------
// Badge poll — hits /api/admin/badges (same endpoint as os-map-loader)
// ---------------------------------------------------------------------------

async function pollBadges() {
  if (document.hidden) return;
  try {
    const res = await fetch('/api/admin/badges', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data.ok && data.stats) applyStats(data.stats);
  } catch {
    // Swallow — network errors during background poll are non-fatal
  }
}

function startPoll() {
  if (_pollTimer) return;
  void pollBadges();
  _pollTimer = setInterval(pollBadges, POLL_MS);
}

function stopPoll() {
  if (_pollTimer) {
    clearInterval(_pollTimer);
    _pollTimer = null;
  }
}

// Pause poll when tab is hidden, resume on visibility
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopPoll();
  } else {
    startPoll();
  }
});

// ---------------------------------------------------------------------------
// Auto-ack listener
// work-panel.js dispatches "work-comments-acked" with detail { slug }
// when the comment ack POST succeeds.
// ---------------------------------------------------------------------------

document.addEventListener('work-comments-acked', (ev) => {
  const slug = ev.detail?.slug;
  if (!slug) return;

  const removed = _bySlug[slug] ?? 0;
  delete _bySlug[slug];
  _pendingCount = Math.max(0, _pendingCount - removed);

  renderWorkFooterBadge(_pendingCount);
  syncWorkRowBadges(_bySlug);

  if (_pendingCount === 0) {
    clearCommentBanners();
  } else {
    clearCommentBannerForSlug(slug);
    // Re-show banner for the next pending comment if dashboard is active
    if (isDashboardActive()) {
      const nextFirst = Object.keys(_bySlug).length > 0
        ? { slug: Object.keys(_bySlug)[0], ..._first }
        : null;
      if (nextFirst && _first && nextFirst.slug !== slug) {
        showCommentBanner(_first, _pendingCount);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// Re-sync row badges when the work panel re-renders its list
// (os-map-loader dispatches "reave:work-list-rendered" after each render)
// ---------------------------------------------------------------------------

document.addEventListener('reave:work-list-rendered', () => {
  syncWorkRowBadges(_bySlug);
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

startPoll();

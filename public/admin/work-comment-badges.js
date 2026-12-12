/**
 * work-comment-badges.js
 *
 * Handles all client-comment notification UI:
 *   - Footer badge on the Projects nav button (#footer-work-badge)
 *   - Urgent dashboard banner (matches the email urgent alert format)
 *   - Per-row count bubble on each project list item
 *   - Auto-clear on ack (when staff opens the comments section)
 *
 * Data comes from /api/admin/badges (pendingComments, pendingCommentsBySlug,
 * pendingCommentsFirst). Polling is already handled by os-map-loader's
 * refreshFooterBadgesQuiet loop — this module just hooks into the result.
 *
 * Auto-clear: work-panel.js dispatches a "work-comments-acked" CustomEvent
 * on `document` with detail { slug } when the comment ack POST succeeds.
 */

const BANNER_ATTR = 'data-work-comment-banner';
const ROW_BADGE_CLASS = 'wk-comment-count-badge';
const BANNER_DEDUP_ATTR = 'data-wc-banner-active';

/** Current known state — updated each poll cycle. */
let _pendingCount = 0;
let _bySlug = {};
let _first = null;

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
  // Update or add badges on existing rows
  document.querySelectorAll('[data-slug]').forEach((row) => {
    const slug = row.dataset.slug;
    if (!slug) return;

    const count = bySlug[slug] ?? 0;
    let badge = row.querySelector(`.${ROW_BADGE_CLASS}`);

    if (count > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = `${ROW_BADGE_CLASS} count-badge count-badge--xs`;
        badge.setAttribute('aria-label', `${count} unread comment${count === 1 ? '' : 's'}`);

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

function getDashScroll() {
  return (
    document.querySelector('.dash-scroll') ||
    document.querySelector('.admin-panel[data-panel="dashboard"] .panel-scroll') ||
    document.querySelector('[data-panel="dashboard"]')
  );
}

function getOrCreateAlertsWrap(scroll) {
  let wrap = scroll.querySelector('.dash-review-alerts');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'dash-review-alerts';
    scroll.insertBefore(wrap, scroll.firstChild);
  }
  return wrap;
}

function buildCommentBanner(first, totalCount) {
  const escHtml = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const countLine =
    totalCount === 1
      ? `1 unread comment`
      : `${totalCount} unread comments`;

  const preview = String(first.text || '').trim().slice(0, 100);
  const previewHtml = preview ? `<p>${escHtml(preview)}${first.text && first.text.length > 100 ? '…' : ''}</p>` : '';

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

  copy.querySelector('.admin-setup-alert-project-link')?.addEventListener('click', () => {
    banner.remove();
    document.body.removeAttribute(BANNER_DEDUP_ATTR);
    // Navigate to the project — dispatch the same nav event os-map-loader uses
    document.dispatchEvent(
      new CustomEvent('reave:navigate-work', { detail: { slug: first.slug, tab: 'comments' } }),
    );
  });

  // Clicking copy area also navigates
  copy.addEventListener('click', (ev) => {
    if (ev.target.closest('.admin-setup-alert-project-link')) return;
    banner.remove();
    document.body.removeAttribute(BANNER_DEDUP_ATTR);
    document.dispatchEvent(
      new CustomEvent('reave:navigate-work', { detail: { slug: first.slug, tab: 'comments' } }),
    );
  });

  // Dismiss button
  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'ios-icon-btn admin-setup-alert-dismiss';
  dismissBtn.setAttribute('aria-label', 'Dismiss');
  dismissBtn.innerHTML =
    `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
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
// Main sync — called by os-map-loader after each badge poll
// ---------------------------------------------------------------------------

export function syncWorkCommentBadges(stats) {
  if (!stats || typeof stats !== 'object') return;

  const count = Math.max(0, Number(stats.pendingComments) || 0);
  const bySlug = stats.pendingCommentsBySlug || {};
  const first = stats.pendingCommentsFirst || null;

  _pendingCount = count;
  _bySlug = bySlug;
  _first = first;

  renderWorkFooterBadge(count);
  syncWorkRowBadges(bySlug);

  // Show banner on the dashboard only when there are pending comments
  const isDashboard =
    document.body.dataset.adminPanel === 'dashboard' ||
    !!document.querySelector('.admin-panel[data-panel="dashboard"].is-active, .dash-scroll');

  if (count > 0 && isDashboard && first) {
    showCommentBanner(first, count);
  } else if (count === 0) {
    clearCommentBanners();
  }
}

// ---------------------------------------------------------------------------
// Auto-ack listener
// work-panel.js dispatches "work-comments-acked" with detail { slug }
// when the comment ack POST succeeds.
// ---------------------------------------------------------------------------

document.addEventListener('work-comments-acked', (ev) => {
  const slug = ev.detail?.slug;
  if (!slug) return;

  // Remove this slug's count from local state
  const removed = _bySlug[slug] ?? 0;
  delete _bySlug[slug];
  _pendingCount = Math.max(0, _pendingCount - removed);

  // Update badge
  renderWorkFooterBadge(_pendingCount);

  // Update row badge for this slug
  syncWorkRowBadges(_bySlug);

  // Clear banner if it was for this slug, or all banners if no more pending
  if (_pendingCount === 0) {
    clearCommentBanners();
  } else {
    clearCommentBannerForSlug(slug);
  }
});

// ---------------------------------------------------------------------------
// Listen for reave:navigate-work (fired by banner click-through)
// Delegates to os-map-loader's navigateToWork via a custom event bridge
// ---------------------------------------------------------------------------

document.addEventListener('reave:navigate-work', (ev) => {
  const slug = ev.detail?.slug;
  if (!slug) return;
  // os-map-loader exports navigateToWork; call it if available on the shell
  if (window.__reaveShell?.navigateToWork) {
    window.__reaveShell.navigateToWork(slug, { tab: ev.detail?.tab });
  } else {
    // Fallback: switch to work panel and let the URL hash open the job
    const workBtn = document.getElementById('footer-nav-work');
    if (workBtn) workBtn.click();
    // After panel opens, try navigating to the slug
    setTimeout(() => {
      document.dispatchEvent(
        new CustomEvent('reave:open-work-slug', { detail: { slug, tab: ev.detail?.tab } }),
      );
    }, 120);
  }
});

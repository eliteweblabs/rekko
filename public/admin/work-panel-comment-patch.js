/**
 * work-panel-comment-patch.js
 *
 * Intercepts the comment ack POST that work-panel.js fires when a staff
 * member opens the Comments section of a project. Dispatches a
 * "work-comments-acked" CustomEvent so work-comment-badges.js can clear
 * the footer badge, row bubble, and dashboard banner immediately without
 * waiting for the next poll cycle.
 *
 * Uses a MutationObserver on .wk-comments-section — the ack POST fires
 * inside mountWorkCommentsSection which creates this element. We intercept
 * by wrapping window.fetch to watch for the ack URL pattern.
 */

(function patchCommentAck() {
  if (window.__wcAckPatched) return;
  window.__wcAckPatched = true;

  const _fetch = window.fetch;

  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);

    // Detect: POST /api/work/{slug}/comments/ack
    const ackMatch = typeof url === 'string' && url.match(/\/api\/work\/([^/]+)\/comments\/ack$/);

    if (ackMatch && init?.method === 'POST') {
      const slug = decodeURIComponent(ackMatch[1]);
      return _fetch.call(this, input, init).then((res) => {
        // Dispatch regardless of response status so the UI always clears
        document.dispatchEvent(
          new CustomEvent('work-comments-acked', { detail: { slug }, bubbles: false }),
        );
        return res;
      });
    }

    return _fetch.apply(this, arguments);
  };
})();

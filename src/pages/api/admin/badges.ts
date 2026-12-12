/**
 * GET /api/admin/badges — lightweight footer badge counts (avoids full dashboard aggregation).
 */

import type { APIContext } from 'astro';
import { storeListChatThreadsForOwner } from '../../../lib/chatOwnerAccess';
import { listContacts, isContactApiConfigured } from '../../../lib/contactApi';
import { storeEmailInboxDigest } from '../../../lib/emailInboxStore';
import { getReviewsPendingCount } from '../../../lib/reviewsPendingCount';
import { storeListWork } from '../../../lib/workStore';
import { isTodoDbConfigured, storeListTodos } from '../../../lib/todoStore';
import { requireDashboardUser } from '../../../lib/dashboardAuth';
import { jsonResponse } from '../../../lib/apiResponse';
import { storeListPendingWorkComments } from '../../../lib/workComments';

export const prerender = false;


export async function GET(context: APIContext): Promise<Response> {
  const auth = await requireDashboardUser(context);
  if (auth instanceof Response) return auth;
  const { userId } = auth;

  const [{ threads }, inboxDigest, jobs, reviewsPending, pendingCommentsList] = await Promise.all([
    storeListChatThreadsForOwner(userId, { archivedOnly: false }),
    storeEmailInboxDigest(true),
    storeListWork(),
    getReviewsPendingCount(),
    storeListPendingWorkComments(),
  ]);

  let todosOpen = 0;
  if (isTodoDbConfigured()) {
    const allOpen = await storeListTodos({ status: 'open' });
    todosOpen = allOpen.length;
  }

  let clientsTotal: number | null = null;
  if (isContactApiConfigured()) {
    const listed = await listContacts({ limit: 1 });
    if (listed.ok) clientsTotal = listed.data.total;
  }

  const projectsPending = jobs.filter(
    (j) => j.status === 'inquiry' || j.status === 'audit' || j.status === 'active',
  ).length;

  // Build per-slug comment count map for work-panel row badges
  const commentsBySlug: Record<string, number> = {};
  for (const c of pendingCommentsList) {
    commentsBySlug[c.slug] = (commentsBySlug[c.slug] ?? 0) + 1;
  }

  return jsonResponse({
    ok: true,
    stats: {
      reviewsPending,
      automationPending: reviewsPending,
      chats: threads.filter((t) => !t.archived).length,
      emailsTotal: inboxDigest.visible,
      emails: inboxDigest.visible,
      emailsUnread: inboxDigest.unread,
      meetingsTotal: null,
      projectsTotal: jobs.length,
      projectsPending,
      todosOpen,
      clients: clientsTotal,
      pendingComments: pendingCommentsList.length,
      pendingCommentsBySlug: commentsBySlug,
      // First pending comment for the banner deep-link
      pendingCommentsFirst: pendingCommentsList.length > 0 ? {
        slug: pendingCommentsList[0].slug,
        jobTitle: pendingCommentsList[0].jobTitle,
        authorName: pendingCommentsList[0].authorName,
        commentId: pendingCommentsList[0].id,
        text: pendingCommentsList[0].text.slice(0, 120),
      } : null,
    },
  });
}

/**
 * YouTube Data API v3 — live inbox rows when OAuth is connected.
 */
import type { SocialFeedItem } from './feed.ts';
import { ensureFreshSocialToken } from './tokenStore.ts';
import type { SocialAccount } from './types.ts';

const YT_API = 'https://www.googleapis.com/youtube/v3';

type YtSnippet = {
  title?: string;
  description?: string;
  publishedAt?: string;
  channelTitle?: string;
  channelId?: string;
};

async function youtubeAccessToken(): Promise<string | null> {
  const stored = await ensureFreshSocialToken('youtube');
  return stored?.accessToken || null;
}

async function ytFetch<T>(
  accessToken: string,
  path: string,
  params: Record<string, string>,
): Promise<T | null> {
  const url = new URL(`${YT_API}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  if (!res.ok) {
    console.warn('[youtube-feed] API', path, res.status, (await res.text()).slice(0, 200));
    return null;
  }
  return (await res.json()) as T;
}

function authorHandle(name: string): string {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 24);
  return slug || 'user';
}

function stripHtml(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .trim();
}

/** Channel title / @handle for the connected account (OAuth callback). */
export async function fetchYoutubeAccountLabel(accessToken: string): Promise<string | null> {
  const data = await ytFetch<{ items?: { snippet?: { title?: string; customUrl?: string } }[] }>(
    accessToken,
    'channels',
    { part: 'snippet', mine: 'true' },
  );
  const snippet = data?.items?.[0]?.snippet;
  if (!snippet) return null;
  const custom = typeof snippet.customUrl === 'string' ? snippet.customUrl.trim() : '';
  if (custom) return custom.startsWith('@') ? custom : `@${custom}`;
  const title = typeof snippet.title === 'string' ? snippet.title.trim() : '';
  return title || null;
}

export async function fetchYoutubeFeedItems(account: SocialAccount): Promise<SocialFeedItem[] | null> {
  const accessToken = await youtubeAccessToken();
  if (!accessToken) return null;

  const channelRes = await ytFetch<{
    items?: {
      id?: string;
      snippet?: YtSnippet;
      contentDetails?: { relatedPlaylists?: { uploads?: string } };
    }[];
  }>(accessToken, 'channels', { part: 'snippet,contentDetails', mine: 'true' });

  const channel = channelRes?.items?.[0];
  const channelId = channel?.id;
  const uploadsPlaylist = channel?.contentDetails?.relatedPlaylists?.uploads;
  const channelTitle = channel?.snippet?.title?.trim() || account.handle;
  if (!channelId) return null;

  const items: SocialFeedItem[] = [];

  if (uploadsPlaylist) {
    const playlist = await ytFetch<{
      items?: { snippet?: YtSnippet & { resourceId?: { videoId?: string } } }[];
    }>(accessToken, 'playlistItems', {
      part: 'snippet',
      playlistId: uploadsPlaylist,
      maxResults: '12',
    });

    for (const row of playlist?.items ?? []) {
      const sn = row.snippet;
      const videoId = sn?.resourceId?.videoId;
      if (!videoId || !sn?.publishedAt) continue;
      const title = (sn.title || 'Video').trim();
      const desc = (sn.description || '').trim().slice(0, 280);
      items.push({
        id: `yt:video:${videoId}`,
        platform: 'youtube',
        platformLabel: account.label,
        kind: 'post',
        authorName: channelTitle,
        authorHandle: account.handle.replace(/^@/, ''),
        text: desc ? `${title}\n\n${desc}` : title,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        createdAt: sn.publishedAt,
        rating: null,
        status: 'new',
        replyDraft: '',
        replyText: '',
        live: true,
        source: 'social',
        reviewId: null,
        canReply: true,
      });
    }
  }

  const threads = await ytFetch<{
    items?: {
      id?: string;
      snippet?: {
        topLevelComment?: {
          id?: string;
          snippet?: {
            authorDisplayName?: string;
            textDisplay?: string;
            textOriginal?: string;
            publishedAt?: string;
          };
        };
        videoId?: string;
      };
    }[];
  }>(accessToken, 'commentThreads', {
    part: 'snippet',
    allThreadsRelatedToChannelId: channelId,
    maxResults: '25',
    order: 'time',
  });

  for (const row of threads?.items ?? []) {
    const top = row.snippet?.topLevelComment;
    const commentSn = top?.snippet;
    const videoId = row.snippet?.videoId;
    const commentId = top?.id;
    if (!commentSn?.publishedAt || !videoId) continue;
    const author = (commentSn.authorDisplayName || 'Viewer').trim();
    const raw = commentSn.textOriginal || commentSn.textDisplay || '';
    const text = stripHtml(raw);
    if (!text) continue;
    const url = commentId
      ? `https://www.youtube.com/watch?v=${videoId}&lc=${commentId}`
      : `https://www.youtube.com/watch?v=${videoId}`;
    items.push({
      id: `yt:comment:${row.id || commentId || `${videoId}-${commentSn.publishedAt}`}`,
      platform: 'youtube',
      platformLabel: account.label,
      kind: 'comment',
      authorName: author,
      authorHandle: authorHandle(author),
      text,
      url,
      createdAt: commentSn.publishedAt,
      rating: null,
      status: 'new',
      replyDraft: '',
      replyText: '',
      live: true,
      source: 'social',
      reviewId: null,
      canReply: true,
    });
  }

  return items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
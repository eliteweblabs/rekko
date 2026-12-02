import type { APIRoute } from 'astro';
import { installConfigSlug } from '../../../../lib/installConfig';
import { listAllLevinesLawPosts, saveLevinesLawPost } from '../../../../lib/levinesLawContent';

export const prerender = false;

function writerId(locals: App.Locals): string | null {
  try {
    return locals.auth()?.userId ?? null;
  } catch {
    return null;
  }
}

export const GET: APIRoute = async ({ locals }) => {
  if (installConfigSlug() !== 'levineslaw') return new Response('Not found', { status: 404 });
  if (!writerId(locals)) return new Response('Unauthorized', { status: 401 });
  return Response.json({ posts: listAllLevinesLawPosts() });
};

export const POST: APIRoute = async ({ request, locals }) => {
  if (installConfigSlug() !== 'levineslaw') return new Response('Not found', { status: 404 });
  if (!writerId(locals)) return new Response('Unauthorized', { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }
  try {
    const post = saveLevinesLawPost({
      slug: String(body.slug ?? ''),
      title: String(body.title ?? ''),
      excerpt: String(body.excerpt ?? ''),
      bodyMarkdown: String(body.bodyMarkdown ?? ''),
      date: String(body.date ?? new Date().toISOString()),
      published: Boolean(body.published),
    });
    return Response.json({ post }, { status: 201 });
  } catch (err) {
    return new Response(err instanceof Error ? err.message : 'Save failed', { status: 400 });
  }
};

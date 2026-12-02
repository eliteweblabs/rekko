import type { APIRoute } from 'astro';
import { installConfigSlug } from '../../../../lib/installConfig';
import {
  deleteLevinesLawPost,
  getLevinesLawPost,
  normalizeLawPostSlug,
  renameLevinesLawPostFile,
  saveLevinesLawPost,
} from '../../../../lib/levinesLawContent';

export const prerender = false;

function writerId(locals: App.Locals): string | null {
  try {
    return locals.auth()?.userId ?? null;
  } catch {
    return null;
  }
}

export const GET: APIRoute = async ({ params, locals }) => {
  if (installConfigSlug() !== 'levineslaw') return new Response('Not found', { status: 404 });
  if (!writerId(locals)) return new Response('Unauthorized', { status: 401 });
  const post = getLevinesLawPost(params.slug ?? '');
  if (!post) return new Response('Not found', { status: 404 });
  return Response.json({ post });
};

export const PUT: APIRoute = async ({ params, request, locals }) => {
  if (installConfigSlug() !== 'levineslaw') return new Response('Not found', { status: 404 });
  if (!writerId(locals)) return new Response('Unauthorized', { status: 401 });
  const existingSlug = normalizeLawPostSlug(params.slug ?? '');
  if (!existingSlug || !getLevinesLawPost(existingSlug)) return new Response('Not found', { status: 404 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }
  const slug = normalizeLawPostSlug(String(body.slug ?? existingSlug));
  try {
    if (slug !== existingSlug) renameLevinesLawPostFile(existingSlug, slug);
    const post = saveLevinesLawPost({
      slug,
      title: String(body.title ?? ''),
      excerpt: String(body.excerpt ?? ''),
      bodyMarkdown: String(body.bodyMarkdown ?? ''),
      date: String(body.date ?? new Date().toISOString()),
      published: Boolean(body.published),
    });
    return Response.json({ post });
  } catch (err) {
    return new Response(err instanceof Error ? err.message : 'Save failed', { status: 400 });
  }
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  if (installConfigSlug() !== 'levineslaw') return new Response('Not found', { status: 404 });
  if (!writerId(locals)) return new Response('Unauthorized', { status: 401 });
  const ok = deleteLevinesLawPost(params.slug ?? '');
  if (!ok) return new Response('Not found', { status: 404 });
  return new Response(null, { status: 204 });
};

import type { APIRoute } from 'astro';
import { installConfigSlug } from '../../lib/installConfig';
import { getLevinesLawContent } from '../../lib/levinesLawContent';
import { serverEnv } from '../../lib/serverEnv';

export const prerender = false;

function readField(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Resend suppresses info@ after an Oct 2026 bounce — route to the staff inboxes. */
function contactRecipients(raw: string): string[] {
  const list = raw.split(/[,;]+/).map((part) => part.trim()).filter(Boolean);
  const suppressed = list.some((address) => address.toLowerCase() === 'info@levineslaw.com');
  if (!list.length || suppressed) {
    const out = list.filter((address) => address.toLowerCase() !== 'info@levineslaw.com');
    for (const address of ['barry@levineslaw.com', 'kathy@levineslaw.com']) {
      if (!out.some((existing) => existing.toLowerCase() === address)) out.push(address);
    }
    return out;
  }
  return list;
}

export const POST: APIRoute = async ({ request }) => {
  if (installConfigSlug() !== 'levineslaw') {
    return new Response('Not found', { status: 404 });
  }
  const site = (await getLevinesLawContent(request)).site;
  const form = await request.formData().catch(() => null);
  if (!form) {
    return Response.json({ ok: false, error: 'Invalid form submission.' }, { status: 400 });
  }

  // Honeypot check — real users never see or fill this field; bots do.
  const honeypot = readField(form, 'website');
  if (honeypot) {
    // Return a convincing fake success so the bot moves on.
    return Response.json({ ok: true, emailed: true, message: 'Thank you. We will be in touch shortly.' });
  }

  const name = readField(form, 'name');
  const email = readField(form, 'email');
  const phone = readField(form, 'phone');
  const matter = readField(form, 'matter');
  const message = readField(form, 'message');
  const matters = new Set(site.matters);

  if (!name || !email || !phone || !matter || !message) {
    return Response.json({ ok: false, error: 'Please complete every field.' }, { status: 400 });
  }
  if (!isEmail(email)) {
    return Response.json({ ok: false, error: 'Please enter a valid email address.' }, { status: 400 });
  }
  if (!matters.has(matter)) {
    return Response.json({ ok: false, error: 'Please choose a practice area.' }, { status: 400 });
  }

  const apiKey = (serverEnv('LAW_RESEND_API_KEY') || serverEnv('RESEND_API_KEY') || '').trim();
  const to = contactRecipients(serverEnv('CONTACT_TO') || '');
  const from =
    (serverEnv('CONTACT_FROM') || '').trim() || `${site.name} <noreply@levineslaw.com>`;

  if (!apiKey) {
    return Response.json({
      ok: true,
      emailed: false,
      message: `Thank you, ${name}. Please call ${site.phone} for a personalized case evaluation.`,
    });
  }

  const text = [`Name: ${name}`, `Email: ${email}`, `Phone: ${phone}`, `Matter: ${matter}`, '', message].join('\n');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to,
      reply_to: email,
      subject: `Case evaluation: ${matter} — ${name}`,
      text,
    }),
  });

  if (!res.ok) {
    return Response.json({
      ok: true,
      emailed: false,
      message: `We received your information but could not send email. Please call ${site.phone}.`,
    });
  }

  return Response.json({
    ok: true,
    emailed: true,
    message: 'Thank you. We will be in touch shortly.',
  });
};

/**
 * Agent tool: create_signing_link
 *
 * Generates a /doc/:uid/:template signing URL pre-filled with the contact's
 * data, optionally emails or SMS-es the link to the client.
 *
 * Custom template tokens (e.g. {commission_rate}, {item_description}) are
 * passed as URL query parameters so the signing page can fill them at render
 * time without hard-coding them into the template engine.
 *
 * Requires Digital Signature (hasDigitalSignature()) to surface.
 */
import type { AgentToolModule, AgentToolDef, ToolContext, ToolHandler } from '../types';
import { hasDigitalSignature } from '../../features';
import { isContactApiConfigured, getContact } from '../../contactApi';
import { siteOriginFallback } from '../../requestOrigin';
import { findDocumentFile, listDocumentFiles } from '../../documentPacks';
import { titleFromDocumentMarkdown } from '../../documentTemplates';
import { sendDocumentLink } from '../../documentDelivery';

// ── handler ──────────────────────────────────────────────────────────────────

const handle_create_signing_link: ToolHandler = async (args, _ctx) => {
  const contact_uid     = typeof args.contact_uid     === 'string' ? args.contact_uid.trim()     : '';
  const template        = typeof args.template        === 'string' ? args.template.trim()        : '';
  const send            = typeof args.send            === 'string' ? (args.send.trim() as 'email' | 'sms' | 'none') : 'none';
  const commission_rate = typeof args.commission_rate === 'string' ? args.commission_rate.trim() : '';
  const item_description= typeof args.item_description=== 'string' ? args.item_description.trim(): '';

  if (!contact_uid) return JSON.stringify({ ok: false, error: 'contact_uid is required' });
  if (!template)    return JSON.stringify({ ok: false, error: 'template is required' });

  // Resolve the contact
  const contactRes = await getContact(contact_uid);
  if (!contactRes.ok) return JSON.stringify({ ok: false, error: `Contact not found: ${contact_uid}` });
  const contact = contactRes.data;
  if (contact.archived) return JSON.stringify({ ok: false, error: 'Contact is archived' });

  // Validate the template exists
  const tmplFile = findDocumentFile(template);
  if (!tmplFile) {
    const available = listDocumentFiles().map((f) => f.slug).join(', ');
    return JSON.stringify({
      ok: false,
      error: `Template "${template}" not found. Available: ${available}`,
    });
  }

  const title  = titleFromDocumentMarkdown(tmplFile.markdown, template);
  const base   = siteOriginFallback();

  // Build query string for extra template tokens
  const qs = new URLSearchParams();
  if (commission_rate)  qs.set('commission_rate',  commission_rate);
  if (item_description) qs.set('item_description', item_description);
  const qsPart = qs.toString() ? `?${qs.toString()}` : '';

  const docUrl = `${base}/doc/${encodeURIComponent(contact_uid)}/${encodeURIComponent(template)}${qsPart}`;

  // Optionally send via email or SMS
  if (send === 'email' || send === 'sms') {
    const result = await sendDocumentLink({ contact, docUrl, docTitle: title, channel: send });
    if (!result.ok) {
      return JSON.stringify({ ok: false, error: result.error, signing_url: docUrl });
    }
    return JSON.stringify({
      ok: true,
      signing_url: docUrl,
      title,
      contact_name: contact.name,
      sent_via: send,
      sent_to: result.dest,
      message: `Signing link sent to ${contact.name} via ${send}. They'll receive "${title}" with a Sign & Agree button.`,
    });
  }

  // Link only — no send
  return JSON.stringify({
    ok: true,
    signing_url: docUrl,
    title,
    contact_name: contact.name,
    message: `Signing link ready for ${contact.name}. Send them this URL and they can review and sign on any device.`,
  });
};

// ── module ───────────────────────────────────────────────────────────────────

export const documentsModule: AgentToolModule = {
  id: 'documents',

  enabled: (_ctx: ToolContext) => hasDigitalSignature() && isContactApiConfigured(),

  definitions(_ctx: ToolContext): AgentToolDef[] {
    if (!hasDigitalSignature() || !isContactApiConfigured()) return [];

    // Build dynamic template enum from available files
    const templates = listDocumentFiles().map((f) => f.slug);
    const templateDesc = templates.length
      ? `Template slug — available: ${templates.join(', ')}`
      : 'Template slug, e.g. commission, nda, contract';

    return [
      {
        type: 'function',
        function: {
          name: 'create_signing_link',
          description:
            'Generate a legally-binding e-signature link for a client. Pre-fills their name, company, and contact info from Contacts. The client opens the URL on any device, reads the document, checks the consent box, types their name, and taps "Sign & Agree." A full audit trail (IP, timestamp, device) is stored and both parties get a signed PDF copy. Use for commission agreements, NDAs, service contracts, and any quick "spin up a contract for" request.',
          parameters: {
            type: 'object',
            properties: {
              contact_uid: {
                type: 'string',
                description: 'Contact uid from Contacts — resolve first if only a name is known.',
              },
              template: {
                type: 'string',
                description: templateDesc,
              },
              send: {
                type: 'string',
                enum: ['email', 'sms', 'none'],
                description:
                  'Delivery method. "email" sends the signing link to the contact\'s email. "sms" texts it. "none" (default) just returns the URL for you to share manually.',
              },
              commission_rate: {
                type: 'string',
                description:
                  'For commission template — the commission percentage or rate, e.g. "10%" or "10% of gross sale price".',
              },
              item_description: {
                type: 'string',
                description:
                  'For commission template — description of the item(s) being sold, e.g. "Trimble X7 Laser Scanner".',
              },
            },
            required: ['contact_uid', 'template'],
            additionalProperties: false,
          },
        },
      },
    ];
  },

  handlers: {
    create_signing_link: handle_create_signing_link,
  },
};

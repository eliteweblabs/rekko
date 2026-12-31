# Levine's Law — unified install (post–DNS cutover)

The public site and the staff OS both run on Reave (`INSTALL_CONFIG=levineslaw`). **Staff land on `https://levineslaw.com/admin/`** on the company apex.

## Apex routing

`levineslaw.com` and `www.levineslaw.com` are custom domains on the **Reave** service (port 8080). That is the only public node. The law-office pages, blog posts, videos, writers, and the case-evaluation form all render in Reave. Page copy is `config/sites/levineslaw-content.json`. Posts are `content/levineslaw/posts`. The video archive is the @barrylevine336 YouTube channel, snapshotted in `content/levineslaw/youtube-archive.json` and refreshed from the uploads playlist when a podcast page loads. Podcasts is the parent; General, Bankruptcy, and Foreclosure are the category pages. `/videos/` redirects to `/podcast-episodes/`. The old Astro service is not on the request path.

There is no second public service. Rekko is the same shape: one app service owns the domain.

**Path rules (summary)**

| Path | Backend |
|------|---------|
| Public pages, `/blogs`, `/{post}`, `/videos`, `/video/*`, `/writers`, `/api/contact`, `/admin`, `/card` | **Reave** |

Blog writers sign in through **`/writers/login/`**, which uses the same Clerk sign-in as `/admin`.

## Reave Railway (`reave`)

| Variable | Value |
|----------|--------|
| `RAILWAY_API_TOKEN` | `${{ shared.RAILWAY_API_TOKEN }}` — same workspace ops token as **re>I<o studio** (header deploy bulb polls **this** project) |
| `RAILWAY_WEBHOOK_INGRESS_KEY` | `${{ shared.RAILWAY_WEBHOOK_INGRESS_KEY }}` — same secret as hub; Levines Law project webhook → `https://levineslaw.com/api/webhooks/railway?key=…` (building/deploying/queued + failures) |
| `INSTALL_CONFIG` | `levineslaw` |
| `COMPANY_DOMAIN` | `levineslaw.com` |
| `PUBLIC_SITE_DOMAIN` | `levineslaw.com` |
| `LAW_RESEND_API_KEY` | Resend key allowed to send as the law office (falls back to `RESEND_API_KEY`) |
| `CONTACT_FROM` | From address for case-evaluation mail |
| `PUBLIC_VAPI_PUBLIC_KEY` | Still unset. Required before the web chat button can appear. Assistant ID is stored in company settings. |

Clerk proxy: `https://levineslaw.com/__clerk`.

Legacy **`app.levineslaw.com`** → **301** `levineslaw.com` (Reave middleware).

Cloudflare: proxied CNAME for `@` and `www` to the Railway target on **this** service.

The old Astro service (`levineslaw`) has been deleted.

NFC: **`https://levineslaw.com/card`** (Reave).

## Vapi

The Vapi module is already on this install. **Enable web chat** (Admin → Vapi) mounts Vapi’s text widget, fixed bottom-right, on the law pages. It needs `PUBLIC_VAPI_PUBLIC_KEY` and the assistant ID. Voice (`homepageVoice`) is a separate widget and is not on the law layout. **Send transcript** is a saved Vapi **Function tool** (`send_chat_transcript`), on by default. Assistant sync creates that tool in the Vapi Tools list, attaches it to the assistant, and points it at `/api/vapi/chat`. Ending the widget chat sends “Ending chat...”, which should call the tool and email the conversation to Company → Primary email.

## Smoke tests

1. `https://levineslaw.com/` — law-office homepage rendered by Reave.
2. `https://levineslaw.com/admin/` — Reave staff login.
3. `https://levineslaw.com/blogs/` and a post at `/{slug}/` — Reave.
4. `https://levineslaw.com/podcast-episodes/` and a category such as `https://levineslaw.com/video-category/foreclosure/` — Reave. `/videos/` redirects to podcasts.
5. `https://levineslaw.com/writers/login/` — redirects into the Reave sign-in.
6. `https://app.levineslaw.com/admin/` — 301 → `https://levineslaw.com/admin/`.
7. `https://levineslaw.com/card` — Reave NFC / passkey flow.
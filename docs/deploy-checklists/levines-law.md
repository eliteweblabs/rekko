# Levine's Law — unified install (post–DNS cutover)

The public site and the staff OS both run on Reave (`INSTALL_CONFIG=levineslaw`). **Staff land on `https://levineslaw.com/admin/`** on the company apex.

## Apex routing

`levineslaw.com` and `www.levineslaw.com` are custom domains on the **Reave** service (port 8080). That is the only public node. The law-office pages, blog posts, videos, writers, and the case-evaluation form all render in Reave. Page copy is `config/sites/levineslaw-content.json`. Posts are `content/levineslaw/posts`. Videos are `content/levineslaw/videos.json`. The old Astro service is not on the request path.

Do not put the apex custom domain on the Astro service. Railway routes `Host: levineslaw.com` to whichever service owns it, so a public redirect between the two services loops.

**Path rules (summary)**

| Path | Backend |
|------|---------|
| Public pages, `/blogs`, `/{post}`, `/videos`, `/video/*`, `/writers`, `/api/contact`, `/admin`, `/card` | **Reave** |

Blog writers sign in through **`/writers/login/`**, which uses the same Clerk sign-in as `/admin`.

## Reave Railway (`reave`)

| Variable | Value |
|----------|--------|
| `INSTALL_CONFIG` | `levineslaw` |
| `COMPANY_DOMAIN` | `levineslaw.com` |
| `PUBLIC_SITE_DOMAIN` | `levineslaw.com` |
| `LAW_RESEND_API_KEY` | Resend key allowed to send as the law office (falls back to `RESEND_API_KEY`) |
| `CONTACT_FROM` | From address for case-evaluation mail |
| `PUBLIC_VAPI_PUBLIC_KEY` / `PUBLIC_VAPI_ASSISTANT_ID` | Unchanged |

Clerk proxy: `https://levineslaw.com/__clerk`.

Legacy **`app.levineslaw.com`** → **301** `levineslaw.com` (Reave middleware).

Cloudflare: proxied CNAME for `@` and `www` to the Railway target on **this** service. Do not leave them on the Astro service target.

The old Astro Railway service (`levineslaw`) is not serving the domain. Leave it until you delete it; public traffic does not use it.

NFC: **`https://levineslaw.com/card`** (Reave).

## Vapi

Reave **`homepageVoice: true`** — `SiteVoiceWidget` on Reave-served paths. Vapi keys are still a later step.

## Smoke tests

1. `https://levineslaw.com/` — law-office homepage rendered by Reave.
2. `https://levineslaw.com/admin/` — Reave staff login.
3. `https://levineslaw.com/blogs/` and a post at `/{slug}/` — Reave.
4. `https://levineslaw.com/videos/` — Reave.
5. `https://levineslaw.com/writers/login/` — redirects into the Reave sign-in.
6. `https://app.levineslaw.com/admin/` — 301 → `https://levineslaw.com/admin/`.
7. `https://levineslaw.com/card` — Reave NFC / passkey flow.
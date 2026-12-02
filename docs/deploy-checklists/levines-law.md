# Levine's Law — unified install (post–DNS cutover)

Marketing on **`eliteweblabs/levineslaw`** (Astro). Staff OS on Reave (`INSTALL_CONFIG=levineslaw`). **Staff land on `https://levineslaw.com/admin/`** on the company apex.

## Apex routing

`levineslaw.com` and `www.levineslaw.com` are custom domains on the **Reave** service (port 8080). That is the only public node. Staff routes and the law-office pages (home, practice areas, about, contact, testimonials, podcast, terms, privacy) are rendered by Reave from `config/sites/levineslaw-content.json`. Blog posts, videos, writers, and `/api/contact` are still fetched from the Astro service on the private network (`CLIENT_SITE_UPSTREAM`, default `http://levineslaw.railway.internal:4321`). See `src/lib/clientSiteProxy.ts`.

Do not put the apex custom domain on the Astro service. Railway routes `Host: levineslaw.com` to whichever service owns it, so a public redirect between the two services loops.

**Path rules (summary)**

| Path | Backend |
|------|---------|
| `/admin`, `/card`, `/api/*` (except below), `/__clerk`, `/c/`, … | **Reave** |
| `/writers/*`, `/api/contact`, `/api/writers`, all marketing URLs | **Astro** |

Blog writers use **`/writers/login/`**, not `/admin`.

## Reave Railway (`reave`)

| Variable | Value |
|----------|--------|
| `INSTALL_CONFIG` | `levineslaw` |
| `COMPANY_DOMAIN` | `levineslaw.com` |
| `PUBLIC_SITE_DOMAIN` | `levineslaw.com` |
| `CLIENT_SITE_UPSTREAM` | `http://levineslaw.railway.internal:4321` (default; set only to override) |
| `PUBLIC_VAPI_PUBLIC_KEY` / `PUBLIC_VAPI_ASSISTANT_ID` | Unchanged |

Clerk proxy: `https://levineslaw.com/__clerk`.

Legacy **`app.levineslaw.com`** → **301** `levineslaw.com` (Reave middleware).

Cloudflare: proxied CNAME for `@` and `www` to the Railway target on **this** service. Do not leave them on the Astro service target.

## Astro Railway (`levineslaw`)

| Variable | Value |
|----------|--------|
| `PUBLIC_REAVE_APP_URL` | `https://levineslaw.com` |
| `PUBLIC_CMSPEAK_URL` | CMSpeak production URL |
| `PUBLIC_CLERK_PROXY_URL` | `/writers/__clerk` |

NFC: **`https://levineslaw.com/card`** (Reave).

## Vapi

Reave **`homepageVoice: true`** — `SiteVoiceWidget` on Reave-served paths. Astro may keep a slim FAB on marketing pages until you drop duplicate keys.

## Smoke tests

1. `https://levineslaw.com/` — Astro marketing.
2. `https://levineslaw.com/admin/` — Reave staff login.
3. `https://levineslaw.com/writers/login/` — Astro blog CMS (writers).
4. `https://app.levineslaw.com/admin/` — 301 → `https://levineslaw.com/admin/`.
5. `https://levineslaw.com/card` — Reave NFC / passkey flow.
# Levine's Law — unified install (post–DNS cutover)

Marketing on **`eliteweblabs/levineslaw`** (Astro). Staff OS on Reave (`INSTALL_CONFIG=levineslaw`). **Staff land on `https://levineslaw.com/admin/`** on the company apex.

## Apex routing

`levineslaw.com` and `www.levineslaw.com` are custom domains on the **Astro** service. Staff paths are proxied to Reave on the private network (`REAVE_UPSTREAM` on the Astro service, default `http://reave.railway.internal:8080`). See `levineslaw/src/lib/reaveProxy.ts`.

A redirect from Astro to `https://levineslaw.com/admin` loops. A Cloudflare worker that fetches the public Railway URL also fails: Railway overwrites `X-Forwarded-Host`, and `Host: levineslaw.com` is routed back to the service that owns the domain.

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
| `PUBLIC_CLIENT_WEBSITE_URL` | `https://levineslaw.com` |
| `PUBLIC_VAPI_PUBLIC_KEY` / `PUBLIC_VAPI_ASSISTANT_ID` | Unchanged |

Clerk proxy: `https://levineslaw.com/__clerk`.

Legacy **`app.levineslaw.com`** → **301** `levineslaw.com` (Reave middleware).

Do **not** attach `levineslaw.com` as a Railway custom domain on both services once the Worker is live — only the Worker should be the public apex.

## Astro Railway (`levineslaw`)

| Variable | Value |
|----------|--------|
| `PUBLIC_REAVE_APP_URL` | `https://levineslaw.com` |
| `PUBLIC_CMSPEAK_URL` | CMSpeak production URL |
| `PUBLIC_CLERK_PROXY_URL` | `/writers/__clerk` |

NFC: **`https://levineslaw.com/card`** (Worker → Reave).

## Vapi

Reave **`homepageVoice: true`** — `SiteVoiceWidget` on Reave-served paths. Astro may keep a slim FAB on marketing pages until you drop duplicate keys.

## Smoke tests

1. `https://levineslaw.com/` — Astro marketing.
2. `https://levineslaw.com/admin/` — Reave staff login.
3. `https://levineslaw.com/writers/login/` — Astro blog CMS (writers).
4. `https://app.levineslaw.com/admin/` — 301 → `https://levineslaw.com/admin/`.
5. `https://levineslaw.com/card` — Reave NFC / passkey flow.
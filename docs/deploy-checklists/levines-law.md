# Levine's Law — unified install (post–DNS cutover)

Marketing lives on **`eliteweblabs/levineslaw`** (Astro) at **`https://levineslaw.com`**. Staff OS is Reave (`INSTALL_CONFIG=levineslaw`). During staggered rollout, staff used **`app.levineslaw.com`** so Clerk could stay off the public apex. Cutover is live; finish aligning with the normal client pattern (same idea as **luxe.cleaning** / **rekko.studio**: one company apex, one Clerk proxy host for staff).

## Target shape

| Surface | Host | Service |
|--------|------|---------|
| Public site | `levineslaw.com` | Railway **levineslaw** (Astro) |
| Staff OS (`/admin`, `/card`, `/api`, `/__clerk`, `/c`, …) | `levineslaw.com` *via path routing* **or** `admin.levineslaw.com` | Railway **reave** (Levines Law project) |
| Legacy staff URL | `app.levineslaw.com` | **301** → canonical staff host (preserve path + query) |

`COMPANY_DOMAIN` = `levineslaw.com` everywhere.

### Path routing on the apex (recommended)

Cloudflare (or equivalent) must send **Reave** paths to the Reave service and everything else to Astro. Both cannot attach the same hostname on Railway without a router.

Example path prefix ideas for **Reave** (adjust to match your worker):

- `/admin`, `/admin/`
- `/card`, `/card/`
- `/api/`, `/__clerk`, `/c/`, `/focus`, `/doc/`, `/estimate/`, …

Until the worker is live, keep a dedicated staff hostname (`admin.levineslaw.com`) on the Reave service and point NFC there.

### `/admin` collision

Astro still has a **blog** admin at `/admin/login/` (writers). Reave owns **staff** `/admin/`. Do not point both services at the same hostname without path rules:

- **Short term:** staff on `admin.levineslaw.com`; writers stay on Astro `/admin/` on the marketing host.
- **Long term:** writers via **CMSpeak** launch + Reave `content_management`; retire Astro post admin when parity is met.

## Reave Railway (service `reave`)

Set after cutover:

| Variable | Value |
|----------|--------|
| `INSTALL_CONFIG` | `levineslaw` |
| `COMPANY_DOMAIN` | `levineslaw.com` |
| `PUBLIC_SITE_DOMAIN` | `levineslaw.com` when apex routing is live; else `admin.levineslaw.com` |
| `CLERK_PRIMARY_DOMAIN` | Same as `PUBLIC_SITE_DOMAIN` when staff use a dedicated admin host |
| `PUBLIC_CLIENT_WEBSITE_URL` | `https://levineslaw.com` — Reave `/` redirects to the marketing site |
| `PUBLIC_VAPI_PUBLIC_KEY` / `PUBLIC_VAPI_ASSISTANT_ID` | Same as today (Vapi module) |
| `homepageVoice` | `true` in `config/config-levineslaw.json` — Live Speak widget on Reave-served pages |

Clerk **Clerk-Proxy-Url** must match the browser host (`absoluteClerkProxyUrl` in `src/lib/clerkFrontendProxy.ts`). With `PUBLIC_SITE_DOMAIN` = apex, proxy is `https://levineslaw.com/__clerk`.

`app.levineslaw.com` requests hitting Reave are **301** to `levineslaw.com` (see `LEGACY_DOMAIN_REDIRECTS` in `src/middleware.ts`).

## Astro Railway (service `levineslaw`)

| Variable | Value |
|----------|--------|
| `PUBLIC_CMSPEAK_URL` | CMSpeak production URL |
| `PUBLIC_REAVE_APP_URL` | Canonical staff origin, e.g. `https://levineslaw.com` (with worker) or `https://admin.levineslaw.com` |
| `PUBLIC_VAPI_PUBLIC_KEY` / `PUBLIC_VAPI_ASSISTANT_ID` | Optional duplicate for marketing FAB until only Reave serves the widget |

NFC: program **`https://levineslaw.com/card`** once `/card` routes to Reave; until then use the staff host.

## Vapi

Use the **existing Reave Vapi module** (`SiteVoiceWidget` / `VoiceChatButton`) on Reave-served pages. The slim `VapiSiteChat` on Astro is a stand-in for marketing pages until apex routing merges staff + public or you drop duplicate keys from Astro.

## Smoke tests

1. `https://levineslaw.com/` — Astro, lockup logo, CMSpeak overlay.
2. Staff sign-in — canonical staff URL `/admin/login` (no Safari redirect loops).
3. `https://app.levineslaw.com/card` — 301 to apex/staff host; card + passkey flow.
4. Vapi — mic on production host (not localhost).
5. Legacy `app.levineslaw.com/admin/` — 301 to canonical staff `/admin/`.
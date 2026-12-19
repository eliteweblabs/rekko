---
feature: kinsta
defaultStatus: request
stage: 3
---

# Kinsta™ WordPress hosting deployment

**Visibility:** private add-on. Off unless `kinsta` is listed in install config `features[]`. Not enabled on current Reave installs — kept as a sellable module.

## Sibling services

- None — agent tools call the Kinsta REST API directly

## Required env vars

- `KINSTA_API_KEY` — MyKinsta → username → Company settings → API keys
- `KINSTA_COMPANY_ID` — MyKinsta company UUID (`?idCompany=…` or Billing details)
- `KINSTA_API_BASE_URL` — optional override (default `https://api.kinsta.com/v2`)
- `KINSTA_DRY_RUN` — optional `1` so write tools skip the live API
- `KINSTA_SSH_HOST` / `KINSTA_SSH_USER` / `KINSTA_SSH_PRIVATE_KEY` — optional WP-CLI over SSH (`exec_ssh`)
- `KINSTA_SSH_PORT` — optional (default 22)

## External setup

- Enable `kinsta` in install config `features[]`
- Create a Kinsta API key and copy the company UUID
- Optional: add per-environment SSH credentials for WP-CLI

## Checklist

- [ ] Set `KINSTA_API_KEY` and `KINSTA_COMPANY_ID` on the Astro service
- [ ] Test `list_kinsta_sites` and `clear_kinsta_cache`
- [ ] Optional: set `KINSTA_SSH_*` and test `exec_ssh`
- [ ] Set `moduleStatus.kinsta` → `deployed` in install config
- [ ] Run `node --import ./scripts/ts-extensionless-resolve.mjs --experimental-strip-types plugins/kinsta/verify-kinsta-fleet.ts`

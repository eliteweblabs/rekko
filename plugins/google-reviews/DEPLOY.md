---
feature: google_reviews
defaultStatus: deployed
stage: 1
---

# Google™ Reviews deployment

Public reviews on the client site. This is separate from Reviews Triage (`online_reviews`).

## Sibling services

- None — Google Places API (New) for the listing’s reviews

## Required env vars

- `GOOGLE_MAPS_API_KEY` — Places API (alias: `GOOGLE_PLACES_API_KEY`)

## External setup

- Enable `google_reviews` in install config `features[]` (or Add-ons)
- Admin → Settings → Google™ Reviews: Place ID or Maps URL, minimum stars, how many
- Place the block in the front-end site JSON (`config/sites/{key}-config.json`):

```json
"googleReviews": {
  "heading": "What clients are saying",
  "intro": "Reviews from our Google listing."
}
```

`"googleReviews": true` uses the heading “Reviews”. The landing template’s reviews section renders it (luxury, service, tech, editorial, vet). Omit the key and the block stays off.

## Checklist

- [ ] Add `google_reviews` to install `features[]`
- [ ] Set `GOOGLE_MAPS_API_KEY` on the Astro service
- [ ] Save the Place ID in Admin → Settings and use Check listing
- [ ] Add `landing.googleReviews` to the site JSON
- [ ] Confirm the public reviews section shows live quotes

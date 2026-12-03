# Google™ Reviews

Show the business’s Google reviews on the public site.

The module has to be on (`google_reviews`). The Google listing is configured in Admin → Settings. Placement is the front-end site JSON, not the admin screen.

This is not Reviews Triage (`online_reviews`). Triage is the admin inbox for replies. This module is the public block.

## Turn it on

Add `google_reviews` to the install `features` list, or enable it under Modules / Add-ons.

## Configure

Admin → Settings → Google™ Reviews:

- Place ID (`ChIJ…`) or a Google Maps URL
- Optional see-all link
- Minimum stars (1–5)
- How many to show (1–5)

Google’s Places API returns at most five reviews. Needs `GOOGLE_MAPS_API_KEY` or `GOOGLE_PLACES_API_KEY`.

## Place it

In `config/sites/{key}-config.json`, on `landing`:

```json
"googleReviews": {
  "heading": "What clients are saying",
  "intro": "Reviews from our Google listing."
}
```

`"googleReviews": true` uses the heading “Reviews”.

Landing templates that already have a reviews section render it: luxury, luxury conversion, service, tech, editorial, and vet. Omit `googleReviews` and nothing from this module is injected, even when the module is on.

Static `reviews.items` stay as fallback quotes. A `reviews` block that already has `googlePlaceId` keeps loading live reviews; the Place ID saved in Settings wins when the module is on.

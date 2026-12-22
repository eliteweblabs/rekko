---
feature: industry_research
defaultStatus: deployed
stage: 1
---

# industry_research — Industry Trend Posts

**Visibility:** private / ops-only. Official reave.app (`config-reave.json`) only. Client installs drop private features.

Agency module: per-client watchlists (industry + keywords + cadence), scheduled Brave research, Claude draft queue. After review, copy the draft or save a markdown draft into the client’s `{slug}-site` repo at `content/trend-drafts/`. Never publishes a live page.

## Required env vars

- `BRAVE_API_KEY` — web research
- `ANTHROPIC_API_KEY` (or gateway keys) — draft writing
- `DATABASE_URL` — watchlists and drafts
- **Cron:** `INDUSTRY_RESEARCH_POLL_SECRET` — auth for `GET /api/industry-research/poll`
- Optional: `INDUSTRY_RESEARCH_POLL_MINUTES` (default 60, min 15, max 720)
- Optional for site-repo save: `GITHUB_TOKEN` or GitHub App

## External setup

- Enable `industry_research` in `config-reave.json` `features[]`
- Add `trend-posts` to `footerNav`
- Railway cron: `GET https://{domain}/api/industry-research/poll?key=$INDUSTRY_RESEARCH_POLL_SECRET`

## Checklist

- [ ] Set `industry_research` in `features[]` on official reave.app
- [ ] Add `trend-posts` to `footerNav`
- [ ] Set `moduleStatus.industry_research` → `deployed`
- [ ] Set `BRAVE_API_KEY` and Claude keys
- [ ] Set `INDUSTRY_RESEARCH_POLL_SECRET` and Railway cron
- [ ] Create a watchlist per client (keywords, cadence, optional site repo)

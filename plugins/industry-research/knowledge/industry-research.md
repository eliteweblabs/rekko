---
title: Industry Trend Posts
slug: industry-research
---

# Industry Trend Posts

Private ops module on official reave.app. Researches each client’s industry keywords on a daily, weekly, or monthly cadence and writes a **draft** post into Admin → Trend Posts.

## Rules

- Scheduled runs never publish a live client page.
- After the owner reviews a draft, either copy it or save a markdown draft to the client site repo at `content/trend-drafts/{slug}.md`.
- Client sites do not need to run Reave. Set `websiteRepo` to `eliteweblabs/{slug}-site` (or the client’s front-end repo). Never write drafts to `eliteweblabs/rekko`.
- Research uses Brave Search with a recency window that matches the cadence (`pd` / `pw` / `pm`).
- If search returns nothing usable, skip the run instead of inventing a post.

## Agent tools

- `list_trend_watchlists` — clients, keywords, cadence, last run
- `run_industry_research` — run now (`watchlist_id` optional)
- `list_trend_drafts` — queue (`status=inbox` for open drafts)
- `update_trend_draft` — edit title/body or dismiss
- `save_trend_draft` — write the reviewed draft file to the client site repo

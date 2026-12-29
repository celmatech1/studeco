# Phase 1 — Schema & data-layer alignment (web ↔ Android)

## What was done

### SQL (`sql/PHASE1_ALIGN_WITH_APP.sql`)
- `post_likes`: ensure `id`, `reaction` (default `'like'`), `created_at`, unique `(post_id, user_id)`
- `post_bookmarks`: ensure `id`, unique `(post_id, user_id)`
- `profiles`: dual privacy columns `is_public` + `is_profile_private` with sync trigger
- Country default normalised to `'Malawi'` (maps `MW` → `Malawi`)
- Ensure `app_config` row `id = 'global'` exists (admin control-plane source of truth)
- Realtime publication best-effort for likes, bookmarks, app_config, profiles

### Web JS
- **`js/auth.js`**
  - `mapProfile`: reads both privacy columns; exposes `is_public` and `is_profile_private`
  - Country normalised to `Malawi`
  - `sanitizeProfileUpdates`: dual-writes privacy columns on every profile update
- **`js/db.js`**
  - `toggleLike` / `hasLiked` / `getMyReactionMap` already use `reaction`; hardened fallbacks if column missing
  - `mapAppConfigToFlags`: full mapping from `app_config` (including communities, create flags, announcements)
  - Search / public profile respect both privacy columns
- **`js/config.js`**
  - FEATURES defaults include `communities` and allow_* keys
  - Institutions fallback includes MZUNI; email tokens include mzuni

## Required ops step

Run in Supabase SQL Editor (production or staging):

```text
sql/PHASE1_ALIGN_WITH_APP.sql
```

Then verify:
1. Like a post on web → appears liked on Android (and reverse)
2. Toggle profile privacy on web → private on Android search
3. Admin toggles a flag in control plane (`studeco-app.vercel.app`) → web `getFeatureFlags` reflects it within ~30s

## Source of truth reminder

| Concern | Source |
|---------|--------|
| Feature / upload flags | `app_config` (id=`global`), mirrored to `feature_flags` by control plane |
| Admin UI | Android Admin Control Plane (primary) |
| Likes payload | `{ post_id, user_id, reaction: 'like' }` |
| Privacy | Dual-write `is_public` ↔ `is_profile_private` |
| Country | Display value `Malawi` |

## Next phase

**Phase 2 — Shared admin / control plane on web**
- Point or mirror web admin so all changes go through `app_config`
- Surface maintenance + global announcement banners on web shell
- Align admin section IDs/labels with control plane tabs

# Phase 3 — Core feature parity (feed, communities, messaging, profile)

## Goals
Match Android app behaviour and wording for everyday student features on the web.

## Changes

### Feed
- Filter label **Bookmarks → Saved** (same action as app Save)
- Empty state: “No saved posts yet…”
- **Report** button on posts (non-authors) → `submitReport({ targetType: 'post' })`
- Actions remain: Like, Comment, Save, Share, Edit, Remove
- **New post** gated by `allow_create_post` (UI + `createPost` in db.js)
- **Comments** gated by `allow_comments`

### Communities (DB: `groups`)
- UI labels: Create community, Community name, All communities, search placeholder
- Create gated by `allow_create_community` + `communities` flags
- Join / Leave / Request to join / Share already present

### Messaging
- Block / Unblock already present and aligned with `user_blocks`
- Edit / delete message APIs already in `db.js`

### Profile
- Privacy checkbox dual-writes `is_public` / `is_profile_private` (Phase 1)
- Label clarifies public vs private (same meaning as Android)

### Admin kill-switches enforced on web
| Flag | Effect |
|------|--------|
| `allow_create_post` | Blocks composer + createPost |
| `allow_comments` | Blocks submitComment |
| `allow_create_community` / `communities` | Blocks create community |
| Upload flags | Already enforced via assertUploadAllowed |

## Already aligned (no change needed)
- Like with `reaction: 'like'`
- Save → `post_bookmarks`
- Share post links
- Block user from profile and chat
- Friend/connection requests

## Next
**Phase 4** — Study Hub, Planner, Marketplace, Opportunities, AI, Notifications parity  
**Phase 5** — Remaining UI polish and missing buttons  
**Phase 6** — Hardening & QA

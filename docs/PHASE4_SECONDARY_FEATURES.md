# Phase 4 — Secondary features (Study, Planner, Marketplace, Opportunities, AI, Notifications)

## What changed

### Module kill-switches (same `app_config` as Android)
Each module checks live flags before rendering:

| Module | Flag key | If off |
|--------|----------|--------|
| Study Hub | `resources` (`feature_study_hub`) | Disabled empty state |
| Marketplace | `marketplace` | Disabled empty state |
| Opportunities | `opportunities` | Disabled empty state |
| Planner | `planner` | Disabled empty state |
| AI Tutor | `aiTutor` | Disabled empty state |
| Communities / Messages | `communities` / `messaging` | Hidden from nav |

Nav items are hidden when the matching module flag is off (`applyNavFeatureVisibility`).

### Create / upload gates
| Action | Flag |
|--------|------|
| Add study resource | `uploads_resources` (+ Study Hub on) |
| New marketplace listing | `allow_create_listing` (+ marketplace on) |
| Post opportunity | `opportunity_user_posts` (+ opportunities on) — already present |

DB layer also enforces:
- `createListing` → marketplace + allow_create_listing
- `createResource` → resources

### Labels & controls aligned with app
- Study hero title: **Study Hub** (not only “Resource library”)
- Note: Flashcards / Focus Timer / Streaks = Android app
- Resource action: **Save** (was Bookmark)
- Marketplace: **Report** on listings
- Planner note: reminders / exam countdowns strongest on Android
- Opportunities hero title simplified to **Opportunities**

### App-only (documented in UI, not ported)
- Offline downloads, Flashcards, Focus Timer, Study Streak
- WorkManager deadline / exam reminder notifications
- FCM push registration

### Notifications
Web already uses `getNotifications` / mark read from the same `notifications` table. No schema rename required in this phase.

## Verify
1. Turn off `feature_marketplace` in admin → Marketplace nav disappears; direct URL shows disabled card
2. Turn off `allow_create_listing` → “+ New listing” toast-blocks
3. Save a study resource → toast “Saved”
4. Report a listing → row in `reports`

## Next
**Phase 5** — UI/UX consistency pass (remaining buttons, empty states, theme-color)  
**Phase 6** — Hardening, docs, QA checklist

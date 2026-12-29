# Phase 2 — Shared admin / control plane (web ↔ Android)

## Source of truth

| Layer | Role |
|-------|------|
| **`app_config`** row `id = 'global'` | Primary live controls for web + Android |
| **`feature_flags`** | Legacy mirror (kept in sync when admin toggles) |
| **Admin Control Plane** (`https://studeco-app.vercel.app`) | Full UI (email studio, banners, AI schedule, marketing) |
| **Web `/admin`** | Operational admin + Feature & Upload Flags writing the same `app_config` |

## What changed on web

### `js/admin.js` — Feature & Upload Flags
- Reads/writes **`app_config`** (not only `feature_flags`)
- Mirrors each toggle into `feature_flags` so older code paths stay aligned
- Groups: Campus modules, Uploads, Student actions, Notifications, Platform
- Banner text editor: maintenance message + global announcement title/body/CTA
- Link to full Control Plane

### `admin.html` nav labels
Aligned with control plane wording:
- Overview & Pulse
- Students & Roles
- Content & Reports
- Institutions & Approvals
- Feature & Upload Flags
- AI Budget & Agents
- “Open Control Plane ↗”

### `js/app.js` — student shell
- **Maintenance banner** when `maintenance_mode` is on
- **Global announcement banner** when `global_announcement_enabled` is on
- Driven by the same `getFeatureFlags()` / `app_config` mapping from Phase 1

## Field mapping (web toggle → app_config)

| UI control | `app_config` field | Mirrored `feature_flags` key |
|------------|--------------------|------------------------------|
| Marketplace | `feature_marketplace` | `marketplace` |
| Messaging | `feature_messaging` | `messaging` |
| Planner | `feature_planner` | `planner` |
| AI Tutor | `feature_ai_tutor` | `aiTutor` |
| Opportunities | `feature_opportunities` | `opportunities` |
| Study Hub | `feature_study_hub` | `resources` |
| Communities | `feature_communities` | `communities` |
| Uploads master | `allow_uploads` | `uploads_*` |
| Post images | `allow_post_image_uploads` | `uploads_posts` |
| Chat files | `allow_chat_attachments` | `uploads_chat` |
| Study uploads | `allow_study_hub_uploads` | `uploads_resources` |
| Create post | `allow_create_post` | `allow_create_post` |
| Student opportunities | `allow_post_opportunity` | `opportunity_user_posts` |
| Maintenance | `maintenance_mode` | `maintenance_mode` |
| Announcement on | `global_announcement_enabled` | `global_announcement_enabled` |

## Verify

1. As platform_admin, open web `/admin` → **Feature & Upload Flags**
2. Turn off **Marketplace** → Android app should hide marketplace (after refresh / realtime)
3. Enable **Show global announcement**, save title/body → web student shell shows teal banner
4. Enable **Maintenance mode** → web shows red maintenance bar
5. Same toggles from Control Plane should still work (single `app_config` row)

## Next

**Phase 3 — Core feature parity** (feed, communities, messaging, profile buttons/labels and missing controls)

# Phase 5–6 — UI consistency & hardening

## Phase 5 (UI)
- Bottom nav label **Groups → Communities** on all app shell pages
- Canonical **theme-color** `#1a56db` (removed duplicate teal on `index.html`)
- Core action labels already aligned in Phases 3–4: Like, Save, Share, Report, Communities, Study Hub

## Phase 6 (Hardening)
- `scripts/qa-smoke.js` updated for current layout (no missing legacy sql/ docs)
- Alignment docs under `docs/PHASE*.md`
- Deploy checklist below

## Deploy checklist

### 1. Database (Supabase SQL Editor)
1. If fresh project: run `PRODUCTION_SCHEMA.sql`
2. Always run: **`sql/PHASE1_ALIGN_WITH_APP.sql`**
3. Confirm Realtime publication includes: `profiles`, `posts`, `post_likes`, `post_bookmarks`, `messages`, `notifications`, `app_config`, `feature_flags`

### 2. Frontend config (`js/config.js`)
- `SUPABASE_URL` / `SUPABASE_ANON_KEY` — live project
- `API_BASE_URL` — `https://studeco-app.vercel.app/api` (or your backend)
- `CONTROL_PLANE_URL` — control plane origin
- `STORAGE.PUBLIC_BASE_URL` — real R2 public URL if `PROVIDER: 'r2'`

### 3. Host static site
Deploy project root (HTML + `css/` + `js/` + `assets/`) to Firebase / Vercel / Netlify / Cloudflare Pages.

### 4. Smoke tests
```bash
node scripts/syntax-check.js
node scripts/qa-smoke.js
```
Then manually:
- Like / Save / Report a post on web → visible on Android
- Toggle Feature & Upload Flags in web admin → reflects on app
- Maintenance / announcement banners appear on student shell
- Module flags hide nav items

### 5. Admin
- Preferred full UI: https://studeco-app.vercel.app (Control Plane)
- Web `/admin` also writes the same `app_config` row

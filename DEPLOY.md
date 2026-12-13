# Stude-Co — Deployment instructions

## Critical: Email verification is required

By default **every dashboard page** (home, communities, messages, study, marketplace, opportunities, planner, AI, profile) refuses access until the user’s email is confirmed in Supabase Auth.

- Signup → user lands on `verify-email`
- They open the confirmation link from email → then log in → dashboard
- **Admin can turn the gate off** by setting the `email_verification` feature flag to `false` in the Admin UI (or directly in `feature_flags` table). Config default is `true`.

**Supabase setup (required for the gate to work):**
1. Authentication → Providers → Email → enable **Confirm email**
2. Authentication → URL configuration  
   - Site URL = your live domain  
   - Redirect URLs must include:  
     `https://yourdomain.com/login`  
     `https://yourdomain.com/login?verified=1`  
     `https://yourdomain.com/dashboard`  
     `https://yourdomain.com/verify-email`  
     `https://yourdomain.com/reset-password`

## 1. Database (must run all migrations)

Follow `docs/MIGRATIONS.md` **on a dev project first**.

Order:
1. `sql/schema-v2.sql` (or base schema)
2. `sql/fix-rls-v2.sql`
3. `sql/schema-v3-admin.sql`
4. `sql/schema-v4-extras.sql`
5. `sql/schema-v5-security.sql`
6. `sql/schema-v6-social-security.sql`
7. `sql/schema-v7-messaging-academic.sql`
8. `sql/schema-v8-verify-groups-admin.sql`
9. **`sql/schema-v9-fix-profiles-rls.sql`** ← fixes infinite recursion on profiles
10. `sql/schema-v10-admin-deploy.sql`
11. **`sql/schema-v11-complete-fix.sql`** ← fixes missing tables, RLS insert errors, storage avatars

Without v9, feeds, groups, messages and profile pages often stay empty.

Promote first admin:
```sql
update public.profiles set role = 'platform_admin' where email = 'you@example.com';
```

Storage: create public bucket `avatars`. Policies should allow authenticated users to upload only under their own `{user_id}/` prefix.

## 2. Frontend (static)

Host the project root (all HTML + `css/` + `js/` + `assets/`) on Netlify, Vercel, Cloudflare Pages, or any static host.

Edit `js/config.js`:
- `SUPABASE_URL` / `SUPABASE_ANON_KEY` (already set for your project)
- `API_BASE_URL` → your backend, e.g. `https://api.yourdomain.com/api` (or leave placeholder until backend is live)

## 3. Backend (optional but needed for AI + some admin routes)

```bash
cd backend
cp .env.example .env   # fill secrets – never commit .env
npm install
npm start
```

Deploy to Fly.io, Render, Railway, or a VPS. Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser.

## 4. Post-deploy checks

- [ ] Signup forces email confirmation before dashboard
- [ ] Unconfirmed user is redirected to `verify-email`
- [ ] After confirming + login, Home / Communities / Messages etc. load content
- [ ] Session restore after refresh
- [ ] Create post, react, comment
- [ ] Admin gate denies non-admins
- [ ] Mobile: bottom nav works, sidebar opens/closes
- [ ] HTTPS only
- [ ] `/api/health` returns ok (if backend deployed)

## 5. Backups

Enable Supabase backups / PITR. Keep `sql/` migrations in version control.

## Responsiveness

All app pages share the same shell (sidebar + topbar + bottom nav). CSS breakpoints at 900px / 700px / 600px handle mobile. Bottom nav appears under 900px. Test on phone after deploy.


## Database (consolidated)

**Prefer a single run of `sql/PRODUCTION_SCHEMA.sql`** instead of applying schema-v2…v18 one by one.

See `docs/APPLY_PRODUCTION_SCHEMA.md`.


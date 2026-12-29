# Stude-Co

Student social, academic and professional networking platform for Malawi and beyond.

**Aligned with the native Android app** (shared Supabase project, `app_config` control plane, same table contracts).

- Deploy: `DEPLOY.md`
- Schema align (run once on Supabase): `sql/PHASE1_ALIGN_WITH_APP.sql`
- Alignment notes: `docs/PHASE1_ALIGNMENT.md` … `docs/PHASE5_6_HARDENING.md`
- Offline QA: `node scripts/qa-smoke.js`

# Stude-Co 2.0 – Digital Campus

# Stude-Co – Deploy-ready student campus platform

## 1. Supabase setup (required)

1. Create a project at https://supabase.com  
2. SQL Editor – prefer **`PRODUCTION_SCHEMA.sql`**, then **`sql/PHASE1_ALIGN_WITH_APP.sql`**. Legacy order (if still using versioned files):
   - `sql/schema-v2.sql`
   - `sql/fix-rls-v2.sql`
   - `sql/schema-v3-admin.sql`
3. Storage → create **public** bucket: `avatars`
4. Authentication → Providers:
   - Email (disable “Confirm email” while testing)
   - Google (optional) – add Client ID/Secret and redirect URLs
5. Authentication → URL configuration: set Site URL to your deployed domain

## 2. Config

Edit `js/config.js`:

```js
SUPABASE_URL: 'https://YOUR_PROJECT.supabase.co',
SUPABASE_ANON_KEY: 'eyJ...',
SITE_URL: 'https://your-domain.com',
```

## 3. Create the first platform admin

Sign up normally, then in SQL Editor:

```sql
update public.profiles
set role = 'platform_admin'
where email = 'your-admin@email.com';
```

Open `/admin` and sign in with that account.

## 4. Deploy

Static hosting works:

```bash
npx serve .
# or deploy folder to Netlify / Vercel / Cloudflare Pages
```

Include all HTML, `css/`, `js/`, `assets/`.

## 5. Pages

| Path | Purpose |
|------|---------|
| `/` | Marketing landing |
| `signup` / `login` | Auth (+ Google, password reset) |
| `dashboard` | Student app |
| `admin` | Platform admin only |
| `about` | About |
| `terms` | Terms of Service |
| `privacy` | Privacy Policy |
| `guidelines` | Community Guidelines |

## 6. Admin capabilities

- Overview metrics (users, posts, groups, open reports, suspensions)
- Verify / suspend users, promote admins
- Moderate reports and delete posts
- Manage institutions (enable/disable, add)
- Feature flags (turn marketplace, messaging, etc. on/off)
- Manual subscription entitlements (Plus grants)

## 7. Student features

Institution vs public feeds, likes/comments, search, groups with approval, friends, notifications, messaging, marketplace, study resources, opportunities, planner, profile + avatar, report path via DB, education-level separation.

## 8. Operations notes

**Safeguarding:** secondary profiles can set `is_minor` / `safe_contact`; stronger defaults recommended for under-18.  

**Payments:** wire Stripe (or local provider) to a small backend; admin can grant Plus manually for scholarships.  

**Reliability:** use Supabase backups; keep SQL migrations in `sql/`; monitor Auth and API errors in Supabase dashboard.  

**Performance:** indexes included in schema; feed queries limited; add pagination cursors as volume grows.  

**Trust:** Terms, Privacy, Guidelines published; marketplace rules in Terms §6.

## 9. Support email

Replace `support@studeco.example` across pages before launch.

## Password reset (configure in Supabase)

1. Authentication → URL Configuration  
2. Site URL = your live domain  
3. Redirect URLs include: `https://YOUR_DOMAIN/reset-password`  
4. Users request reset on login → email link → **reset-password.html** → new password + confirm  

## University email rules

Listed universities require the email to contain the institution token (e.g. `kuhes`, `mubas`).  
Secondary students and “Other” may use any email.  

Support: support.studeco@gmail.com · +265 896 144 664  

SQL order now includes: schema-v2 → fix-rls-v2 → schema-v3-admin → schema-v4-extras  


## Stude-Co 2.0 extras
- Migrations: see `docs/MIGRATIONS.md` (**apply through schema-v9 at minimum**)
- Security notes: `docs/SECURITY_AUDIT.md`
- Limitations: `docs/KNOWN_LIMITATIONS.md`
- Deploy: `DEPLOY.md`
- Backend: `backend/README.md`
- Offline QA: `node scripts/qa-smoke.js`

## Email verification (required by default)
Users **must** confirm their email before any dashboard page loads.
- Controlled by feature flag `email_verification` (default `true`)
- Admin can disable it in the Admin panel / `feature_flags` table
- Supabase → Authentication → Providers → Email → enable **Confirm email**
- Full setup: see `DEPLOY.md`

## Multi-page app
- `dashboard` = Home feed only
- Separate pages: communities, messages, study, marketplace, opportunities, planner, ai, profile
- Shared responsive shell + bottom nav on mobile
- Email gate runs on every page before content renders

# Stude-Co uploads → Cloudflare R2

All new file uploads (avatars, post images, chat attachments, study resources, group avatars) go through **Cloudflare R2**. Supabase still stores **metadata and URLs** only (`avatar_url`, `image_url`, `file_url`, etc.).

Browser flow:

1. User picks a file in the web app  
2. App calls `POST /api/storage/presign` with the user’s Supabase JWT  
3. API returns a short-lived R2 **PUT** URL + public URL  
4. Browser uploads the file **directly to R2**  
5. App saves the **public URL** into Supabase  

Secrets never leave the backend.

---

## 1. Cloudflare setup

1. Open [Cloudflare Dashboard](https://dash.cloudflare.com) → **R2**  
2. **Create bucket**, e.g. `studeco-uploads`  
3. Enable **public access**:
   - Prefer a **custom domain** (e.g. `cdn.yourdomain.com`) connected to the bucket, **or**
   - Use the bucket’s `r2.dev` public URL  
4. **Manage R2 API Tokens** → Create token with **Object Read & Write** on that bucket  
5. Copy:
   - Account ID  
   - Access Key ID  
   - Secret Access Key  

---

## 2. Backend env (required)

In `backend/.env` (or Vercel/Railway/Render env):

```bash
# Existing
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
CORS_ORIGIN=https://studeco.space,http://localhost:3000

# Cloudflare R2 — paste your values
R2_ACCOUNT_ID=your_cloudflare_account_id
R2_ACCESS_KEY_ID=your_r2_access_key_id
R2_SECRET_ACCESS_KEY=your_r2_secret_access_key
R2_BUCKET_NAME=studeco-uploads
R2_PUBLIC_BASE_URL=https://cdn.yourdomain.com
```

`R2_PUBLIC_BASE_URL` = public base with **no trailing slash** (must match what browsers will use to load images).

Install & run:

```bash
cd backend
npm install
npm start
# API on :3001  →  GET /api/storage/status should show configured: true
```

Deploy this backend (same place as `API_BASE_URL`).

---

## 3. Frontend config placeholders

In `js/config.js`:

```js
API_BASE_URL: 'https://YOUR_API_HOST/api',

STORAGE: {
  PROVIDER: 'r2', // 'r2' | 'supabase' | 'auto'
  PUBLIC_BASE_URL: 'https://YOUR_R2_PUBLIC_BASE_URL', // same as R2_PUBLIC_BASE_URL
  PRESIGN_ENDPOINT: '' // optional; default API_BASE_URL + '/storage/presign'
},
```

- `PROVIDER: 'r2'` — always use R2 (needs working API + env)  
- `PROVIDER: 'supabase'` — old Supabase Storage only  
- `PROVIDER: 'auto'` — R2 if `PUBLIC_BASE_URL` is set and not a placeholder  

---

## 4. CORS on R2

Allow browser **PUT** from your site:

Cloudflare R2 bucket → **Settings** → CORS policy example:

```json
[
  {
    "AllowedOrigins": [
      "https://studeco.space",
      "http://localhost:3000"
    ],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

---

## 5. What is synced with Supabase

| Upload type        | Object key pattern              | Supabase field   |
|--------------------|---------------------------------|------------------|
| Profile avatar     | `{userId}/avatar.{ext}`         | `profiles.avatar_url` |
| Post image         | `{userId}/posts/{ts}.{ext}`     | `posts.image_url` |
| Chat attachment    | `{userId}/chat/{ts}.{ext}`      | message attachment URL |
| Study resource     | `{userId}/resources/{ts}.{ext}` | `resources.file_url` (or similar) |
| Group avatar       | `groups/{groupId}/avatar.{ext}` | `groups.avatar_url` |

Old files already on Supabase Storage keep working if their URLs remain valid. New uploads use R2.

---

## 6. Quick test

1. Set all `R2_*` env vars and redeploy API  
2. Set `js/config.js` `API_BASE_URL` + `STORAGE.PUBLIC_BASE_URL`  
3. Open site → log in → upload profile photo  
4. Confirm:
   - Network: `POST .../storage/presign` → 200  
   - Network: `PUT` to `*.r2.cloudflarestorage.com` or your CDN → 200  
   - Image loads from `R2_PUBLIC_BASE_URL/...`  

Status check (no auth): `GET {API_BASE_URL}/storage/status`

---

## 7. Android app

Point the app at the same public URLs stored in Supabase. If the app uploads via Supabase Storage today, either:

- Call the same `/api/storage/presign` + PUT to R2, or  
- Keep reading R2 public URLs from Supabase while you migrate the app upload path  

Web is fully on R2 once the steps above are done.

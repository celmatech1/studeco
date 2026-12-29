# Stude-Co Backend

Lightweight Express API for operations that must not trust the browser alone:

- Health check
- AI Tutor proxy (Gemini primary, OpenAI optional fallback) – keys stay server-side
- Admin suspend (service-role + JWT role check)
- Reports / verify helpers

## Setup

```bash
cd backend
cp .env.example .env   # fill real values – never commit .env
npm install
npm start
```

Point the frontend `API_BASE_URL` in `js/config.js` at this service, e.g. `https://your-api.example.com/api` or `http://localhost:3001/api`.

## Environment (critical)

| Variable | Purpose |
|----------|---------|
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | JWT verification |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged ops + AI usage tracking (**never** in frontend) |
| `GEMINI_API_KEY` | Primary AI provider |
| `AI_MODEL` / `GEMINI_MODEL` | e.g. `gemini-2.0-flash` (verify against current Google docs) |
| `AI_ENABLED` | `true` to enable the route |
| `AI_DAILY_LIMIT` | Per-user daily request quota (default 50) |
| `OPENAI_API_KEY` | Optional fallback |
| `CORS_ORIGIN` | Comma-separated exact origins (no `*` in production) |

## Security

- All protected routes verify the Supabase access token.
- Service role key is used only on the server.
- CORS is restricted to configured origins.
- Global + AI-specific rate limiting.
- Daily AI quota enforced server-side via `ai_usage` table (schema-v16).
- Helmet security headers; centralized error handler (no stack leakage).

## Tests

```bash
npm test
```

## Apply schema-v16

See `docs/MIGRATIONS.md` and `docs/SECURITY_PHASE1.md`.

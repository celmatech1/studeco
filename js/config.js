/**
 * Stude-Co Configuration — aligned with Android AppConfig.kt
 * Official site: https://studeco.space
 * Support: support@studeco.space · +265 896 144 664
 * AI + storage API: https://studeco-app.vercel.app/api (same control plane as Android)
 *
 * Supabase Auth → URL Configuration (critical for email links):
 *   Site URL = https://studeco.space  (or your GitHub Pages custom domain)
 *   Redirect URLs MUST include:
 *     https://studeco.space/verify-email.html
 *     https://studeco.space/reset-password.html
 *     https://studeco.space/dashboard.html
 *     https://studeco.space/login.html
 *     https://studeco.space/post.html
 * If verify-email.html is missing from Redirect URLs, confirmation emails
 * fall back to Site URL (often the homepage).
 */
const StudeCoConfig = {
  SUPABASE_URL: 'https://jeznlavevyxyzhairdfo.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Implem5sYXZldnl4eXpoYWlyZGZvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM0MzM1MDUsImV4cCI6MjEwOTAwOTUwNX0.HmjwNxohRhfCdvjojcA_xe13S9u9F2KWiFFW9GF1-Lo',
  // Same backend as Android (AI Tutor, R2 presign, push, admin)
  API_BASE_URL: 'https://studeco-app.vercel.app/api', // live control plane (same as Android)
  CONTROL_PLANE_URL: 'https://studeco-app.vercel.app',
  VAPID_PUBLIC_KEY: '', // optional; otherwise fetched from backend /api/push/vapid-public-key
  // AI chat — same path Android uses (API_BASE_URL + /ai/chat)
  AI_ENDPOINT: 'https://studeco-app.vercel.app/api/ai/chat',
  AI_API_KEY: '', // NEVER set client-side provider keys

  APP_NAME: 'Stude-Co',
  APP_TAGLINE: 'Student social, academic and professional networking',
  // Aligned with Android AppConfig.SUPPORT_EMAIL / SUPPORT_PHONE
  SUPPORT_EMAIL: 'support@studeco.space',
  SUPPORT_PHONE: '+265 896 144 664',
  SUPPORT_WHATSAPP: '265896144664',
  // Canonical production origin (Android AppConfig.OFFICIAL_WEBSITE)
  OFFICIAL_WEBSITE: 'https://studeco.space',
  // Prefer live origin when hosted (GitHub Pages / custom domain); fall back to official site
  SITE_URL: (typeof window !== 'undefined' && window.location && window.location.origin &&
    window.location.protocol !== 'file:')
    ? window.location.origin
    : 'https://studeco.space',

  /**
   * ============================================================
   * ANDROID / APP DOWNLOAD – SINGLE SOURCE OF TRUTH
   * ============================================================
   * Edit these values to update the download button site-wide
   * (top banner, download page, footers). No other file needed.
   * Admin: change APK_URL / VERSION here when you publish a new
   * GitHub Release. Set ENABLED to false to hide the top banner.
   * ============================================================
   */

  /**
   * ============================================================
   * FILE STORAGE – Cloudflare R2 (via backend presign)
   * Folder names MUST match Android StorageUploadHelper + admin-dashboard:
   *   post-images | post-videos | study-resources | chat-attachments
   *   avatars | groups | marketplace-images | uploads
   * Browser never holds R2 secrets. Uploads:
   *   1) POST {API_BASE_URL}/storage/presign  (with Supabase JWT)
   *   2) PUT file to the returned uploadUrl (R2)
   *   3) Save returned publicUrl into Supabase rows (avatar_url, image_url, …)
   * PROVIDER: 'r2' | 'supabase' | 'auto'
   * PUBLIC_BASE_URL is optional on the client (server returns publicUrl).
   * ============================================================
   */
  STORAGE: {
    PROVIDER: 'r2', // 'r2' | 'supabase' | 'auto'
    // Leave blank to trust publicUrl from the API; set only if you need client-side URL building
    PUBLIC_BASE_URL: 'https://pub-c069ca473fdd402ab107132987ee7474.r2.dev',
    PRESIGN_ENDPOINT: '', // default = API_BASE_URL + '/storage/presign'
    // Canonical folder ids (Android + control-plane)
    FOLDERS: {
      postImages: 'post-images',
      postVideos: 'post-videos',
      studyResources: 'study-resources',
      chatAttachments: 'chat-attachments',
      avatars: 'avatars',
      groups: 'groups',
      marketplace: 'marketplace-images',
      uploads: 'uploads'
    }
  },

  DOWNLOAD: {
    ENABLED: true,
    VERSION: '1.0.5',
    APK_URL: 'https://github.com/celmatech1/studeco-application-/releases/download/v1.0.5/App-release.Apk',
    RELEASES_PAGE: 'https://github.com/celmatech1/studeco-application-/releases/latest',
    LABEL: 'Download for Android',
    SUBTITLE: 'Official APK · Free · Malawi',
    PUBLISHER: 'Celma Tech',
    COUNTRY: 'Malawi'
  },

  // University email must contain these tokens (case-insensitive)
  INSTITUTION_EMAIL_TOKENS: {
    kuhes: ['kuhes'],
    unima: ['unima', 'unimalawi'],
    mubas: ['mubas'],
    must: ['must'],
    luanar: ['luanar'],
    mzuni: ['mzuni', 'mzuni.ac'],
    mca: ['mca']
  },
  /**
   * Local defaults only. Live source of truth is app_config (id=global)
   * via StudeCoDB.getFeatureFlags() — same row the Android admin control plane edits.
   */
  FEATURES: {
    marketplace: true,
    resources: true,          // feature_study_hub
    messaging: true,
    planner: true,
    aiTutor: true,            // feature_ai_tutor
    opportunities: true,
    opportunity_user_posts: true,
    communities: true,        // feature_communities (DB table: groups)
    friends: true,
    notifications: true,
    notif_messages: true,
    notif_groups: true,
    notif_social: true,
    notif_admin: true,
    email_verification: true,
    uploads_posts: true,
    uploads_chat: true,
    uploads_resources: true,
    uploads_avatar: true,
    group_avatars: true,
    group_polls: true,
    allow_create_post: true,
    allow_create_listing: true,
    allow_create_community: true,
    allow_comments: true,
    allow_registration: true
  },
  STORAGE_KEYS: {
    session: 'studeco_session',
    user: 'studeco_user',
    feedFilter: 'studeco_feed_filter',
    theme: 'studeco_theme'
  },
  // Fallback list — prefer public.institutions from Supabase when available
  INSTITUTIONS: {
    kuhes: 'Kamuzu University of Health Sciences (KUHES)',
    unima: 'University of Malawi',
    mubas: 'Malawi University of Business and Applied Sciences',
    must: 'Malawi University of Science and Technology',
    luanar: 'Lilongwe University of Agriculture and Natural Resources',
    mzuni: 'Mzuzu University',
    mca: 'Malawi College of Accountancy',
    other_uni: 'Other university (request verification)',
    other_sec: 'Other secondary school (request verification)'
  }
};
window.StudeCoConfig = StudeCoConfig;

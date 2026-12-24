/**
 * Stude-Co Configuration
 * Supabase Auth → URL Configuration (critical for email links):
 *   Site URL = https://YOUR_DOMAIN
 *   Redirect URLs MUST include:
 *     https://YOUR_DOMAIN/verify-email.html
 *     https://YOUR_DOMAIN/reset-password.html
 *     https://YOUR_DOMAIN/dashboard.html
 *     https://YOUR_DOMAIN/login.html
 * If verify-email.html is missing from Redirect URLs, confirmation emails
 * fall back to Site URL (often the homepage).
 * Set SITE_URL below to your production origin when deploying.
 */
const StudeCoConfig = {
  SUPABASE_URL: 'https://jeznlavevyxyzhairdfo.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Implem5sYXZldnl4eXpoYWlyZGZvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM0MzM1MDUsImV4cCI6MjEwOTAwOTUwNX0.HmjwNxohRhfCdvjojcA_xe13S9u9F2KWiFFW9GF1-Lo',
  API_BASE_URL: 'https://stude-co.vercel.app/api', // e.g. http://localhost:3001/api once backend is running
  VAPID_PUBLIC_KEY: '', // optional; otherwise fetched from backend /api/push/vapid-public-key
  AI_ENDPOINT: '', // optional override; default is API_BASE_URL + '/ai/chat'
  AI_API_KEY: '', // NEVER set client-side provider keys

  APP_NAME: 'Stude-Co',
  APP_TAGLINE: 'Student social, academic and professional networking',
  SUPPORT_EMAIL: 'support.studeco@gmail.com',
  SUPPORT_PHONE: '+265896144664',
  SUPPORT_WHATSAPP: '265896144664',
  SITE_URL: typeof window !== 'undefined' ? window.location.origin : '',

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
    mca: ['mca']
  },
  FEATURES: {
    marketplace: true,
    resources: true,
    messaging: true,
    planner: true,
    aiTutor: true, // Requires backend AI_ENABLED + GEMINI_API_KEY
    opportunities: true,
    opportunity_user_posts: true, // admin can disable student-created opportunities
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
    group_polls: true
  },
  STORAGE_KEYS: {
    session: 'studeco_session',
    user: 'studeco_user',
    feedFilter: 'studeco_feed_filter',
    theme: 'studeco_theme'
  },
  INSTITUTIONS: {
    kuhes: 'Kamuzu University of Health Sciences (KUHES)',
    unima: 'University of Malawi',
    mubas: 'Malawi University of Business and Applied Sciences',
    must: 'Malawi University of Science and Technology',
    luanar: 'Lilongwe University of Agriculture and Natural Resources',
    mca: 'Malawi College of Accountancy',
    other_uni: 'Other university (request verification)',
    other_sec: 'Other secondary school (request verification)'
  }
};
window.StudeCoConfig = StudeCoConfig;

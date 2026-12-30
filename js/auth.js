/**
 * Stude-Co Auth – Supabase + Google + password reset
 */
const StudeCoAuth = (function () {
  const cfg = window.StudeCoConfig || {};
  const KEYS = cfg.STORAGE_KEYS || {};
  let supabaseClient = null;

  function hasRealKeys() {
    return cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes('YOUR_PROJECT_ID') &&
           cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes('YOUR_SUPABASE');
  }

  function getClient() {
    if (supabaseClient) return supabaseClient;
    if (!hasRealKeys() || !window.supabase) return null;
    supabaseClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    return supabaseClient;
  }

  function saveLocal(user) {
    localStorage.setItem(KEYS.user, JSON.stringify(user));
    localStorage.setItem(KEYS.session, 'true');
  }

  function clearLocal() {
    localStorage.removeItem(KEYS.user);
    localStorage.removeItem(KEYS.session);
  }

  function getCurrentUser() {
    try {
      const raw = localStorage.getItem(KEYS.user);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function isLoggedIn() {
    // localStorage is a fast cache only — restoreSession / getSession is the source of truth
    return !!localStorage.getItem(KEYS.session) && !!getCurrentUser();
  }

  async function hasValidSession() {
    const c = getClient();
    if (!c) return isLoggedIn();
    try {
      const { data: { session } } = await c.auth.getSession();
      if (!session?.user) {
        clearLocal();
        return false;
      }
      return true;
    } catch {
      return isLoggedIn();
    }
  }

  function needsProfileCompletion(user) {
    return !user.educationLevel || !user.institution;
  }

  async function fetchProfile(userId) {
    const c = getClient();
    if (!c) return null;
    const { data, error } = await c.from('profiles').select('*').eq('id', userId).single();
    if (error) return null;
    return data;
  }

  /** Normalise country so web (MW) and app (Malawi) stay consistent. */
  function normaliseCountry(value, fallback) {
    var raw = (value != null && String(value).trim() !== '') ? String(value).trim() : (fallback || 'Malawi');
    var upper = raw.toUpperCase();
    if (upper === 'MW' || upper === 'MALAWI') return 'Malawi';
    return raw;
  }

  /**
   * Resolve privacy from either column.
   * Canonical: is_public (web RLS) and is_profile_private (Android) stay inverse of each other.
   */
  function resolvePrivacy(p) {
    if (!p) return { is_public: true, is_profile_private: false };
    if (p.is_profile_private === true) return { is_public: false, is_profile_private: true };
    if (p.is_profile_private === false) return { is_public: true, is_profile_private: false };
    if (p.is_public === false) return { is_public: false, is_profile_private: true };
    return { is_public: true, is_profile_private: false };
  }

  function mapProfile(p, fallback = {}) {
    var privacy = resolvePrivacy(p);
    return {
      id: p?.id || fallback.id,
      email: p?.email || fallback.email,
      fullName: p?.full_name || fallback.fullName || '',
      educationLevel: (function () {
        var raw = (p && p.education_level) || fallback.educationLevel || null;
        if (!raw) return null;
        var s = String(raw).toLowerCase();
        if (s.indexOf('second') === 0 || s === 'sec') return 'secondary';
        if (s.indexOf('univ') === 0 || s === 'uni' || s === 'college' || s === 'tertiary') return 'university';
        return raw;
      })(),
      country: normaliseCountry(p?.country, fallback.country || 'Malawi'),
      institution: p?.institution || fallback.institution || null,
      programme: p?.programme || fallback.programme || '',
      bio: p?.bio || '',
      avatar_url: p?.avatar_url || null,
      age: p?.age || null,
      is_public: privacy.is_public,
      is_profile_private: privacy.is_profile_private,
      show_email_on_profile: !!p?.show_email_on_profile,
      plan: p?.plan || 'free',
      role: p?.role || 'student',
      is_verified: !!p?.is_verified,
      email_verified: p?.email_verified === true || !!p?.email_verified,
      institution_verified: !!p?.institution_verified,
      pending_institution: p?.pending_institution || null,
      is_suspended: !!p?.is_suspended,
      suspended_reason: p?.suspended_reason || null,
      is_minor: !!p?.is_minor,
      ai_bonus_quota: p?.ai_bonus_quota != null ? Number(p.ai_bonus_quota) : 0,
      settings: p?.settings || {},
      // Presence columns — Android ProfileDto uses is_online + last_seen_at
      is_online: p?.is_online === true,
      last_seen_at: p?.last_seen_at || p?.last_seen || null,
      last_seen: p?.last_seen || p?.last_seen_at || null
    };
  }

  function emailVerificationRequired() {
    // Config default
    const flags = (cfg.FEATURES || {});
    if (flags.email_verification === false) return false;
    // Optional live override from feature_flags cache (admin can disable)
    try {
      if (window.__STUDECO_FLAGS && window.__STUDECO_FLAGS.email_verification === false) return false;
    } catch (e) {}
    return true; // strict by default
  }

  /** True when Supabase Auth has confirmed the email (or feature is off). */
  function isAuthEmailConfirmed(authUser) {
    if (!authUser) return false;
    if (authUser.email_confirmed_at || authUser.confirmed_at) return true;
    // Google / OAuth identities are treated as verified — do not send them to verify-email
    try {
      var provider = (authUser.app_metadata && (authUser.app_metadata.provider || (authUser.app_metadata.providers && authUser.app_metadata.providers[0]))) || '';
      if (provider && String(provider).toLowerCase() !== 'email') return true;
      var identities = authUser.identities || [];
      for (var i = 0; i < identities.length; i++) {
        var ip = identities[i] && identities[i].provider;
        if (ip && String(ip).toLowerCase() !== 'email') return true;
      }
    } catch (e) {}
    return false;
  }

  /**
   * Prefer Supabase Auth email_confirmed_at. profiles.email_verified is a mirror only.
   */
  function needsEmailVerification(user, authUser) {
    if (!emailVerificationRequired()) return false;
    // Auth user is authoritative when present
    if (authUser) return !isAuthEmailConfirmed(authUser);
    // No auth user object: local profile mirror is NOT enough to skip verification
    // (prevents stale localStorage.email_verified from opening the dashboard)
    if (user && user.email_verified === true && user._emailConfirmedByAuth === true) return false;
    return true;
  }

  async function getAuthUser() {
    const c = getClient();
    if (!c) return null;
    const { data } = await c.auth.getUser();
    return data?.user || null;
  }

  /** Mirror Supabase confirmation onto profiles.email_verified (best-effort). */
  async function syncEmailVerifiedFromAuth(authUser) {
    if (!authUser || !isAuthEmailConfirmed(authUser)) return false;
    const c = getClient();
    if (!c) return true;
    try {
      await c.from('profiles').update({
        email_verified: true,
        updated_at: new Date().toISOString()
      }).eq('id', authUser.id);
    } catch (e) {}
    return true;
  }

  /** Async gate for pages: returns true if allowed to stay, false if redirected. */
  async function ensureEmailConfirmedOrRedirect() {
    if (!emailVerificationRequired()) return true;
    if (/verify-email(?:\.html)?\/?$/i.test(location.pathname)) return true;
    const c = getClient();
    if (!c) return true;
    const { data: { session } } = await c.auth.getSession();
    const authUser = session?.user || null;
    if (!authUser) {
      // May be on verify page after signup with no session — allow verify-email only
      if (!/verify-email(?:\.html)?\/?$/i.test(location.pathname)) {
        window.location.href = 'login';
      }
      return false;
    }
    if (!isAuthEmailConfirmed(authUser)) {
      try {
        sessionStorage.setItem('studeco_pending_email', authUser.email || '');
      } catch (e) {}
      const profile = await fetchProfile(authUser.id);
      const user = mapProfile(profile, {
        id: authUser.id,
        email: authUser.email,
        fullName: authUser.user_metadata?.full_name
      });
      user.email_verified = false;
      user._emailConfirmedByAuth = false;
      saveLocal(user);
      window.location.href = 'verify-email.html';
      return false;
    }
    await syncEmailVerifiedFromAuth(authUser);
    const profile = await fetchProfile(authUser.id);
    const user = mapProfile(profile, {
      id: authUser.id,
      email: authUser.email,
      fullName: authUser.user_metadata?.full_name
    });
    user.email_verified = true;
    user._emailConfirmedByAuth = true;
    saveLocal(user);
    return true;
  }

  /** Resend Supabase confirmation email (built-in). */
  async function requestEmailVerification(emailOverride) {
    const c = getClient();
    if (!c) return { success: false, message: 'Not configured' };
    const u = getCurrentUser();
    const email = emailOverride || u?.email;
    if (!email) return { success: false, message: 'No email address' };
    const { error } = await c.auth.resend({
      type: 'signup',
      email,
      options: {
        emailRedirectTo: (typeof window !== 'undefined' ? window.location.origin : '') + '/verify-email.html'
      }
    });
    if (error) return { success: false, message: error.message };
    return {
      success: true,
      message: 'Confirmation email sent. Open the link in that message, then log in.'
    };
  }

  /**
   * After user clicks Supabase link or returns with a session, refresh local user.
   * Kept for API compatibility with verify-email — no app-side OTP.
   */
  async function verifyEmailCode() {
    return checkEmailConfirmationStatus();
  }

  async function checkEmailConfirmationStatus() {
    const c = getClient();
    if (!c) return { success: false, message: 'Not configured' };
    const { data: sess } = await c.auth.getSession();
    let authUser = sess?.session?.user || null;
    if (!authUser) {
      const { data } = await c.auth.getUser();
      authUser = data?.user || null;
    }
    if (!authUser) {
      return {
        success: false,
        needsLogin: true,
        message: 'Open the confirmation link in your email, then log in here.'
      };
    }
    if (!isAuthEmailConfirmed(authUser)) {
      return {
        success: false,
        message: 'Email not confirmed yet. Check your inbox (and spam) for the Supabase link.'
      };
    }
    await syncEmailVerifiedFromAuth(authUser);
    const profile = await fetchProfile(authUser.id);
    const user = mapProfile(profile, {
      id: authUser.id,
      email: authUser.email,
      fullName: authUser.user_metadata?.full_name
    });
    user.email_verified = true;
    saveLocal(user);
    return { success: true, user };
  }

  /** Only allow safe profile columns from the client. Privileged fields are protected by DB trigger too. */
  function sanitizeProfileUpdates(updates) {
    const allowed = {
      full_name: updates.fullName != null ? updates.fullName : updates.full_name,
      education_level: updates.educationLevel != null ? updates.educationLevel : updates.education_level,
      country: updates.country != null ? normaliseCountry(updates.country) : undefined,
      institution: updates.institution,
      programme: updates.programme,
      bio: updates.bio,
      age: updates.age != null && updates.age !== '' ? parseInt(updates.age, 10) : undefined,
      avatar_url: updates.avatar_url,
      settings: updates.settings,
      last_seen: updates.last_seen,
      show_email_on_profile: updates.show_email_on_profile,
      updated_at: new Date().toISOString()
    };

    // Dual-write privacy so web RLS (is_public) and Android (is_profile_private) stay in sync
    if (updates.is_public !== undefined || updates.is_profile_private !== undefined) {
      var isPublic;
      if (updates.is_public !== undefined) {
        isPublic = !!updates.is_public;
      } else {
        isPublic = !updates.is_profile_private;
      }
      allowed.is_public = isPublic;
      allowed.is_profile_private = !isPublic;
    }

    Object.keys(allowed).forEach(k => {
      if (allowed[k] === undefined) delete allowed[k];
    });
    return allowed;
  }

  async function updateProfileRow(c, userId, payload) {
    const clean = { ...payload };
    let { error } = await c.from('profiles').update(clean).eq('id', userId);
    if (error && (error.code === '42703' || /is_profile_private|show_email_on_profile|column/i.test(error.message || ''))) {
      const retry = { ...clean };
      delete retry.is_profile_private;
      delete retry.show_email_on_profile;
      const res = await c.from('profiles').update(retry).eq('id', userId);
      error = res.error;
    }
    return { error };
  }

  async function signUp(formData) {
    const c = getClient();
    if (!c) return { success: false, message: 'Configure Supabase keys in js/config.js' };
    const verifyRedirect = (typeof window !== 'undefined' ? window.location.origin : '') + '/verify-email.html';
    const { data, error } = await c.auth.signUp({
      email: formData.email,
      password: formData.password,
      options: {
        emailRedirectTo: verifyRedirect,
        data: {
          full_name: formData.fullName,
          education_level: formData.educationLevel,
          country: formData.country,
          institution: formData.institution,
          programme: formData.programme,
          plan: formData.plan || 'free'
        }
      }
    });
    if (error) return { success: false, message: error.message };

    // Prefer storing pending email for the "check your inbox" page
    try { sessionStorage.setItem('studeco_pending_email', formData.email); } catch (e) {}

    // No session => Supabase Confirm email is ON (expected production path)
    if (!data.session) {
      return {
        success: true,
        needsVerification: true,
        message: 'We sent a confirmation link to your email. Open it, then log in.'
      };
    }

    await new Promise(r => setTimeout(r, 500));
    const authUser = data.user;
    const profile = await fetchProfile(authUser.id);
    const user = mapProfile(profile, {
      id: authUser.id,
      email: formData.email,
      fullName: formData.fullName,
      educationLevel: formData.educationLevel,
      country: formData.country,
      institution: formData.institution,
      programme: formData.programme
    });

    if (formData.institution === 'other_uni' || formData.institution === 'other_sec' || formData.institution === 'other') {
      try {
        await c.from('profiles').update({
          pending_institution: formData.institution,
          institution_verified: false
        }).eq('id', authUser.id);
      } catch (e) {}
    }

    const confirmed = isAuthEmailConfirmed(authUser);
    if (emailVerificationRequired() && !confirmed) {
      user.email_verified = false;
      saveLocal(user);
      // Session exists but email not confirmed (unusual); still send them to verify page
      try {
        await c.auth.resend({
          type: 'signup',
          email: formData.email,
          options: {
            emailRedirectTo: window.location.origin + '/verify-email.html'
          }
        });
      } catch (e) {}
      return {
        success: true,
        needsVerification: true,
        user,
        message: 'Confirm your email via the link we sent, then continue.'
      };
    }

    if (confirmed) {
      await syncEmailVerifiedFromAuth(authUser);
      user.email_verified = true;
    }
    saveLocal(user);
    return { success: true, user };
  }

  async function signIn(email, password) {
    const c = getClient();
    if (!c) return { success: false, message: 'Configure Supabase keys in js/config.js' };
    const { data, error } = await c.auth.signInWithPassword({ email, password });
    if (error) {
      const msg = error.message || '';
      if (/confirm|verified|validation/i.test(msg)) {
        try { sessionStorage.setItem('studeco_pending_email', email); } catch (e) {}
        return {
          success: false,
          needsVerification: true,
          message: 'Please confirm your email first. Open the link we sent, or resend from the verification page.'
        };
      }
      return { success: false, message: error.message };
    }
    const authUser = data.user;
    if (emailVerificationRequired() && !isAuthEmailConfirmed(authUser)) {
      try { sessionStorage.setItem('studeco_pending_email', email); } catch (e) {}
      return {
        success: false,
        needsVerification: true,
        message: 'Please confirm your email using the link Supabase sent you.'
      };
    }
    await syncEmailVerifiedFromAuth(authUser);
    const profile = await fetchProfile(authUser.id);
    const user = mapProfile(profile, {
      id: authUser.id,
      email: authUser.email,
      fullName: authUser.user_metadata?.full_name

    });
    saveLocal(user);
    // touch last_seen
    // Write both column names so web + Android (last_seen_at) stay in sync
    var _now = new Date().toISOString();
    c.from('profiles').update({ last_seen: _now, last_seen_at: _now, is_online: true }).eq('id', user.id).then(function () {}).catch(function () {
      c.from('profiles').update({ last_seen: _now }).eq('id', user.id).then(function () {});
    });
    return { success: true, user, needsCompletion: needsProfileCompletion(user) };
  }

  function authRedirectBase() {
    // Prefer explicit SITE_URL from config when set; otherwise current origin.
    // Always append .html-friendly paths so static hosts (Netlify/Vercel/file servers) resolve correctly.
    const base = (cfg.SITE_URL && !String(cfg.SITE_URL).includes('YOUR_') ? String(cfg.SITE_URL).replace(/\/$/, '') : (typeof window !== 'undefined' ? window.location.origin : ''));
    return base;
  }

  async function signInWithGoogle() {
    const c = getClient();
    if (!c) return { success: false, message: 'Configure Supabase keys first' };
    const base = authRedirectBase();
    // Always return to the app shell (never verify-email). Google accounts are OAuth-verified.
    // Supabase Auth → URL Configuration must allow this exact redirectTo (and /dashboard without .html).
    const { error } = await c.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: base + '/dashboard.html?oauth=google',
        queryParams: { access_type: 'offline', prompt: 'select_account' }
      }
    });
    if (error) return { success: false, message: error.message };
    return { success: true };
  }

  async function resetPassword(email) {
    const c = getClient();
    if (!c) return { success: false, message: 'Configure Supabase keys first' };
    const base = authRedirectBase();
    // Must match a Redirect URL configured in Supabase Auth → URL Configuration
    // e.g. https://yourdomain.com/reset-password.html and https://yourdomain.com/reset-password
    const { error } = await c.auth.resetPasswordForEmail(email, {
      redirectTo: base + '/reset-password.html'
    });
    if (error) return { success: false, message: error.message };
    return { success: true, message: 'Password reset link sent. Check your email and open the link to set a new password.' };
  }

  async function updatePassword(newPassword) {
    const c = getClient();
    if (!c) return { success: false, message: 'Not configured' };
    const { error } = await c.auth.updateUser({ password: newPassword });
    if (error) return { success: false, message: error.message };
    return { success: true };
  }

  async function completeProfile(updates) {
    // Note: requires non-recursive profiles RLS (see schema-v9)

    const c = getClient();
    const current = getCurrentUser();
    if (!c || !current) return { success: false, message: 'Not authenticated' };
    if (current.is_suspended) return { success: false, message: 'Account suspended' };
    const payload = sanitizeProfileUpdates({
      fullName: updates.fullName || current.fullName,
      educationLevel: updates.educationLevel,
      country: updates.country || current.country,
      institution: updates.institution,
      programme: updates.programme || '',
      age: updates.age
    });
    const { error } = await updateProfileRow(c, current.id, payload);
    if (error) return { success: false, message: error.message };
    const refreshed = await fetchProfile(current.id);
    const user = mapProfile(refreshed || payload, { id: current.id, email: current.email });
    saveLocal(user);
    return { success: true, user };
  }

  async function updateProfile(updates) {
    const c = getClient();
    const current = getCurrentUser();
    if (!c || !current) return { success: false, message: 'Not authenticated' };
    if (current.is_suspended) return { success: false, message: 'Account suspended' };
    const payload = sanitizeProfileUpdates(updates);
    const { error } = await updateProfileRow(c, current.id, payload);
    if (error) return { success: false, message: error.message };
    const refreshed = await fetchProfile(current.id);
    const user = mapProfile(refreshed, current);
    saveLocal(user);
    return { success: true, user };
  }

  async function uploadAvatar(file, opts) {
    opts = opts || {};
    const c = getClient();
    const current = getCurrentUser();
    if (!c || !current) throw new Error('Not authenticated');
    if (!file) throw new Error('No image selected.');
    const inferredMime = (window.StudeCoDB && typeof window.StudeCoDB.inferMimeType === 'function')
      ? window.StudeCoDB.inferMimeType(file, '')
      : (String(file.type || '').split(';')[0].trim().toLowerCase() || '');
    const mime = inferredMime === 'image/jpg' ? 'image/jpeg' : inferredMime;
    if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(mime)) {
      throw new Error('Please choose a JPEG, PNG, WebP, GIF, or HEIC photo.');
    }
    if (file.size > 5 * 1024 * 1024) throw new Error('Profile photo must be under 5 MB.');
    // Prefer shared R2 uploader when available (Cloudflare); else Supabase Storage
    let avatar_url;
    if (window.StudeCoDB && typeof window.StudeCoDB.uploadFileToCloud === 'function') {
      avatar_url = await window.StudeCoDB.uploadFileToCloud(file, {
        folder: 'avatars',
        contentType: mime,
        onProgress: opts.onProgress
      });
    } else {
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
      const path = `${current.id}/avatar.${ext}`;
      const { error: upErr } = await c.storage.from('avatars').upload(path, file, { upsert: true, contentType: mime });
      if (upErr) throw upErr;
      const { data: urlData } = c.storage.from('avatars').getPublicUrl(path);
      avatar_url = urlData.publicUrl;
    }
    avatar_url = avatar_url + (avatar_url.includes('?') ? '&' : '?') + 't=' + Date.now();
    const { error: profErr } = await c.from('profiles')
      .update({ avatar_url, updated_at: new Date().toISOString() })
      .eq('id', current.id);
    if (profErr) throw new Error(profErr.message || 'Uploaded photo could not be saved to your profile.');
    const user = { ...current, avatar_url };
    saveLocal(user);
    return avatar_url;
  }

  async function signOut() {
    const c = getClient();
    if (c) await c.auth.signOut();
    clearLocal();
    window.location.href = 'login';
  }

  function requireAuth() {
    if (!isLoggedIn()) {
      window.location.href = 'login';
      return false;
    }
    const u = getCurrentUser();
    if (u && u.is_suspended) {
      clearLocal();
      window.location.href = 'login?suspended=1';
      return false;
    }
    // Local cache may lag; restoreSession is source of truth for email_verified
    if (needsEmailVerification(u) && !/verify-email(?:\.html)?\/?$/i.test(location.pathname)) {
      window.location.href = 'verify-email.html';
      return false;
    }
    return true;
  }

  /**
   * Always re-fetch profile from Supabase so admin changes (verify, institution,
   * plan, suspend, feature-driven gates) apply immediately and are not blocked by
   * a stale localStorage cache.
   */
  async function restoreSession() {
    const c = getClient();
    if (!c) return null;
    // Exchange recovery / invite tokens from URL hash if present (password reset, magic link)
    try {
      const hash = typeof window !== 'undefined' ? (window.location.hash || '') : '';
      if (hash.includes('access_token') || hash.includes('type=recovery') || hash.includes('type=signup') || hash.includes('type=magiclink')) {
        await c.auth.getSession(); // supabase-js parses hash on first getSession
      }
    } catch (e) {}
    const { data: { session } } = await c.auth.getSession();
    if (!session?.user) {
      clearLocal();
      return null;
    }
    const authUser = session.user;
    if (emailVerificationRequired() && !isAuthEmailConfirmed(authUser)) {
      const profile = await fetchProfile(authUser.id);
      const user = mapProfile(profile, {
        id: authUser.id,
        email: authUser.email,
        fullName: authUser.user_metadata?.full_name || authUser.email?.split('@')[0]
      });
      user.email_verified = false;
      user._emailConfirmedByAuth = false;
      saveLocal(user);
      return user;
    }
    await syncEmailVerifiedFromAuth(authUser);
    const profile = await fetchProfile(authUser.id);
    if (profile && profile.is_suspended) {
      await c.auth.signOut();
      clearLocal();
      return null;
    }
    const user = mapProfile(profile, {
      id: authUser.id,
      email: authUser.email,
      fullName: authUser.user_metadata?.full_name || authUser.email?.split('@')[0]
    });
    user.email_verified = isAuthEmailConfirmed(authUser);
    user._emailConfirmedByAuth = isAuthEmailConfirmed(authUser);
    // Server is source of truth for privileged fields — never trust older local cache
    saveLocal(user);
    // Write both column names so web + Android (last_seen_at) stay in sync
    var _now = new Date().toISOString();
    c.from('profiles').update({ last_seen: _now, last_seen_at: _now, is_online: true }).eq('id', user.id).then(function () {}).catch(function () {
      c.from('profiles').update({ last_seen: _now }).eq('id', user.id).then(function () {});
    });
    // Live updates when admin changes this user's row
    try { subscribeOwnProfile(user.id); } catch (e) {}
    return user;
  }

  let _profileChannel = null;
  function subscribeOwnProfile(userId) {
    const c = getClient();
    if (!c || !userId) return;
    if (_profileChannel) {
      try { c.removeChannel(_profileChannel); } catch (e) {}
      _profileChannel = null;
    }
    _profileChannel = c.channel('own-profile-' + userId)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'profiles',
        filter: 'id=eq.' + userId
      }, function (payload) {
        try {
          const row = payload.new;
          if (!row) return;
          const current = getCurrentUser() || {};
          const merged = mapProfile(row, current);
          merged.email_verified = current.email_verified;
          merged._emailConfirmedByAuth = current._emailConfirmedByAuth;
          saveLocal(merged);
          // Notify app shell so UI can refresh (plan badge, institution, suspend gate, etc.)
          try {
            window.dispatchEvent(new CustomEvent('studeco:profile-updated', { detail: merged }));
          } catch (e) {}
          if (row.is_suspended) {
            try { window.__STUDECO_FORCE_LOCKED = true; } catch (e0) {}
            try {
              getClient().auth.signOut().catch(function () {});
            } catch (e1) {}
            clearLocal();
            try {
              window.dispatchEvent(new CustomEvent('studeco:account-locked', {
                detail: { reason: row.suspended_reason || 'Account suspended by admin' }
              }));
            } catch (e2) {}
            window.location.href = 'login.html?suspended=1';
          }
        } catch (e) {}
      })
      .subscribe();
  }

  /** Force a fresh profile pull (call after admin-sensitive actions or on focus). */
  function enforceNotSuspended(profile) {
    if (profile && profile.is_suspended) {
      try { window.__STUDECO_FORCE_LOCKED = true; } catch (e) {}
      clearLocal();
      try { getClient().auth.signOut().catch(function () {}); } catch (e2) {}
      if (typeof location !== 'undefined') location.href = 'login.html?suspended=1';
      return false;
    }
    return true;
  }

  async function refreshProfileFromServer() {
    const c = getClient();
    const current = getCurrentUser();
    if (!c || !current?.id) return null;
    const profile = await fetchProfile(current.id);
    if (!profile) return current;
    if (profile.is_suspended) {
      await c.auth.signOut();
      clearLocal();
      window.location.href = 'login.html?suspended=1';
      return null;
    }
    const user = mapProfile(profile, current);
    user.email_verified = current.email_verified;
    user._emailConfirmedByAuth = current._emailConfirmedByAuth;
    saveLocal(user);
    try { window.dispatchEvent(new CustomEvent('studeco:profile-updated', { detail: user })); } catch (e) {}
    return user;
  }


  function validateUniversityEmail(email, institutionId) {
    const tokens = (cfg.INSTITUTION_EMAIL_TOKENS || {})[institutionId];
    if (!tokens || !tokens.length) return { ok: true }; // other / secondary
    const lower = (email || '').toLowerCase();
    const match = tokens.some(t => lower.includes(String(t).toLowerCase()));
    if (!match) {
      return {
        ok: false,
        message: 'Use your official school email for ' + (cfg.INSTITUTIONS?.[institutionId] || institutionId) +
          ' (must contain: ' + tokens.join(', ') + '). Choose "Other institution" if your school is not listed.'
      };
    }
    return { ok: true };
  }


  /** Heartbeat presence so web + Android share online / last active. */
  async function touchPresence() {
    const c = getClient();
    const current = getCurrentUser();
    if (!c || !current || !current.id) return;
    const now = new Date().toISOString();
    try {
      const { error } = await c.from('profiles').update({ last_seen: now, last_seen_at: now, is_online: true }).eq('id', current.id);
      if (error) {
        await c.from('profiles').update({ last_seen: now }).eq('id', current.id);
      }
    } catch (e) {
      try { await c.from('profiles').update({ last_seen: now }).eq('id', current.id); } catch (e2) {}
    }
  }

  function isAdmin(u) {
    const target = u || getCurrentUser();
    const role = String((target && target.role) || '').toLowerCase();
    return role === 'admin' || role === 'superadmin' || role === 'platform_admin';
  }

  return {
    getClient, hasRealKeys, signUp, signIn, signInWithGoogle, resetPassword, updatePassword, validateUniversityEmail,
    completeProfile, updateProfile, uploadAvatar, signOut, getCurrentUser, isLoggedIn, hasValidSession, isAdmin,
    requireAuth, restoreSession, needsProfileCompletion, fetchProfile, mapProfile, sanitizeProfileUpdates,
    needsEmailVerification, requestEmailVerification, verifyEmailCode, checkEmailConfirmationStatus, emailVerificationRequired, isAuthEmailConfirmed, syncEmailVerifiedFromAuth, ensureEmailConfirmedOrRedirect, touchPresence,
    refreshProfileFromServer, subscribeOwnProfile, enforceNotSuspended, authRedirectBase
  };
})();
window.StudeCoAuth = StudeCoAuth;

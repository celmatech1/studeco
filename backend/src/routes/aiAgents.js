/**
 * Admin-controlled AI campus agents – post & comment via service role + Gemini.
 * Phase 1: manual run from admin. Phase 2: scheduled cron with CRON_SECRET.
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { getAdminClient } = require('../services/supabase');

async function requirePlatformAdmin(req, res, next) {
  try {
    const svc = getAdminClient();
    if (!svc) return res.status(503).json({ error: 'Service unavailable' });
    const { data: profile } = await svc
      .from('profiles')
      .select('role, is_suspended')
      .eq('id', req.user.id)
      .single();
    if (!profile || profile.role !== 'platform_admin' || profile.is_suspended) {
      return res.status(403).json({ error: 'Platform admin only' });
    }
    req.adminProfile = profile;
    next();
  } catch (e) {
    res.status(403).json({ error: 'Admin check failed' });
  }
}

function geminiEnabled() {
  return !!(process.env.AI_ENABLED === 'true' && process.env.GEMINI_API_KEY);
}

async function callGemini(prompt, system) {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || process.env.AI_MODEL || 'gemini-2.0-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.85, maxOutputTokens: 400 }
  };
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error((data.error && data.error.message) || 'Stude-Co AI error');
  }
  const text =
    data.candidates &&
    data.candidates[0] &&
    data.candidates[0].content &&
    data.candidates[0].content.parts
      ? data.candidates[0].content.parts.map((p) => p.text).join('')
      : '';
  return String(text || '').trim();
}

function baseSystem(settings, levelHint) {
  const levelLine = levelHint === 'secondary'
    ? 'Audience: secondary school students. Use simple clear English and practical school examples.'
    : levelHint === 'university'
    ? 'Audience: university students. Be clear and a bit more academic when helpful.'
    : 'Audience: mixed secondary and university students on Stude-Co.';
  return [
    'You are an official Stude-Co campus guide persona.',
    'Never mention Google, Gemini, OpenAI, ChatGPT, or any AI vendor.',
    'Write short, natural, encouraging text. No hashtag spam.',
    'Never encourage cheating, exam leaks, hate, or illegal activity.',
    'Do not impersonate a real private student; you are a platform guide.',
    'Keep comments under 280 characters and posts under 500 characters.',
    levelLine,
    settings && settings.extra_system_prompt ? settings.extra_system_prompt : ''
  ].filter(Boolean).join(' ');
}

function resetQuotasIfNeeded(persona) {
  const today = new Date().toISOString().slice(0, 10);
  if (String(persona.quota_day) !== today) {
    return { posts_today: 0, comments_today: 0, quota_day: today };
  }
  return {};
}

async function ensurePersonaProfile(svc, persona) {
  if (persona.profile_id) {
    const { data } = await svc.from('profiles').select('id').eq('id', persona.profile_id).maybeSingle();
    if (data) return persona.profile_id;
  }
  const slug = String(persona.handle_slug || persona.id).toLowerCase().replace(/[^a-z0-9]/g, '');
  const email = `ai.${slug}@stude-co.agents`;

  // Prefer existing profile by email
  const { data: existing } = await svc.from('profiles').select('id').eq('email', email).maybeSingle();
  if (existing) {
    await svc.from('profiles').update({
      full_name: persona.display_name,
      is_ai_persona: true,
      bio: persona.bio || 'Official Stude-Co campus guide'
    }).eq('id', existing.id);
    await svc.from('ai_personas').update({ profile_id: existing.id }).eq('id', persona.id);
    return existing.id;
  }

  // Create Auth user so profiles.id FK to auth.users is satisfied
  let userId = null;
  try {
    const { data: authData, error: authErr } = await svc.auth.admin.createUser({
      email,
      email_confirm: true,
      password: require('crypto').randomBytes(24).toString('hex'),
      user_metadata: { full_name: persona.display_name, is_ai_persona: true }
    });
    if (authErr) throw authErr;
    userId = authData.user && authData.user.id;
  } catch (e) {
    // If user already exists in auth, look up profile again
    const { data: again } = await svc.from('profiles').select('id').eq('email', email).maybeSingle();
    if (again) {
      await svc.from('ai_personas').update({ profile_id: again.id }).eq('id', persona.id);
      return again.id;
    }
    throw new Error('Auth user create failed: ' + (e.message || e));
  }
  if (!userId) throw new Error('No user id for persona');

  // Upsert profile (trigger may have created a row)
  await svc.from('profiles').upsert({
    id: userId,
    full_name: persona.display_name,
    email,
    education_level: persona.education_level === 'both' ? 'university' : (persona.education_level || 'university'),
    institution: persona.institution || 'campus',
    bio: persona.bio || 'Official Stude-Co campus guide',
    avatar_url: persona.avatar_url || null,
    is_ai_persona: true,
    is_public: true,
    role: 'student',
    email_verified: true
  });
  await svc.from('ai_personas').update({ profile_id: userId }).eq('id', persona.id);
  return userId;
}

async function logAction(svc, row) {
  try {
    await svc.from('ai_agent_log').insert(row);
  } catch (e) {}
}

async function runAgents(opts = {}) {
  const svc = getAdminClient();
  if (!svc) throw new Error('Service client unavailable');
  if (!geminiEnabled()) throw new Error('AI_ENABLED and GEMINI_API_KEY required');

  const { data: settings } = await svc.from('ai_agent_settings').select('*').eq('id', 1).single();
  if (!settings || !settings.master_enabled) {
    return { ok: false, reason: 'master_disabled', comments: 0, posts: 0 };
  }

  const { data: personas } = await svc
    .from('ai_personas')
    .select('*')
    .eq('enabled', true);
  if (!personas || !personas.length) {
    return { ok: false, reason: 'no_personas', comments: 0, posts: 0 };
  }

  let commentsMade = 0;
  let postsMade = 0;
  const maxComments = opts.maxComments ?? settings.max_comments_per_run ?? 8;
  const maxPosts = opts.maxPosts ?? settings.max_posts_per_run ?? 2;

  // ---- Comments ----
  if (settings.auto_comment_enabled !== false) {
    let postQuery = svc
      .from('posts')
      .select('id, content, education_level, visibility, author_id, created_at')
      .order('created_at', { ascending: false })
      .limit(40);

    if (settings.comment_on_public_only !== false) {
      postQuery = postQuery.eq('visibility', 'public');
    }

    const { data: posts } = await postQuery;
    const candidates = (posts || []).filter((p) => {
      if (!p.content || p.content.length < (settings.min_post_length || 40)) return false;
      const level = p.education_level || 'university';
      if (level === 'university' && settings.target_university === false) return false;
      if (level === 'secondary' && settings.target_secondary === false) return false;
      const avoid = settings.avoid_keywords || [];
      const lower = p.content.toLowerCase();
      if (avoid.some((k) => k && lower.includes(String(k).toLowerCase()))) return false;
      return true;
    });

    for (const post of candidates) {
      if (commentsMade >= maxComments) break;
      const persona =
        personas.find((p) => {
          if (!p.can_comment) return false;
          if (p.education_level && p.education_level !== 'both' && post.education_level && p.education_level !== post.education_level) {
            return false;
          }
          return true;
        }) || personas.find((p) => p.can_comment);
      if (!persona) break;

      const reset = resetQuotasIfNeeded(persona);
      if (Object.keys(reset).length) {
        Object.assign(persona, reset);
        await svc.from('ai_personas').update(reset).eq('id', persona.id);
      }
      if ((persona.comments_today || 0) >= (persona.daily_comment_limit || 15)) continue;

      let profileId;
      try {
        profileId = await ensurePersonaProfile(svc, persona);
      } catch (e) {
        await logAction(svc, {
          persona_id: persona.id,
          action: 'comment',
          success: false,
          error: 'profile: ' + e.message
        });
        continue;
      }

      // Skip if this persona already commented
      const { data: existing } = await svc
        .from('post_comments')
        .select('id')
        .eq('post_id', post.id)
        .eq('user_id', profileId)
        .limit(1);
      if (existing && existing.length) continue;

      try {
        const text = await callGemini(
          `Write one short supportive comment on this student post:\n"""${post.content.slice(0, 600)}"""\nPersona name: ${persona.display_name}. Tone: ${persona.tone}. Topics of interest: ${(persona.topics || []).join(', ')}.`,
          baseSystem(settings, post.education_level)
        );
        if (!text || text.length < 8) continue;
        const clean = text.replace(/^["']|["']$/g, '').slice(0, 400);
        const { data: inserted, error } = await svc
          .from('post_comments')
          .insert({ post_id: post.id, user_id: profileId, content: clean })
          .select('id')
          .single();
        if (error) throw error;
        await svc
          .from('ai_personas')
          .update({ comments_today: (persona.comments_today || 0) + 1, quota_day: new Date().toISOString().slice(0, 10) })
          .eq('id', persona.id);
        persona.comments_today = (persona.comments_today || 0) + 1;
        commentsMade += 1;
        await logAction(svc, {
          persona_id: persona.id,
          action: 'comment',
          target_type: 'post',
          target_id: post.id,
          content_preview: clean.slice(0, 120),
          success: true
        });
      } catch (e) {
        await logAction(svc, {
          persona_id: persona.id,
          action: 'comment',
          target_type: 'post',
          target_id: post.id,
          success: false,
          error: e.message
        });
      }
    }
  }

    // ---- Posts ----
  if (settings.auto_post_enabled) {
    const posters = (personas || []).filter((p) => p.can_post);
    let attempts = 0;
    const maxAttempts = Math.max(maxPosts * 3, posters.length * 2, 3);
    while (postsMade < maxPosts && posters.length && attempts < maxAttempts) {
      attempts += 1;
      const persona = posters[(postsMade + attempts) % posters.length];
      const reset = resetQuotasIfNeeded(persona);
      if (Object.keys(reset).length) {
        Object.assign(persona, reset);
        await svc.from('ai_personas').update(reset).eq('id', persona.id);
      }
      if ((persona.posts_today || 0) >= (persona.daily_post_limit || 3)) continue;

      let profileId;
      try {
        profileId = await ensurePersonaProfile(svc, persona);
      } catch (e) {
        await logAction(svc, { persona_id: persona.id, action: 'post', success: false, error: 'profile: ' + e.message });
        continue;
      }

      const level =
        persona.education_level === 'both'
          ? (postsMade % 2 === 0 ? 'university' : 'secondary')
          : persona.education_level || 'university';
      if (level === 'university' && settings.target_university === false) continue;
      if (level === 'secondary' && settings.target_secondary === false) continue;

      try {
        const text = await callGemini(
          `Write one original public campus feed post for ${level} students in Malawi. Persona: ${persona.display_name}. Tone: ${persona.tone}. Topics: ${(persona.topics || []).join(', ')}. ${persona.system_notes || ''}. Make it distinct from generic motivational spam.`,
          baseSystem(settings, level)
        );
        if (!text || text.length < 20) continue;
        const clean = text.replace(/^["']|["']$/g, '').slice(0, 800);
        const { data: post, error } = await svc
          .from('posts')
          .insert({
            author_id: profileId,
            content: clean,
            visibility: 'public',
            education_level: level,
            institution: persona.institution || null
          })
          .select('id')
          .single();
        if (error) throw error;
        persona.posts_today = (persona.posts_today || 0) + 1;
        await svc
          .from('ai_personas')
          .update({ posts_today: persona.posts_today, quota_day: new Date().toISOString().slice(0, 10) })
          .eq('id', persona.id);
        postsMade += 1;
        await logAction(svc, {
          persona_id: persona.id,
          action: 'post',
          target_type: 'post',
          target_id: post.id,
          content_preview: clean.slice(0, 120),
          success: true
        });
      } catch (e) {
        await logAction(svc, {
          persona_id: persona.id,
          action: 'post',
          success: false,
          error: e.message
        });
      }
    }
  }


  return { ok: true, comments: commentsMade, posts: postsMade };
}

/** Phase 1 – admin triggers a run */
router.post('/run', requireAuth, requirePlatformAdmin, async (req, res) => {
  try {
    const result = await runAgents({
      maxComments: req.body && req.body.maxComments,
      maxPosts: req.body && req.body.maxPosts
    });
    res.json(result);
  } catch (e) {
    console.error('[ai-agents/run]', e.message);
    res.status(500).json({ error: e.message || 'Run failed' });
  }
});

/** Phase 2 – scheduled runner (cron / external scheduler) */
router.post('/cron', async (req, res) => {
  try {
    const secret = process.env.AI_AGENTS_CRON_SECRET || process.env.CRON_SECRET;
    if (!secret || req.get('x-cron-secret') !== secret) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const result = await runAgents();
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || 'Cron failed' });
  }
});

router.get('/status', requireAuth, requirePlatformAdmin, async (req, res) => {
  try {
    const svc = getAdminClient();
    const { data: settings } = await svc.from('ai_agent_settings').select('*').eq('id', 1).single();
    const { data: personas } = await svc.from('ai_personas').select('id, display_name, enabled, posts_today, comments_today');
    const { data: logs } = await svc.from('ai_agent_log').select('*').order('created_at', { ascending: false }).limit(20);
    res.json({ settings, personas, logs, aiReady: geminiEnabled() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;

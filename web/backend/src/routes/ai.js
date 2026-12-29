/**
 * Stude-Co AI Tutor – Gemini backend only. Never expose provider names to clients.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const { requireFields, clampString } = require('../middleware/validate');
const { getAdminClient } = require('../services/supabase');

const router = express.Router();

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment.', code: 'RATE_LIMIT' }
});

const DAILY_LIMIT = Math.max(1, parseInt(process.env.AI_DAILY_LIMIT || '50', 10));

async function checkAndIncrementUsage(userId) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { allowed: true, remaining: DAILY_LIMIT, count: 0 };
  }
  try {
    const admin = getAdminClient();
    const day = new Date().toISOString().slice(0, 10);
    const { data: row, error: selErr } = await admin
      .from('ai_usage')
      .select('id, count')
      .eq('user_id', userId)
      .eq('day', day)
      .maybeSingle();
    if (selErr) console.warn('ai_usage select', selErr.message);

    const count = Number(row && row.count) || 0;
    if (count >= DAILY_LIMIT) {
      return { allowed: false, remaining: 0, count };
    }

    let newCount = count + 1;
    if (row && row.id) {
      const { error: upErr } = await admin
        .from('ai_usage')
        .update({ count: newCount })
        .eq('id', row.id);
      if (upErr) console.warn('ai_usage update', upErr.message);
    } else {
      const { error: insErr } = await admin.from('ai_usage').insert({
        user_id: userId,
        day,
        count: 1
      });
      if (insErr) {
        // race: try update
        console.warn('ai_usage insert', insErr.message);
        const { data: again } = await admin
          .from('ai_usage')
          .select('id, count')
          .eq('user_id', userId)
          .eq('day', day)
          .maybeSingle();
        if (again) {
          newCount = (Number(again.count) || 0) + 1;
          if (newCount > DAILY_LIMIT) return { allowed: false, remaining: 0, count: again.count };
          await admin.from('ai_usage').update({ count: newCount }).eq('id', again.id);
        }
      }
    }
    return {
      allowed: true,
      remaining: Math.max(0, DAILY_LIMIT - newCount),
      count: newCount
    };
  } catch (e) {
    console.warn('ai_usage', e.message);
    return { allowed: true, remaining: DAILY_LIMIT, count: 0 };
  }
}

async function getUserEducationLevel(userId) {
  try {
    const admin = getAdminClient();
    const { data } = await admin
      .from('profiles')
      .select('education_level, programme, institution')
      .eq('id', userId)
      .maybeSingle();
    return data || {};
  } catch (e) {
    return {};
  }
}

async function callModel(message, context, system) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('AI key missing');

  const models = [
    process.env.GEMINI_MODEL,
    process.env.AI_MODEL,
    'gemini-2.0-flash',
    'gemini-1.5-flash',
    'gemini-1.5-flash-latest'
  ].filter(Boolean);
  const unique = [...new Set(models)];

  let lastErr = null;
  for (const model of unique) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{
        role: 'user',
        parts: [{
          text: context
            ? `Recent conversation context:\n${context}\n\nStudent question:\n${message}`
            : message
        }]
      }],
      generationConfig: { temperature: 0.65, maxOutputTokens: 2048 }
    };
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        lastErr = (data.error && data.error.message) || String(resp.status);
        console.error('AI model error', model, lastErr);
        continue;
      }
      const parts = data.candidates?.[0]?.content?.parts;
      const reply = parts ? parts.map((p) => p.text || '').join('') : '';
      if (!reply.trim()) {
        lastErr = 'empty';
        continue;
      }
      return { reply: reply.trim(), model };
    } catch (e) {
      lastErr = e.message;
      console.error('AI fetch', model, e.message);
    }
  }
  throw new Error(lastErr || 'unavailable');
}

router.post('/ai/chat', aiLimiter, requireAuth, requireFields(['message']), async (req, res) => {
  const enabled = String(process.env.AI_ENABLED || '').toLowerCase() === 'true';
  const hasKey = !!(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim());

  if (!enabled || !hasKey) {
    return res.status(503).json({
      error: 'Stude-Co AI is not available right now. Please try again later.',
      code: 'AI_DISABLED'
    });
  }

  const message = clampString(req.body.message, 4000);
  const context = clampString(req.body.context || '', 2000);
  if (!message) return res.status(400).json({ error: 'Empty message' });

  // Client may pass level; server also loads profile (source of truth)
  const profile = await getUserEducationLevel(req.user.id);
  const level = (req.body.educationLevel || profile.education_level || '').toLowerCase();
  const isSecondary = level === 'secondary';
  const isUniversity = level === 'university';

  const usage = await checkAndIncrementUsage(req.user.id);
  if (!usage.allowed) {
    return res.status(429).json({
      error: 'You have used all of your Stude-Co AI questions for today. Your limit resets tomorrow.',
      code: 'AI_QUOTA',
      remaining: 0
    });
  }

  const levelBlock = isSecondary
    ? [
        'The student is in SECONDARY SCHOOL (high school level in Malawi).',
        'Use simple, clear language. Avoid heavy university jargon.',
        'Explain step by step. Use everyday examples.',
        'Encourage good study habits without talking down to them.'
      ].join(' ')
    : isUniversity
    ? [
        'The student is at UNIVERSITY level.',
        'You may use more advanced academic language when helpful.',
        'Be precise. Include structure (definitions, steps, examples) when solving problems.',
        'Relate answers to typical university coursework when relevant.'
      ].join(' ')
    : 'Adapt explanations to a general student audience; if unclear, keep language accessible.';

  const system = [
    'You are Stude-Co AI, the official academic assistant inside the Stude-Co student platform.',
    'Never mention Google, Gemini, OpenAI, ChatGPT, or any underlying model or vendor.',
    'If asked what model you are, say you are Stude-Co AI.',
    'Be professional, warm, and clear.',
    'Use structured formatting: short paragraphs, numbered steps, and bullet points when useful.',
    'Do not overuse markdown bold markers; prefer plain readable structure.',
    'If unsure, say so. Do not invent facts or citations.',
    'Refuse academic dishonesty (e.g. full graded essays to submit as the student\'s own work).',
    levelBlock,
    profile.programme ? `Student programme/class context: ${profile.programme}.` : '',
    profile.institution ? `Institution code: ${profile.institution}.` : ''
  ].filter(Boolean).join(' ');

  try {
    const result = await callModel(message, context, system);
    res.json({
      reply: result.reply,
      remaining: usage.remaining,
      used: usage.count,
      dailyLimit: DAILY_LIMIT
    });
  } catch (err) {
    console.error('Stude-Co AI route', err.message);
    res.status(502).json({
      error: 'Stude-Co AI could not complete that request right now. Please try again in a moment.',
      code: 'AI_PROVIDER',
      remaining: usage.remaining
    });
  }
});

module.exports = router;

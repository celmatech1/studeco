const express = require('express');
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const { getAdminClient } = require('../services/supabase');

const router = express.Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false });

function makeCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * POST /api/verify/send
 * Creates a verification code (service role) and optionally emails it when SMTP is configured.
 * Body: none (uses JWT user)
 */
router.post('/verify/send', limiter, requireAuth, async (req, res) => {
  try {
    const admin = getAdminClient();
    const userId = req.user.id;
    const email = req.user.email;
    if (!email) return res.status(400).json({ error: 'No email on account' });

    // Respect feature flag
    const { data: flag } = await admin.from('feature_flags').select('enabled').eq('key', 'email_verification').maybeSingle();
    if (flag && flag.enabled === false) {
      return res.json({ ok: true, skipped: true, message: 'Email verification is disabled' });
    }

    const code = makeCode();
    const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const { error } = await admin.from('email_verification_codes').insert({
      user_id: userId,
      email,
      code,
      expires_at: expires
    });
    if (error) return res.status(400).json({ error: error.message });

    // Optional SMTP via env (no extra deps: use fetch to a webhook or log)
    const webhook = process.env.EMAIL_WEBHOOK_URL;
    if (webhook) {
      try {
        await fetch(webhook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: process.env.EMAIL_WEBHOOK_TOKEN || '' },
          body: JSON.stringify({
            to: email,
            subject: 'Your Stude-Co verification code',
            text: `Your Stude-Co verification code is ${code}. It expires in 30 minutes.`
          })
        });
      } catch (e) {
        console.warn('email webhook failed', e.message);
      }
    } else {
      console.log(`[verify] code for ${email}: ${code}`);
    }

    res.json({
      ok: true,
      message: webhook
        ? 'Verification code sent to your email'
        : 'Verification code created. Configure EMAIL_WEBHOOK_URL for delivery.'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not send verification code' });
  }
});

/**
 * POST /api/verify/confirm  { code }
 */
router.post('/verify/confirm', limiter, requireAuth, async (req, res) => {
  try {
    const admin = getAdminClient();
    const code = String(req.body.code || '').trim();
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Invalid code format' });

    const { data: rows, error } = await admin
      .from('email_verification_codes')
      .select('*')
      .eq('user_id', req.user.id)
      .is('used_at', null)
      .order('created_at', { ascending: false })
      .limit(5);
    if (error) return res.status(400).json({ error: error.message });
    const match = (rows || []).find((r) => r.code === code && new Date(r.expires_at) > new Date());
    if (!match) return res.status(400).json({ error: 'Invalid or expired code' });

    await admin.from('email_verification_codes').update({ used_at: new Date().toISOString() }).eq('id', match.id);
    await admin.from('profiles').update({ email_verified: true, updated_at: new Date().toISOString() }).eq('id', req.user.id);

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Verification failed' });
  }
});

module.exports = router;

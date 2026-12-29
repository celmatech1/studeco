/**
 * Web Push – VAPID subscribe + notify
 * Requires: npm i web-push
 * Env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...)
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { getAdminClient } = require('../services/supabase');

let webpush = null;
try {
  webpush = require('web-push');
} catch (e) {
  console.warn('[push] web-push package not installed – run: npm i web-push');
}

function vapidConfigured() {
  return !!(
    process.env.VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY &&
    webpush
  );
}

function ensureVapid() {
  if (!vapidConfigured()) return false;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:support.studeco@gmail.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
  return true;
}

/** Public key for the browser PushManager.subscribe */
router.get('/vapid-public-key', (req, res) => {
  if (!process.env.VAPID_PUBLIC_KEY) {
    return res.status(503).json({ error: 'Web Push not configured', code: 'PUSH_DISABLED' });
  }
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

/** Save / refresh subscription for the authenticated user */
router.post('/subscribe', requireAuth, async (req, res) => {
  try {
    const sub = req.body && req.body.subscription;
    if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
      return res.status(400).json({ error: 'Invalid subscription' });
    }
    const svc = getAdminClient();
    if (!svc) return res.status(503).json({ error: 'Service unavailable' });

    const row = {
      user_id: req.user.id,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      user_agent: (req.get('user-agent') || '').slice(0, 300),
      updated_at: new Date().toISOString()
    };

    const { error } = await svc.from('push_subscriptions').upsert(row, {
      onConflict: 'endpoint'
    });
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) {
    console.error('[push/subscribe]', e.message);
    res.status(500).json({ error: e.message || 'Subscribe failed' });
  }
});

/** Remove subscription */
router.post('/unsubscribe', requireAuth, async (req, res) => {
  try {
    const endpoint = req.body && req.body.endpoint;
    if (!endpoint) return res.status(400).json({ error: 'endpoint required' });
    const svc = getAdminClient();
    if (!svc) return res.status(503).json({ error: 'Service unavailable' });
    await svc.from('push_subscriptions').delete().eq('user_id', req.user.id).eq('endpoint', endpoint);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Unsubscribe failed' });
  }
});

/**
 * Send push to a user. Authenticated actor only (rate-limited globally).
 * Used after creating in-app notifications so closed tabs still get a system notification.
 */
router.post('/notify', requireAuth, async (req, res) => {
  try {
    if (!ensureVapid()) {
      return res.status(503).json({ error: 'Web Push not configured', code: 'PUSH_DISABLED' });
    }
    const { userId, title, body, url, tag } = req.body || {};
    if (!userId || !title) {
      return res.status(400).json({ error: 'userId and title required' });
    }
    // Do not allow notifying yourself via this abuse vector at high volume — still allow for testing
    const svc = getAdminClient();
    if (!svc) return res.status(503).json({ error: 'Service unavailable' });

    const { data: subs, error } = await svc
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .eq('user_id', userId);
    if (error) throw error;
    if (!subs || !subs.length) {
      return res.json({ ok: true, sent: 0, reason: 'no_subscriptions' });
    }

    const payload = JSON.stringify({
      title: String(title).slice(0, 120),
      body: String(body || '').slice(0, 230),
      url: String(url || '/dashboard.html').slice(0, 300),
      tag: String(tag || 'studeco').slice(0, 80)
    });

    let sent = 0;
    const stale = [];
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: s.endpoint,
              keys: { p256dh: s.p256dh, auth: s.auth }
            },
            payload,
            { TTL: 60 * 60 * 12, urgency: 'normal' }
          );
          sent += 1;
        } catch (err) {
          const code = err.statusCode || err.status;
          if (code === 404 || code === 410) stale.push(s.id);
          console.warn('[push] send fail', code || err.message);
        }
      })
    );

    if (stale.length) {
      await svc.from('push_subscriptions').delete().in('id', stale);
    }

    res.json({ ok: true, sent, pruned: stale.length });
  } catch (e) {
    console.error('[push/notify]', e.message);
    res.status(500).json({ error: e.message || 'Notify failed' });
  }
});

module.exports = router;

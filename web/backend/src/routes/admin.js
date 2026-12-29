/**
 * Trusted admin operations that should not rely on client-side role flags alone.
 */
const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { getAdminClient } = require('../services/supabase');
const { requireFields, clampString } = require('../middleware/validate');

const router = express.Router();

router.post('/admin/suspend', requireAuth, requireAdmin, requireFields(['userId']), async (req, res) => {
  try {
    const admin = getAdminClient();
    const userId = clampString(req.body.userId, 64);
    const reason = clampString(req.body.reason || '', 500);
    const suspend = req.body.suspend !== false;

    const { error } = await admin
      .from('profiles')
      .update({
        is_suspended: suspend,
        suspended_reason: suspend ? reason || 'Suspended by admin' : null,
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);

    if (error) return res.status(400).json({ error: error.message });

    await admin.from('admin_audit').insert({
      actor_id: req.user.id,
      action: suspend ? 'suspend_user' : 'unsuspend_user',
      target_type: 'user',
      target_id: userId,
      meta: { reason }
    });

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Suspend failed' });
  }
});

module.exports = router;

const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { getAdminClient } = require('../services/supabase');

const router = express.Router();

router.get('/admin/reports', requireAuth, requireAdmin, async (req, res) => {
  try {
    const admin = getAdminClient();
    const { data, error } = await admin
      .from('reports')
      .select('*, reporter:profiles!reporter_id (full_name, email)')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) return res.status(400).json({ error: error.message });
    res.json({ reports: data || [] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load reports' });
  }
});

module.exports = router;

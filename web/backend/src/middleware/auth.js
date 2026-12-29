/**
 * Verify Supabase JWT from Authorization: Bearer <access_token>
 * Attaches req.user = { id, email, role? }
 */
const { getAnonClient, getAdminClient } = require('../services/supabase');

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ error: 'Missing Authorization bearer token' });
    }

    const client = getAnonClient();
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    // Load profile role/suspension with service role when available, else anon
    let profile = null;
    try {
      const admin = getAdminClient();
      const { data: p } = await admin
        .from('profiles')
        .select('id, full_name, email, role, is_suspended, plan, institution, education_level')
        .eq('id', data.user.id)
        .single();
      profile = p;
    } catch {
      const { data: p } = await client
        .from('profiles')
        .select('id, full_name, email, role, is_suspended, plan, institution, education_level')
        .eq('id', data.user.id)
        .single();
      profile = p;
    }

    if (profile?.is_suspended) {
      return res.status(403).json({ error: 'Account suspended' });
    }

    req.user = {
      id: data.user.id,
      email: data.user.email,
      role: profile?.role || 'student',
      plan: profile?.plan || 'free',
      institution: profile?.institution || null,
      educationLevel: profile?.education_level || null,
      fullName: profile?.full_name || null
    };
    req.accessToken = token;
    next();
  } catch (err) {
    console.error('auth middleware', err.message);
    return res.status(500).json({ error: 'Authentication failed' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'platform_admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

module.exports = { requireAuth, requireAdmin };

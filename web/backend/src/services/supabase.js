/**
 * Supabase clients – anon for user-scoped work, service role for trusted ops only.
 */
const { createClient } = require('@supabase/supabase-js');

function requireEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env: ${name}`);
  return v;
}

let anonClient = null;
let adminClient = null;

function getAnonClient() {
  if (anonClient) return anonClient;
  anonClient = createClient(
    requireEnv('SUPABASE_URL'),
    requireEnv('SUPABASE_ANON_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  return anonClient;
}

function getAdminClient() {
  if (adminClient) return adminClient;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY not configured');
  adminClient = createClient(requireEnv('SUPABASE_URL'), key, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  return adminClient;
}

const getServiceClient = getAdminClient;
module.exports = { getAnonClient, getAdminClient, getServiceClient };

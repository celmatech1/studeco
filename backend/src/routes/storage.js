/**
 * POST /api/storage/presign
 * Body: { key?, folder?, filename?, contentType, upsert? }
 * Returns: { uploadUrl, publicUrl, key, expiresIn, provider: 'r2' }
 *
 * GET /api/storage/status — whether R2 is configured (no secrets)
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const r2 = require('../services/r2');

// Canonical folders match Android StorageUploadHelper + admin-dashboard/lib/storage.js
// Legacy short names kept as aliases so older web clients still work.
const ALLOWED_FOLDERS = new Set([
  'post-images',
  'post-videos',
  'study-resources',
  'chat-attachments',
  'marketplace-images',
  'avatars',
  'avatar',
  'groups',
  'group-icons',
  'ai-attachments',
  'uploads',
  // legacy aliases
  'posts',
  'chat',
  'resources'
]);

const FOLDER_ALIASES = {
  posts: 'post-images',
  chat: 'chat-attachments',
  resources: 'study-resources',
  avatar: 'avatars'
};

function sanitizeSegment(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 80);
}

function buildKey(userId, body) {
  // Explicit key allowed only under the caller's prefix (or groups/)
  if (body.key) {
    const key = String(body.key).replace(/^\/+/, '').slice(0, 240);
    if (key.startsWith(userId + '/') || key.startsWith('groups/')) return key;
    const err = new Error('Invalid storage key for this user');
    err.status = 403;
    throw err;
  }

  let folder = sanitizeSegment(body.folder || 'uploads') || 'uploads';
  if (FOLDER_ALIASES[folder]) folder = FOLDER_ALIASES[folder];
  if (!ALLOWED_FOLDERS.has(folder) && folder !== 'uploads') {
    const err = new Error('Folder not allowed');
    err.status = 400;
    throw err;
  }

  const rawName = body.filename || `file-${Date.now()}`;
  const ext = sanitizeSegment(rawName.includes('.') ? rawName.split('.').pop() : 'bin') || 'bin';
  const stamp = Date.now();

  if (folder === 'avatar' || folder === 'avatars') {
    return `${userId}/avatars/avatar_${stamp}.${ext}`;
  }
  if ((folder === 'groups' || folder === 'group-icons') && body.groupId) {
    const gid = sanitizeSegment(body.groupId);
    return `groups/${gid}/avatar.${ext}`;
  }
  return `${userId}/${folder}/${stamp}_${sanitizeSegment(rawName.replace(/\.[^.]+$/, '') || 'file') || 'file'}.${ext}`;
}

router.get('/storage/status', (_req, res) => {
  res.json({
    provider: r2.isConfigured() ? 'r2' : 'none',
    configured: r2.isConfigured(),
    publicBaseUrl: r2.isConfigured()
      ? String(process.env.R2_PUBLIC_BASE_URL || '').replace(/\/$/, '')
      : null
  });
});

router.post('/storage/presign', requireAuth, async (req, res) => {
  try {
    if (!r2.isConfigured()) {
      return res.status(503).json({
        error: 'Cloudflare R2 is not configured. Set R2_* env vars on the API.',
        code: 'R2_NOT_CONFIGURED'
      });
    }

    const contentType = String(req.body?.contentType || 'application/octet-stream').slice(0, 120);
    const key = buildKey(req.user.id, req.body || {});
    const expiresIn = Math.min(parseInt(req.body?.expiresIn || '300', 10) || 300, 900);
    const result = await r2.createPresignedPut({ key, contentType, expiresIn });

    res.json({
      provider: 'r2',
      ...result
    });
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({
      error: err.message || 'Presign failed',
      code: err.code || 'PRESIGN_ERROR'
    });
  }
});

module.exports = router;

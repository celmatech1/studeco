/**
 * Stude-Co Data Layer
 */
const StudeCoDB = (function () {
  const cfg = () => window.StudeCoConfig || {};
  const client = () => StudeCoAuth.getClient();
  const user = () => StudeCoAuth.getCurrentUser();

  function requireActive() {
    const u = user();
    if (!u) throw new Error('Not authenticated');
    if (u.is_suspended) throw new Error('Account suspended');
    return u;
  }

  // ---------- STORAGE (Cloudflare R2 via backend presign, Supabase fallback) ----------
  function storageConfig() {
    const c = cfg();
    return c.STORAGE || {};
  }

  function useR2() {
    const s = storageConfig();
    const provider = (s.PROVIDER || 'auto').toLowerCase();
    if (provider === 'supabase') return false;
    if (provider === 'r2') return true;
    // auto: prefer R2 when API_BASE is configured (control plane returns publicUrl)
    const api = (cfg().API_BASE_URL || '').replace(/\/$/, '');
    if (api && !api.includes('YOUR_')) return true;
    return !!(s.PUBLIC_BASE_URL && !String(s.PUBLIC_BASE_URL).includes('YOUR_'));
  }

  async function getAccessToken() {
    const c = client();
    if (!c) return null;
    try {
      const { data } = await c.auth.getSession();
      return data?.session?.access_token || null;
    } catch (e) {
      return null;
    }
  }

  const EXT_MIME_MAP = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
    '3gp': 'video/3gpp', mkv: 'video/x-matroska', m4v: 'video/x-m4v',
    pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', rtf: 'application/rtf',
    doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  };

  const ALLOWED_IMAGE_MIMES = new Set([
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'
  ]);
  const ALLOWED_VIDEO_MIMES = new Set([
    'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp', 'video/x-matroska', 'video/x-m4v'
  ]);
  const ALLOWED_DOC_MIMES = new Set([
    'application/pdf', 'text/plain', 'text/csv', 'application/rtf',
    'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]);

  const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
  const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
  const MAX_DOC_BYTES = 20 * 1024 * 1024;

  function fileExtension(name) {
    const clean = String(name || '').split('?')[0].split('#')[0];
    const dot = clean.lastIndexOf('.');
    return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : '';
  }

  function inferMimeType(file, fallback = 'application/octet-stream') {
    let raw = String((file && file.type) || '').split(';')[0].trim().toLowerCase();
    if (raw === 'image/jpg') raw = 'image/jpeg';
    if (raw === 'video/x-mp4') raw = 'video/mp4';
    if (raw === 'application/x-pdf') raw = 'application/pdf';
    if (raw && raw !== 'application/octet-stream') return raw;
    const ext = fileExtension(file && file.name);
    if (ext && EXT_MIME_MAP[ext]) return EXT_MIME_MAP[ext];
    return fallback;
  }

  function isVideoFile(file) {
    if (!file) return false;
    const mime = inferMimeType(file, '');
    if (ALLOWED_VIDEO_MIMES.has(mime) || mime.startsWith('video/')) return true;
    return /^(mp4|mov|webm|mkv|m4v|3gp)$/.test(fileExtension(file.name));
  }

  function isImageFile(file) {
    if (!file) return false;
    const mime = inferMimeType(file, '');
    if (ALLOWED_IMAGE_MIMES.has(mime) || mime.startsWith('image/')) return true;
    return /^(jpe?g|png|webp|gif|heic|heif)$/.test(fileExtension(file.name));
  }

  function isVideoMediaUrl(url) {
    if (!url) return false;
    const clean = String(url).split('?')[0].split('#')[0].toLowerCase();
    return /\.(mp4|mov|webm|mkv|m4v|3gp)$/.test(clean) || clean.includes('/post-videos/');
  }

  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function normalizeExternalUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (/^(javascript|vbscript|data):/i.test(s)) {
      throw new Error('Only http:// or https:// links are allowed');
    }
    const candidate = /^https?:\/\//i.test(s)
      ? s
      : (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#]|$)/i.test(s) ? ('https://' + s) : '');
    if (!candidate) {
      throw new Error('Please enter a valid link (e.g. https://example.com)');
    }
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Only http:// or https:// links are allowed');
      }
      return parsed.href;
    } catch (e) {
      throw new Error('Please enter a valid link (e.g. https://example.com)');
    }
  }

  async function refreshAccessToken() {
    const c = client();
    if (!c) return null;
    try {
      const { data } = await c.auth.refreshSession();
      return data?.session?.access_token || null;
    } catch (e) {
      return null;
    }
  }

  function uploadViaXhr(uploadUrl, file, contentType, onProgress) {
    return new Promise((resolve, reject) => {
      if (typeof XMLHttpRequest === 'undefined') {
        fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': contentType },
          body: file
        }).then((res) => {
          if (!res.ok) reject(new Error('Storage upload failed (HTTP ' + res.status + '). Please try again.'));
          else resolve();
        }).catch(() => {
          reject(new Error('Could not reach cloud storage. Check your connection or try opening https://studeco.space.'));
        });
        return;
      }
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl, true);
      xhr.setRequestHeader('Content-Type', contentType);
      xhr.timeout = 180000;
      if (typeof onProgress === 'function' && xhr.upload) {
        xhr.upload.onprogress = function (ev) {
          if (ev.lengthComputable && ev.total > 0) {
            onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
          }
        };
      }
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (typeof onProgress === 'function') onProgress(100);
          resolve();
        } else {
          reject(new Error('Cloud storage rejected the upload (HTTP ' + xhr.status + '). Please try again.'));
        }
      };
      xhr.onerror = function () {
        const host = (typeof location !== 'undefined' && location.hostname) || '';
        const hint = (host && host !== 'studeco.space' && host.includes('studeco.space'))
          ? ' Please open https://studeco.space (without www) and try again.'
          : ' Check your internet connection and try again.';
        reject(new Error('Upload blocked or network interrupted.' + hint));
      };
      xhr.ontimeout = function () {
        reject(new Error('Upload timed out. Try a smaller file or a stronger connection.'));
      };
      xhr.send(file);
    });
  }

  /**
   * Upload a File/Blob to Cloudflare R2 (preferred) or Supabase Storage.
   * Never fails silently — always throws a readable Error on failure.
   * @returns {Promise<string>} public URL
   */
  async function uploadFileToCloud(file, { folder, path, groupId, contentType, onProgress } = {}) {
    const u = requireActive();
    if (!file || (typeof file.size === 'number' && file.size <= 0)) {
      throw new Error('Selected file is empty or could not be read.');
    }
    const type = inferMimeType({ name: file.name, type: contentType || file.type }, 'application/octet-stream');
    if (type === 'application/octet-stream') {
      throw new Error('Unsupported file format (' + (file.name || 'unknown') + '). Use a photo, video, PDF, or Office document.');
    }
    const size = Math.round(Number(file.size) || 0);
    if (!Number.isInteger(size) || size <= 0) {
      throw new Error('Could not determine file size. Please pick the file again.');
    }

    if (useR2()) {
      const c = cfg();
      const s = storageConfig();
      const base = (c.API_BASE_URL || '').replace(/\/$/, '');
      if (!base || base.includes('YOUR_')) {
        throw new Error('Upload API is not configured. Check API_BASE_URL in js/config.js');
      }
      const endpoint = (s.PRESIGN_ENDPOINT || (base + '/storage/presign'));
      let token = await getAccessToken();
      if (!token) token = await refreshAccessToken();
      if (!token) throw new Error('Your session expired. Please sign in again to upload files.');

      const safeName = String((file && file.name) || path || 'upload.bin')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .slice(0, 120) || 'upload.bin';

      // Match Android StoragePresignRequest + live control plane /api/storage/presign
      const body = {
        folder: folder || 'uploads',
        filename: safeName,
        contentType: type,
        contentLength: size,
        groupId: groupId || undefined
      };
      if (path) body.key = path;

      async function requestPresign(bearer) {
        try {
          return await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + bearer
            },
            body: JSON.stringify(body)
          });
        } catch (netErr) {
          const host = (typeof location !== 'undefined' && location.hostname) || '';
          const hint = (host && host !== 'studeco.space' && host.includes('studeco.space'))
            ? ' Open https://studeco.space (without www) and try again.'
            : ' Check your internet connection and try again.';
          throw new Error('Could not reach upload server.' + hint);
        }
      }

      if (typeof onProgress === 'function') onProgress(5);
      let presignRes = await requestPresign(token);
      if (presignRes.status === 401) {
        const refreshed = await refreshAccessToken();
        if (refreshed) {
          token = refreshed;
          presignRes = await requestPresign(token);
        }
      }
      const presign = await presignRes.json().catch(() => ({}));
      if (!presignRes.ok) {
        const detail = presign.error || ('Upload authorization failed (HTTP ' + presignRes.status + ')');
        const code = presign.code ? (' [' + presign.code + ']') : '';
        throw new Error(detail + code);
      }
      const uploadUrl = presign.uploadUrl || presign.upload_url;
      const publicUrl = presign.publicUrl || presign.public_url;
      const signedType = presign.contentType || type;
      if (!uploadUrl || !publicUrl || !/^https:\/\//i.test(uploadUrl) || !/^https:\/\//i.test(publicUrl)) {
        throw new Error('Upload service returned an invalid URL. Please try again shortly.');
      }

      if (typeof onProgress === 'function') onProgress(12);
      await uploadViaXhr(uploadUrl, file, signedType, function (pct) {
        if (typeof onProgress === 'function') {
          onProgress(Math.min(100, 12 + Math.round(pct * 0.88)));
        }
      });
      return publicUrl;
    }

    // Explicit Supabase Storage fallback when STORAGE.PROVIDER === 'supabase'
    const c = client();
    if (!c) throw new Error('Not authenticated');
    const safeName = String((file && file.name) || 'upload.bin').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const objectPath = path || `${u.id}/${folder || 'uploads'}/${Date.now()}_${safeName}`;
    if (typeof onProgress === 'function') onProgress(25);
    const { error: upErr } = await c.storage.from('avatars').upload(objectPath, file, {
      upsert: true,
      contentType: type
    });
    if (upErr) throw upErr;
    if (typeof onProgress === 'function') onProgress(100);
    const { data: urlData } = c.storage.from('avatars').getPublicUrl(objectPath);
    return urlData.publicUrl;
  }



  function normalizeEducationLevel(raw) {
    if (!raw) return null;
    const s = String(raw).trim().toLowerCase();
    if (!s || s === 'all' || s === 'both') return null;
    if (s.startsWith('second') || s === 'sec' || s.startsWith('high') || s === 'msce' || s === 'jce') return 'secondary';
    if (s.startsWith('univ') || s === 'uni' || s === 'college' || s === 'tertiary') return 'university';
    return null;
  }

  function viewerEducationLevel() {
    const u = user();
    return normalizeEducationLevel(u && (u.educationLevel || u.education_level));
  }

  function eduFilter(q, level) {
    const norm = normalizeEducationLevel(level);
    if (norm) q = q.eq('education_level', norm);
    return q;
  }

  // ---------- POSTS ----------
  async function getPosts({ visibility = 'public', limit = 20, offset = 0, groupId = null, search = null } = {}) {
    const c = client();
    const u = user();
    if (!c) return [];
    // Select core columns compatible with current + v6 schema. Extra columns ignored if missing via fallback.
    let q = c.from('posts').select(`
      id, content, post_type, visibility, likes_count, comments_count, created_at,
      institution, education_level, programme, group_id,
      author:profiles!author_id (id, full_name, avatar_url, institution, programme, education_level, is_public, is_verified, email_verified, institution_verified)
    `).order('created_at', { ascending: false }).range(offset, offset + limit - 1);

    if (groupId) {
      // Group feed: only posts bound to this group
      q = q.eq('group_id', groupId);
    } else {
      // Campus feeds must NEVER include group-only posts
      q = q.is('group_id', null);
      if (visibility === 'public') {
        q = q.eq('visibility', 'public');
        if (viewerEducationLevel()) q = q.eq('education_level', viewerEducationLevel());
      } else if (visibility === 'institution' && u?.institution) {
        q = q.eq('visibility', 'institution').eq('institution', u.institution);
        if (viewerEducationLevel()) q = q.eq('education_level', viewerEducationLevel());
      } else if (visibility === 'programme' && u?.programme) {
        q = q.eq('programme', u.programme);
        if (viewerEducationLevel()) q = q.eq('education_level', viewerEducationLevel());
      }
    }
    if (search) q = q.ilike('content', `%${search}%`);

    let { data, error } = await q;
    if (error) {
      console.error(error);
      return [];
    }
    // Optional v6 fields: attempt lightweight enrichment (ignore failures)
    try {
      const ids = (data || []).map(p => p.id);
      if (ids.length) {
        const extra = await c.from('posts').select('id, image_url, link_url, edited_at, is_deleted').in('id', ids);
        if (!extra.error && extra.data) {
          const map = {};
          extra.data.forEach(r => { map[r.id] = r; });
          data = data.map(p => Object.assign({}, p, map[p.id] || {}));
        }
      }
    } catch (e) {}
    return (data || []).filter(function (p) { return p && p.is_deleted !== true; });
  }

  async function createPost({ content, postType = 'discussion', visibility = 'institution', groupId = null, imageUrl = null, linkUrl = null }) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    if (!(await isFeatureEnabled('allow_create_post', true))) {
      throw new Error('Creating posts is temporarily disabled by the platform admin');
    }
    const body = (content || '').trim();
    const normalizedLink = linkUrl ? normalizeExternalUrl(linkUrl) : null;
    if (!body && !imageUrl && !normalizedLink) throw new Error('Write something, add media, or attach a link.');
    if (body.length > 5000) throw new Error('Post is too long (max 5000 characters)');
    // Group posts are bound to the group only (excluded from campus feeds via group_id)
    let vis = ['public', 'institution', 'programme', 'group'].includes(visibility) ? visibility : 'institution';
    if (groupId) vis = 'group';
    const row = {
      author_id: u.id,
      content: body || (imageUrl ? ' ' : (normalizedLink || '')),
      post_type: postType || 'discussion',
      visibility: vis === 'group' ? 'institution' : vis, // DB constraint may only allow campus vis values
      institution: u.institution,
      education_level: u.educationLevel,
      programme: u.programme || null,
      group_id: groupId || null,
      image_url: imageUrl || null,
      link_url: normalizedLink || null
    };
    let { data, error } = await c.from('posts').insert(row).select().single();
    if (error && groupId && /visibility|check/i.test(error.message || '')) {
      row.visibility = 'institution';
      ({ data, error } = await c.from('posts').insert(row).select().single());
    }
    if (error) throw error;
    return data;
  }

  async function toggleLike(postId, reaction = 'like') {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const allowed = ['like', 'celebrate', 'insightful', 'support'];
    const rx = allowed.includes(reaction) ? reaction : 'like';
    const { data: existing } = await c.from('post_likes').select('*').eq('post_id', postId).eq('user_id', u.id).maybeSingle();
    if (existing) {
      if (existing.reaction === rx || !existing.reaction) {
        await c.from('post_likes').delete().eq('post_id', postId).eq('user_id', u.id);
        return { liked: false, reaction: null };
      }
      // Switch reaction
      const { error } = await c.from('post_likes').update({ reaction: rx }).eq('post_id', postId).eq('user_id', u.id);
      if (error) {
        // Older schema without reaction column – treat as toggle off/on
        await c.from('post_likes').delete().eq('post_id', postId).eq('user_id', u.id);
        await c.from('post_likes').insert({ post_id: postId, user_id: u.id });
        return { liked: true, reaction: 'like' };
      }
      return { liked: true, reaction: rx };
    }
    const insertRow = { post_id: postId, user_id: u.id, reaction: rx };
    let { error } = await c.from('post_likes').insert(insertRow);
    if (error && /reaction|column/i.test(error.message)) {
      ({ error } = await c.from('post_likes').insert({ post_id: postId, user_id: u.id }));
    }
    if (error) throw error;
    // Notify author (best-effort)
    try {
      const { data: post } = await c.from('posts').select('author_id').eq('id', postId).single();
      if (post?.author_id && post.author_id !== u.id) {
        await createNotification({
          userId: post.author_id,
          actorId: u.id,
          type: 'like',
          title: 'New reaction on your post',
          body: (u.fullName || 'Someone') + ' reacted to your post',
          link: '?post=' + postId
        });
      }
    } catch (e) {}
    return { liked: true, reaction: rx };
  }

  async function hasLiked(postId) {
    const c = client(); const u = user();
    if (!c || !u) return { liked: false, reaction: null };
    // Prefer reaction column (app + Phase 1 schema); fall back if column missing
    let { data, error } = await c.from('post_likes').select('post_id, reaction').eq('post_id', postId).eq('user_id', u.id).maybeSingle();
    if (error && /reaction|column/i.test(error.message || '')) {
      ({ data, error } = await c.from('post_likes').select('post_id').eq('post_id', postId).eq('user_id', u.id).maybeSingle());
    }
    if (error || !data) return { liked: false, reaction: null };
    return { liked: true, reaction: data.reaction || 'like' };
  }

  async function getMyReactionMap(postIds) {
    const c = client(); const u = user();
    if (!c || !u || !postIds?.length) return {};
    let { data, error } = await c.from('post_likes').select('post_id, reaction').eq('user_id', u.id).in('post_id', postIds);
    if (error && /reaction|column/i.test(error.message || '')) {
      ({ data, error } = await c.from('post_likes').select('post_id').eq('user_id', u.id).in('post_id', postIds));
    }
    const map = {};
    (data || []).forEach(r => { map[r.post_id] = r.reaction || 'like'; });
    return map;
  }

  async function toggleBookmark(postId) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const { data: existing } = await c.from('post_bookmarks').select('post_id').eq('post_id', postId).eq('user_id', u.id).maybeSingle();
    if (existing) {
      await c.from('post_bookmarks').delete().eq('post_id', postId).eq('user_id', u.id);
      return false;
    }
    const { error } = await c.from('post_bookmarks').insert({ post_id: postId, user_id: u.id });
    if (error) throw error;
    return true;
  }

  async function getMyBookmarks(limit = 40) {
    const c = client(); const u = user();
    if (!c || !u) return [];
    let { data, error } = await c.from('post_bookmarks')
      .select(`post_id, created_at, post:posts (id, content, post_type, visibility, image_url, link_url, edited_at, institution, programme, education_level, likes_count, comments_count, created_at, author:profiles!author_id (id, full_name, avatar_url, institution, programme, is_verified, email_verified, institution_verified))`)
      .eq('user_id', u.id).order('created_at', { ascending: false }).limit(limit);
    if (error) {
      const fb = await c.from('post_bookmarks')
        .select(`post_id, created_at, post:posts (id, content, image_url, likes_count, comments_count, created_at, author:profiles!author_id (id, full_name, avatar_url))`)
        .eq('user_id', u.id).order('created_at', { ascending: false }).limit(limit);
      data = fb.data || [];
    }
    return data || [];
  }

  async function isBookmarked(postId) {
    const c = client(); const u = user();
    if (!c || !u) return false;
    const { data } = await c.from('post_bookmarks').select('post_id').eq('post_id', postId).eq('user_id', u.id).maybeSingle();
    return !!data;
  }

  async function getBookmarkMap(postIds) {
    const c = client(); const u = user();
    if (!c || !u || !postIds?.length) return {};
    const { data } = await c.from('post_bookmarks').select('post_id').eq('user_id', u.id).in('post_id', postIds);
    const map = {};
    (data || []).forEach(r => { map[r.post_id] = true; });
    return map;
  }

  async function sharePost(postId) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    try {
      await c.from('post_shares').insert({ post_id: postId, user_id: u.id });
    } catch (e) { /* table may not exist yet */ }
    // Deep link opens the specific post on the home feed (group posts use communities deep link)
    let groupId = null;
    try {
      const { data: p } = await c.from('posts').select('group_id').eq('id', postId).maybeSingle();
      groupId = p && p.group_id;
    } catch (e) {}
    // Canonical deep links (match Android https://studeco.space/post/{id} and /group/{id})
    const origin = (
      (cfg().SITE_URL && !String(cfg().SITE_URL).includes('YOUR_'))
        ? String(cfg().SITE_URL)
        : (cfg().OFFICIAL_WEBSITE || (typeof window !== 'undefined' ? window.location.origin : 'https://studeco.space'))
    ).replace(/\/$/, '');
    const url = groupId
      ? (origin + '/group/' + encodeURIComponent(groupId) + '?post=' + encodeURIComponent(postId))
      : (origin + '/post/' + encodeURIComponent(postId));
    return { url, postId, groupId };
  }

  async function updatePost(postId, content) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const body = (content || '').trim();
    if (!body) throw new Error('Content required');
    const { data, error } = await c.from('posts').update({
      content: body,
      edited_at: new Date().toISOString()
    }).eq('id', postId).eq('author_id', u.id).select().single();
    if (error) throw error;
    return data;
  }

  async function softDeletePost(postId) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    // Try soft delete first; fall back to hard delete on older schema
    const { error } = await c.from('posts').update({ is_deleted: true }).eq('id', postId).eq('author_id', u.id);
    if (error) {
      const { error: e2 } = await c.from('posts').delete().eq('id', postId).eq('author_id', u.id);
      if (e2) throw e2;
    }
    return true;
  }

  /** Author, group admin, or platform admin can remove a post */
  async function adminDeletePost(postId, groupId) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const { data: post } = await c.from('posts').select('id, author_id, group_id').eq('id', postId).maybeSingle();
    if (!post) throw new Error('Post not found');
    let allowed = post.author_id === u.id;
    if (!allowed && (groupId || post.group_id)) {
      const gid = groupId || post.group_id;
      const { data: mem } = await c.from('group_members').select('role').eq('group_id', gid).eq('user_id', u.id).maybeSingle();
      if (mem && (mem.role === 'admin' || mem.role === 'moderator')) allowed = true;
    }
    const roleLower = String(u.role || '').toLowerCase();
    if (!allowed && (roleLower === 'admin' || roleLower === 'superadmin' || roleLower === 'platform_admin')) allowed = true;
    if (!allowed) throw new Error('Not allowed to remove this post');
    const { error } = await c.from('posts').update({ is_deleted: true }).eq('id', postId);
    if (error) {
      const { error: e2 } = await c.from('posts').delete().eq('id', postId);
      if (e2) throw e2;
    }
    return true;
  }

  async function markNotificationRead(id) {
    const c = client(); const u = user();
    if (!c || !u || !id) return;
    await c.from('notifications').update({ is_read: true }).eq('id', id).eq('user_id', u.id);
  }

  async function uploadPostImage(file, { onProgress } = {}) {
    await assertUploadAllowed('post');
    requireActive();
    if (!file) throw new Error('No image selected.');
    const mime = inferMimeType(file, '');
    if (!ALLOWED_IMAGE_MIMES.has(mime)) {
      throw new Error('Please choose a JPEG, PNG, WebP, GIF, or HEIC photo.');
    }
    if (file.size > MAX_IMAGE_BYTES) throw new Error('Image must be under 10 MB.');
    return uploadFileToCloud(file, { folder: 'post-images', contentType: mime, onProgress });
  }

  async function uploadPostVideo(file, { onProgress } = {}) {
    await assertUploadAllowed('post');
    requireActive();
    if (!file) throw new Error('No video selected.');
    const mime = inferMimeType(file, '');
    if (!ALLOWED_VIDEO_MIMES.has(mime)) {
      throw new Error('Please choose a supported video format (MP4, MOV, WebM, MKV, M4V, or 3GP).');
    }
    if (file.size > MAX_VIDEO_BYTES) throw new Error('Video must be under 50 MB.');
    // Align with Android StorageUploadHelper bucket: post-videos
    return uploadFileToCloud(file, { folder: 'post-videos', contentType: mime, onProgress });
  }

  async function uploadPostMedia(file, { onProgress } = {}) {
    if (!file) throw new Error('No media file selected.');
    if (isVideoFile(file)) {
      return { url: await uploadPostVideo(file, { onProgress }), isVideo: true };
    }
    return { url: await uploadPostImage(file, { onProgress }), isVideo: false };
  }

  async function addComment(postId, content, parentId = null) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const row = { post_id: postId, author_id: u.id, content };
    if (parentId) row.parent_id = parentId;
    const { data, error } = await c.from('post_comments').insert(row)
      .select(`*, author:profiles!author_id (id, full_name, avatar_url, is_verified, email_verified, institution_verified)`).single();
    if (error) throw error;
    return data;
  }

  async function getComments(postId) {
    const c = client();
    if (!c) return [];
    const { data } = await c.from('post_comments')
      .select(`*, author:profiles!author_id (id, full_name, avatar_url, is_verified, email_verified, institution_verified)`)
      .eq('post_id', postId).order('created_at', { ascending: true });
    return data || [];
  }

  // ---------- SEARCH ----------
  async function searchStudents(query, educationLevel) {
    const c = client();
    if (!c || !query) return [];
    // ALWAYS scope to the viewer's education track (secondary vs university never mixed)
    const level = normalizeEducationLevel(educationLevel) || viewerEducationLevel();
    let q = c.from('profiles').select('id, full_name, avatar_url, institution, programme, education_level, is_public, last_seen, last_seen_at, is_online, is_verified, email_verified, institution_verified')
      .eq('is_public', true).ilike('full_name', `%${query}%`).limit(40);
    if (level) q = q.eq('education_level', level);
    const { data, error } = await q;
    let rows = data || [];
    if (error) {
      const fallback = await c.from('profiles').select('id, full_name, avatar_url, institution, programme, education_level, is_public, is_verified, email_verified')
        .eq('is_public', true).ilike('full_name', `%${query}%`).limit(40);
      rows = fallback.data || [];
    }
    // Client-side hard filter so tracks never mix even if a row slips through
    return (rows || []).filter(function (p) {
      if (!p || p.is_public === false || p.is_profile_private === true) return false;
      if (!level) return true;
      return normalizeEducationLevel(p.education_level) === level;
    }).slice(0, 20);
  }

  async function searchPosts(query, educationLevel) {
    const c = client();
    if (!c || !query) return [];
    const level = normalizeEducationLevel(educationLevel) || viewerEducationLevel();
    let q = c.from('posts').select(`
      id, content, post_type, visibility, likes_count, comments_count, created_at,
      institution, education_level, programme, group_id,
      author:profiles!author_id (id, full_name, avatar_url, institution, programme, is_verified, email_verified, institution_verified)
    `).is('group_id', null).ilike('content', `%${query}%`).order('created_at', { ascending: false }).limit(25);
    if (level) q = q.eq('education_level', level);
    const { data, error } = await q;
    if (error) { console.error(error); return []; }
    let rows = (data || []).filter(function (p) {
      if (!p || p.is_deleted) return false;
      if (!level) return true;
      return normalizeEducationLevel(p.education_level) === level;
    });
    try {
      const ids = rows.map(p => p.id);
      if (ids.length) {
        const extra = await c.from('posts').select('id, image_url, link_url, edited_at, is_deleted').in('id', ids);
        if (!extra.error && extra.data) {
          const map = {};
          extra.data.forEach(r => { map[r.id] = r; });
          rows = rows.map(p => Object.assign({}, p, map[p.id] || {}));
        }
      }
    } catch (e) {}
    return rows.filter(function (p) { return p && p.is_deleted !== true; });
  }

  async function getPublicProfile(userId) {
    const c = client();
    const u = user();
    if (!c || !userId) return null;
    const isSelf = !!(u && u.id === userId);
    let { data, error } = await c.from('profiles')
      .select('id, full_name, avatar_url, bio, institution, programme, education_level, is_public, is_verified, email_verified, institution_verified, is_online, last_seen, last_seen_at')
      .eq('id', userId)
      .maybeSingle();
    if (error) {
      const fb = await c.from('profiles')
        .select('id, full_name, avatar_url, bio, institution, programme, education_level, is_public, is_verified, email_verified')
        .eq('id', userId)
        .maybeSingle();
      if (fb.error || !fb.data) return null;
      data = fb.data;
    }
    if (!data) return null;
    if (!isSelf && (data.is_public === false || data.is_profile_private === true)) return null;
    return data;
  }

  // ---------- GROUPS ----------
  function normalizeGroup(g) {
    if (!g || typeof g !== 'object') return g;
    const img = g.cover_url || g.icon_url || g.avatar_url || null;
    return Object.assign({}, g, {
      avatar_url: g.avatar_url || img,
      cover_url: g.cover_url || img,
      icon_url: g.icon_url || img
    });
  }

  async function getGroups({ educationLevel } = {}) {
    const c = client(); const u = user();
    if (!c) return [];
    let q = c.from('groups').select(`*, members:group_members(count)`).order('created_at', { ascending: false });
    const level = educationLevel || u?.educationLevel;
    if (level) q = q.eq('education_level', level);
    const { data } = await q;
    return (data || []).map(normalizeGroup);
  }

  async function getGroup(id) {
    const c = client();
    if (!c) return null;
    const { data } = await c.from('groups').select(`*, creator:profiles!created_by (full_name, avatar_url)`).eq('id', id).single();
    return normalizeGroup(data);
  }

  async function getGroupMembers(groupId) {
    const c = client();
    if (!c) return [];
    let { data, error } = await c.from('group_members')
      .select(`role, joined_at, user:profiles!user_id (id, full_name, avatar_url, programme, institution, is_verified, email_verified, institution_verified)`)
      .eq('group_id', groupId);
    if (error) {
      const fb = await c.from('group_members')
        .select(`role, joined_at, user:profiles!user_id (id, full_name, avatar_url, programme)`)
        .eq('group_id', groupId);
      data = fb.data || [];
    }
    return data || [];
  }

  async function createGroup({ name, description, groupType, requiresApproval, isInstitutionLevel, visibility, rules }) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    if (!(await isFeatureEnabled('allow_create_community', true)) || !(await isFeatureEnabled('communities', true))) {
      throw new Error('Creating communities is temporarily disabled by the platform admin');
    }
    const instLevel = !!isInstitutionLevel || visibility === 'institution';
    const payload = {
      name, description, group_type: groupType || 'study',
      institution: u.institution, education_level: u.educationLevel,
      requires_approval: !!requiresApproval || instLevel,
      is_institution_level: instLevel,
      created_by: u.id,
      rules: (rules || '').slice(0, 2000)
    };
    if (visibility === 'public' || visibility === 'institution') {
      payload.visibility = visibility;
    }
    const { data, error } = await c.from('groups').insert(payload).select().single();
    if (error) throw error;
    await c.from('group_members').insert({ group_id: data.id, user_id: u.id, role: 'admin' });
    return data;
  }

  async function setMemberRole(groupId, userId, role) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const allowed = ['member', 'moderator', 'admin'];
    if (!allowed.includes(role)) throw new Error('Invalid role');
    const me = await isGroupMember(groupId);
    if (!me || me.role !== 'admin') throw new Error('Only group admins can change roles');
    if (userId === u.id && role !== 'admin') throw new Error('Cannot demote yourself; transfer ownership first');
    const { error } = await c.from('group_members').update({ role }).eq('group_id', groupId).eq('user_id', userId);
    if (error) throw error;
    return true;
  }

  async function updateGroupInfo(groupId, fields) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const me = await isGroupMember(groupId);
    if (!me || (me.role !== 'admin' && me.role !== 'moderator')) throw new Error('Not allowed');
    const allowed = {};
    ['name', 'description', 'rules', 'requires_approval', 'is_private', 'visibility', 'group_type'].forEach(function (k) {
      if (fields[k] !== undefined) allowed[k] = fields[k];
    });
    if (me.role !== 'admin') {
      // moderators can only edit description/rules
      const modAllowed = {};
      if (allowed.description !== undefined) modAllowed.description = allowed.description;
      if (allowed.rules !== undefined) modAllowed.rules = allowed.rules;
      Object.keys(allowed).forEach(function (k) { if (!modAllowed[k]) delete allowed[k]; });
    }
    const { error } = await c.from('groups').update(allowed).eq('id', groupId);
    if (error) throw error;
    return true;
  }

  async function joinGroup(groupId) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    const group = await getGroup(groupId);
    if (!group) throw new Error('Group not found');
    if (group.requires_approval || group.is_institution_level) {
      const { error } = await c.from('group_join_requests').upsert({
        group_id: groupId, user_id: u.id, status: 'pending'
      }, { onConflict: 'group_id,user_id' });
      if (error) throw error;
      // notify admins
      const members = await getGroupMembers(groupId);
      const admins = members.filter(m => m.role === 'admin' || m.role === 'moderator');
      for (const a of admins) {
        if (a.user?.id) await createNotification({
          userId: a.user.id, actorId: u.id, type: 'join_request',
          title: 'Join request', body: `${u.fullName} requested to join ${group.name}`,
          link: `#group:${groupId}`
        });
      }
      return { pending: true };
    }
    await c.from('group_members').insert({ group_id: groupId, user_id: u.id });
    return { pending: false };
  }

  async function approveJoinRequest(requestId, groupId, userId, approve = true) {
    const c = client();
    if (!c) throw new Error('Not authenticated');
    await c.from('group_join_requests').update({ status: approve ? 'approved' : 'rejected' }).eq('id', requestId);
    if (approve) {
      await c.from('group_members').upsert({ group_id: groupId, user_id: userId, role: 'member' });
      await createNotification({
        userId, type: 'join_approved', title: 'Join request approved',
        body: 'You have been accepted into the group', link: `#group:${groupId}`
      });
    }
    return true;
  }

  async function getJoinRequests(groupId) {
    const c = client();
    if (!c) return [];
    const { data } = await c.from('group_join_requests')
      .select(`*, user:profiles!user_id (id, full_name, avatar_url, programme)`)
      .eq('group_id', groupId).eq('status', 'pending');
    return data || [];
  }

  async function leaveGroup(groupId) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    await c.from('group_members').delete().eq('group_id', groupId).eq('user_id', u.id);
    return true;
  }

  async function myGroups() {
    const c = client(); const u = user();
    if (!c || !u) return [];
    const { data } = await c.from('group_members').select(`role, group:groups(*)`).eq('user_id', u.id);
    return (data || []).filter(r => r && r.group).map(r => Object.assign(normalizeGroup(r.group), { myRole: r.role }));
  }

  async function isGroupMember(groupId) {
    const c = client(); const u = user();
    if (!c || !u) return false;
    const { data } = await c.from('group_members').select('role').eq('group_id', groupId).eq('user_id', u.id).maybeSingle();
    return data;
  }

  async function removeMember(groupId, userId) {
    const c = client();
    if (!c) throw new Error('Not authenticated');
    await c.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId);
    return true;
  }

  // ---------- FRIENDS / CONNECTIONS ----------
  // Primary table: student_connections (Android app + migrations 004/005)
  // Fallback: friendships (older web schema) so both web and app stay in sync
  const CONN_TABLES = ['student_connections', 'friendships'];

  async function connFrom(preferred) {
    const c = client();
    if (!c) return null;
    const tables = preferred ? [preferred, ...CONN_TABLES.filter(t => t !== preferred)] : CONN_TABLES;
    return { c, tables };
  }

  async function insertConnection(row) {
    const ctx = await connFrom();
    if (!ctx) throw new Error('Not authenticated');
    let lastErr = null;
    for (const table of ctx.tables) {
      const { data, error } = await ctx.c.from(table).insert(row).select().single();
      if (!error) return { data, table };
      lastErr = error;
      if (error.code === '23505') throw new Error('Request already sent');
      // 42P01 = undefined_table — try next
      if (error.code !== '42P01' && !(error.message || '').includes('does not exist')) {
        // permission or validation on this table — still try fallback once
        if (table === ctx.tables[ctx.tables.length - 1]) break;
      }
    }
    throw lastErr || new Error('Could not create connection');
  }

  async function selectConnection(filterFn) {
    const ctx = await connFrom();
    if (!ctx) return null;
    for (const table of ctx.tables) {
      try {
        const res = await filterFn(ctx.c.from(table), table);
        if (res && res.data) return { ...res, table };
        if (res && res.error && res.error.code === '42P01') continue;
        if (res && !res.error) return { data: res.data, table };
      } catch (e) {
        continue;
      }
    }
    return { data: null, table: null };
  }

  async function sendFriendRequest(addresseeId) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    if (addresseeId === u.id) throw new Error('Cannot friend yourself');
    // Match Android behaviour: if reverse pending exists, accept it
    const existing = await getFriendshipStatus(addresseeId);
    if (existing) {
      if (existing.status === 'accepted') return existing;
      if (existing.status === 'pending' && existing.requester_id === u.id) return existing;
      if (existing.status === 'pending' && existing.addressee_id === u.id) {
        await respondFriendRequest(existing.id, true);
        return { ...existing, status: 'accepted' };
      }
    }
    const { data } = await insertConnection({
      requester_id: u.id, addressee_id: addresseeId, status: 'pending'
    });
    await createNotification({
      userId: addresseeId, actorId: u.id, type: 'friend_request',
      title: 'Friend request', body: `${u.fullName} sent you a friend request`,
      link: '#notifications'
    });
    return data;
  }

  async function respondFriendRequest(friendshipId, accept) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    let fr = null;
    let tableUsed = null;
    for (const table of CONN_TABLES) {
      const { data, error } = await c.from(table).select('*').eq('id', friendshipId).maybeSingle();
      if (!error && data) { fr = data; tableUsed = table; break; }
    }
    if (!fr || fr.addressee_id !== u.id) throw new Error('Not allowed');
    if (accept) {
      await c.from(tableUsed).update({ status: 'accepted' }).eq('id', friendshipId);
      await createNotification({
        userId: fr.requester_id, actorId: u.id, type: 'friend_accepted',
        title: 'Friend request accepted', body: `${u.fullName} accepted your friend request`
      });
    } else {
      // Android deletes declined requests; web mirrors that when possible
      const { error } = await c.from(tableUsed).delete().eq('id', friendshipId);
      if (error) await c.from(tableUsed).update({ status: 'rejected' }).eq('id', friendshipId);
    }
    return true;
  }

  async function getFriendRequests() {
    const c = client(); const u = user();
    if (!c || !u) return [];
    for (const table of CONN_TABLES) {
      const { data, error } = await c.from(table)
        .select(`*, requester:profiles!requester_id (id, full_name, avatar_url, programme)`)
        .eq('addressee_id', u.id).eq('status', 'pending');
      if (!error) return data || [];
    }
    return [];
  }

  async function getFriends() {
    const c = client(); const u = user();
    if (!c || !u) return [];
    for (const table of CONN_TABLES) {
      const { data, error } = await c.from(table)
        .select(`*, requester:profiles!requester_id (*), addressee:profiles!addressee_id (*)`)
        .eq('status', 'accepted')
        .or(`requester_id.eq.${u.id},addressee_id.eq.${u.id}`);
      if (!error) {
        return (data || []).map(f => {
          const other = f.requester_id === u.id ? f.addressee : f.requester;
          return other;
        });
      }
    }
    return [];
  }

  async function getFriendshipStatus(otherId) {
    const c = client(); const u = user();
    if (!c || !u) return null;
    for (const table of CONN_TABLES) {
      const { data, error } = await c.from(table)
        .select('*')
        .or(`and(requester_id.eq.${u.id},addressee_id.eq.${otherId}),and(requester_id.eq.${otherId},addressee_id.eq.${u.id})`)
        .maybeSingle();
      if (!error && data) return data;
      if (!error && !data) {
        // table exists but no row — still check other table for legacy rows
        continue;
      }
    }
    return null;
  }

  async function blockUser(otherId) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    if (!otherId || otherId === u.id) throw new Error('Invalid user');
    // Primary: dedicated user_blocks table (matches Android BlockUserDto)
    try {
      await c.from('user_blocks').upsert(
        { blocker_id: u.id, blocked_id: otherId },
        { onConflict: 'blocker_id,blocked_id' }
      );
    } catch (e) {}
    // Mirror into connection tables for backward compatibility
    try {
      const existing = await getFriendshipStatus(otherId);
      if (existing) {
        for (const table of CONN_TABLES) {
          const { error } = await c.from(table).update({ status: 'blocked' }).eq('id', existing.id);
          if (!error) break;
        }
      } else {
        await insertConnection({ requester_id: u.id, addressee_id: otherId, status: 'blocked' });
      }
    } catch (e2) {}
    return true;
  }

  /** True if either user blocked the other (either direction). */
  async function isBlockedEitherWay(otherId) {
    const c = client(); const u = user();
    if (!c || !u || !otherId) return false;
    try {
      const { data, error } = await c.rpc('users_blocked', { a: u.id, b: otherId });
      if (!error && typeof data === 'boolean') return data;
    } catch (e) {}
    // Check Android user_blocks table first
    try {
      const { data: ub } = await c.from('user_blocks')
        .select('blocker_id')
        .or(`and(blocker_id.eq.${u.id},blocked_id.eq.${otherId}),and(blocker_id.eq.${otherId},blocked_id.eq.${u.id})`)
        .limit(1);
      if (Array.isArray(ub) && ub.length > 0) return true;
    } catch (e2) {}
    // Fallback without RPC
    const st = await getFriendshipStatus(otherId);
    return !!(st && st.status === 'blocked');
  }

  async function unblockUser(otherId) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    try {
      await c.from('user_blocks').delete().eq('blocker_id', u.id).eq('blocked_id', otherId);
    } catch (e) {}
    try {
      const existing = await getFriendshipStatus(otherId);
      if (existing && existing.status === 'blocked') {
        for (const table of CONN_TABLES) {
          const { error } = await c.from(table).delete().eq('id', existing.id);
          if (!error) break;
        }
      }
    } catch (e2) {}
    return true;
  }

  async function getBlockedUsers() {
    const c = client(); const u = user();
    if (!c || !u) return [];
    const seen = new Set();
    const out = [];
    // Primary: user_blocks table (matches Android)
    try {
      const { data, error } = await c.from('user_blocks')
        .select('blocked_id, created_at, blocked:profiles!blocked_id (id, full_name, avatar_url, institution)')
        .eq('blocker_id', u.id)
        .order('created_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        data.forEach(row => {
          const bid = row.blocked_id || (row.blocked && row.blocked.id);
          if (bid && !seen.has(bid)) {
            seen.add(bid);
            out.push({ id: bid, created_at: row.created_at, profile: row.blocked || { id: bid, full_name: 'Student' } });
          }
        });
      }
    } catch (e) {}
    // Fallback: connection rows marked blocked
    for (const table of CONN_TABLES) {
      try {
        const { data, error } = await c.from(table)
          .select('addressee_id, created_at, other:profiles!addressee_id (id, full_name, avatar_url, institution)')
          .eq('requester_id', u.id)
          .eq('status', 'blocked');
        if (!error && Array.isArray(data)) {
          data.forEach(row => {
            const bid = row.addressee_id || (row.other && row.other.id);
            if (bid && !seen.has(bid)) {
              seen.add(bid);
              out.push({ id: bid, created_at: row.created_at, profile: row.other || { id: bid, full_name: 'Student' } });
            }
          });
          break;
        }
      } catch (e2) {}
    }
    return out;
  }

  // ---------- NOTIFICATIONS ----------
  async function createNotification({ userId, actorId, type, title, body, link, meta }) {
    const c = client();
    const u = user();
    if (!c || !u || !userId) return null;
    // actor_id must be the authenticated user (RLS: auth.uid() = actor_id).
    const payload = {
      user_id: userId,
      actor_id: u.id,
      type: type || 'general',
      title: title || 'Stude-Co',
      body: body || '',
      link: link || null,
      meta: meta || {},
      is_read: false
    };
    let data = null;
    let error = null;
    ({ data, error } = await c.from('notifications').insert(payload).select().single());
    // Retry without meta if column/type mismatch
    if (error && /meta|column/i.test(error.message || '')) {
      const { meta: _m, ...rest } = payload;
      ({ data, error } = await c.from('notifications').insert(rest).select().single());
    }
    if (error) {
      console.warn('createNotification failed', error.message || error);
      return null;
    }
    // Best-effort push + Android FCM emit via control plane
    try {
      if (userId && userId !== u.id) {
        dispatchWebPush({
          userId,
          title: title || 'Stude-Co',
          body: body || '',
          url: link || 'dashboard.html',
          tag: type || 'studeco'
        });
      }
    } catch (e) {}
    return data;
  }

  /** Fire-and-forget push & cross-platform emit via control plane backend. */
  function dispatchWebPush({ userId, title, body, url, tag }) {
    try {
      const conf = cfg();
      const base = String(conf.API_BASE_URL || '').replace(/\/$/, '');
      if (!base || base.indexOf('YOUR_BACKEND') >= 0) return;
      const run = async () => {
        const c = client();
        if (!c) return;
        const { data: sess } = await c.auth.getSession();
        const token = sess && sess.session && sess.session.access_token;
        if (!token) return;
        const headers = {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token
        };
        // Emit via Android/control-plane endpoint
        fetch(base + '/notifications/emit', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            recipientId: userId,
            type: tag || 'general',
            title: title || 'Stude-Co',
            body: body || '',
            link: url || 'dashboard.html'
          })
        }).catch(function () {});
        // Also attempt web-push endpoint if configured on backend
        fetch(base + '/push/notify', {
          method: 'POST',
          headers,
          body: JSON.stringify({ userId, title, body, url, tag })
        }).catch(function () {});
      };
      run().catch(function () {});
    } catch (e) {}
  }

  async function getNotifications(limit = 30) {
    const c = client(); const u = user();
    if (!c || !u) return [];
    // Prefer embed actor profile; fall back to plain rows if relationship is missing
    let { data, error } = await c.from('notifications')
      .select(`*, actor:profiles!actor_id (id, full_name, avatar_url)`)
      .eq('user_id', u.id).order('created_at', { ascending: false }).limit(limit);
    if (error) {
      console.warn('getNotifications embed failed', error.message);
      ({ data, error } = await c.from('notifications')
        .select('*')
        .eq('user_id', u.id).order('created_at', { ascending: false }).limit(limit));
      if (error) {
        console.warn('getNotifications failed', error.message);
        return [];
      }
    }
    return data || [];
  }

  async function markNotificationsRead() {
    const c = client(); const u = user();
    if (!c || !u) return;
    await c.from('notifications').update({ is_read: true }).eq('user_id', u.id).eq('is_read', false);
  }

  async function unreadMessageCount() {
    const c = client(); const u = user();
    if (!c || !u) return 0;
    try {
      const { data: memberships } = await c.from('conversation_members')
        .select('conversation_id, last_read_at').eq('user_id', u.id);
      if (!memberships || !memberships.length) return 0;
      let total = 0;
      for (const m of memberships) {
        let q = c.from('messages').select('*', { count: 'exact', head: true })
          .eq('conversation_id', m.conversation_id)
          .neq('sender_id', u.id);
        if (m.last_read_at) q = q.gt('created_at', m.last_read_at);
        const { count } = await q;
        total += count || 0;
      }
      return total;
    } catch (e) { return 0; }
  }

  async function sendAdminMessage({ subject, body, category }) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const { data, error } = await c.from('admin_messages').insert({
      sender_id: u.id,
      subject: (subject || 'Support').slice(0, 200),
      body: (body || '').slice(0, 5000),
      category: category || 'general'
    }).select().single();
    if (error) throw error;
    return data;
  }

  async function getMyAdminMessages() {
    const c = client(); const u = user();
    if (!c || !u) return [];
    const { data } = await c.from('admin_messages').select('*').eq('sender_id', u.id).order('created_at', { ascending: false });
    return data || [];
  }

  async function getInstitutionsList() {
    const c = client();
    if (!c) return [];
    const { data } = await c.from('institutions').select('*').eq('is_active', true).order('name');
    return data || [];
  }

  async function unreadNotificationCount() {
    const c = client(); const u = user();
    if (!c || !u) return 0;
    const { count } = await c.from('notifications').select('*', { count: 'exact', head: true })
      .eq('user_id', u.id).eq('is_read', false);
    return count || 0;
  }

  // ---------- MESSAGES ----------
  async function getMyConversations() {
    const c = client(); const u = user();
    if (!c || !u) return [];
    const { data: memberships } = await c.from('conversation_members')
      .select('conversation_id, last_read_at, conversation:conversations(*)')
      .eq('user_id', u.id);
    const result = [];
    for (const row of (memberships || [])) {
      const conv = row.conversation;
      if (!conv) continue;
      const { data: members } = await c.from('conversation_members')
        .select(`user:profiles!user_id (id, full_name, avatar_url, last_seen, last_seen_at, is_online)`)
        .eq('conversation_id', conv.id);
      const others = (members || []).map(m => m.user).filter(u2 => u2 && u2.id !== u.id);
      // last message preview
      const { data: lastMsgs } = await c.from('messages')
        .select('id, content, sender_id, created_at, is_deleted')
        .eq('conversation_id', conv.id)
        .order('created_at', { ascending: false })
        .limit(1);
      const last = (lastMsgs && lastMsgs[0]) || null;
      // unread from others after last_read_at
      let unread = 0;
      try {
        let q = c.from('messages').select('*', { count: 'exact', head: true })
          .eq('conversation_id', conv.id)
          .neq('sender_id', u.id);
        if (row.last_read_at) q = q.gt('created_at', row.last_read_at);
        const { count } = await q;
        unread = count || 0;
      } catch (e) { unread = 0; }
      result.push({
        ...conv,
        members: members || [],
        other: others[0] || null,
        last_message: last && !last.is_deleted ? (last.content || 'Attachment') : (last ? 'Message deleted' : ''),
        last_message_at: last ? last.created_at : conv.updated_at || conv.created_at,
        unread_count: unread,
        last_read_at: row.last_read_at
      });
    }
    result.sort(function (a, b) {
      const ta = new Date(a.last_message_at || 0).getTime();
      const tb = new Date(b.last_message_at || 0).getTime();
      return tb - ta;
    });
    return result;
  }

  async function getMessages(conversationId) {
    const c = client();
    if (!c) return [];
    const { data } = await c.from('messages')
      .select(`*, sender:profiles!sender_id (id, full_name, avatar_url)`)
      .eq('conversation_id', conversationId).order('created_at', { ascending: true });
    return (data || []).filter(m => m && m.is_deleted !== true);
  }

  async function sendMessage(conversationId, content, attachment = null) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    // Enforce block: cannot message users you blocked or who blocked you
    try {
      const { data: members } = await c.from('conversation_members')
        .select('user_id').eq('conversation_id', conversationId);
      for (const m of (members || [])) {
        if (m.user_id === u.id) continue;
        if (await isBlockedEitherWay(m.user_id)) {
          throw new Error('You cannot message this user. Unblock them first to continue.');
        }
      }
    } catch (e) {
      if (e && /cannot message|Unblock/i.test(e.message)) throw e;
    }
    const body = (content || '').trim();
    if (!body && !attachment?.url) throw new Error('Message cannot be empty');
    const row = {
      conversation_id: conversationId,
      sender_id: u.id,
      content: body || (attachment ? ' ' : '')
    };
    if (attachment?.url) {
      row.attachment_url = attachment.url;
      row.attachment_type = attachment.type || 'other';
    }
    let { data, error } = await c.from('messages').insert(row)
      .select(`*, sender:profiles!sender_id (id, full_name, avatar_url)`).single();
    if (error && /attachment/i.test(error.message)) {
      // Pre-v7 schema fallback
      ({ data, error } = await c.from('messages').insert({
        conversation_id: conversationId, sender_id: u.id, content: body
      }).select(`*, sender:profiles!sender_id (id, full_name, avatar_url)`).single());
    }
    if (error) throw error;
    // Notify other members (best-effort)
    try {
      const { data: members } = await c.from('conversation_members')
        .select('user_id').eq('conversation_id', conversationId);
      for (const m of (members || [])) {
        if (m.user_id === u.id) continue;
        await createNotification({
          userId: m.user_id,
          actorId: u.id,
          type: 'message',
          title: 'New message',
          body: (u.fullName || 'Someone') + ': ' + (body || 'Sent an attachment').slice(0, 80),
          link: 'messages.html'
        });
      }
    } catch (e) {}
    return data;
  }

  async function editMessage(messageId, content) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const body = (content || '').trim();
    if (!body) throw new Error('Message cannot be empty');
    const { data, error } = await c.from('messages').update({
      content: body,
      edited_at: new Date().toISOString()
    }).eq('id', messageId).eq('sender_id', u.id).select().single();
    if (error) throw error;
    return data;
  }

  async function deleteMessage(messageId) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const { error } = await c.from('messages').update({ is_deleted: true, content: '' })
      .eq('id', messageId).eq('sender_id', u.id);
    if (error) {
      const { error: e2 } = await c.from('messages').delete().eq('id', messageId).eq('sender_id', u.id);
      if (e2) throw e2;
    }
    return true;
  }

  async function markConversationRead(conversationId) {
    const c = client(); const u = user();
    if (!c || !u) return;
    await c.from('conversation_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId).eq('user_id', u.id);
  }

  async function uploadMessageAttachment(file, { onProgress } = {}) {
    await assertUploadAllowed('chat');
    requireActive();
    if (!file) throw new Error('No file selected.');
    const mime = inferMimeType(file, '');
    const isImage = ALLOWED_IMAGE_MIMES.has(mime);
    const isVideo = ALLOWED_VIDEO_MIMES.has(mime);
    const isDoc = ALLOWED_DOC_MIMES.has(mime);
    if (!isImage && !isVideo && !isDoc) {
      throw new Error('Supported attachments: images, videos (MP4/MOV/WebM), PDFs, and Office/text documents.');
    }
    const maxBytes = isVideo ? MAX_VIDEO_BYTES : isImage ? MAX_IMAGE_BYTES : MAX_DOC_BYTES;
    if (file.size > maxBytes) {
      throw new Error('File must be under ' + Math.round(maxBytes / (1024 * 1024)) + ' MB.');
    }
    // Align with Android StorageUploadHelper bucket: chat-attachments
    const url = await uploadFileToCloud(file, {
      folder: 'chat-attachments',
      contentType: mime,
      onProgress
    });
    return { url, type: isVideo ? 'video' : (isImage ? 'image' : 'document'), name: file.name, mime, size: file.size };
  }

  
  async function startDirectConversation(otherUserId) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    if (!otherUserId || otherUserId === u.id) throw new Error('Invalid participant');
    if (await isBlockedEitherWay(otherUserId)) {
      throw new Error('You cannot message this user. Unblock them first to continue.');
    }

    // Prefer secure RPC when available (schema-v5)
    const { data: rpcId, error: rpcErr } = await c.rpc('start_direct_conversation', { other_user: otherUserId });
    if (!rpcErr && rpcId) {
      return { id: rpcId };
    }

    // Fallback for environments without the RPC yet
    const mine = await getMyConversations();
    const existing = mine.find(cv => !cv.is_group && cv.other?.id === otherUserId);
    if (existing) return existing;

    const { data: conv, error } = await c.from('conversations').insert({ is_group: false }).select().single();
    if (error) throw error;
    // Insert self first so membership policy (post-v5) allows adding the peer
    await c.from('conversation_members').insert({ conversation_id: conv.id, user_id: u.id });
    const { error: peerErr } = await c.from('conversation_members').insert({ conversation_id: conv.id, user_id: otherUserId });
    if (peerErr) {
      // If peer insert fails under tight RLS, still return conversation (self is member)
      console.warn('peer membership insert:', peerErr.message);
    }
    return conv;
  }

  // ---------- MARKETPLACE ----------
  async function getListings({ visibility, status = 'available', category = null, search = null } = {}) {
    const c = client(); const u = user();
    if (!c) return [];
    let q = c.from('marketplace_listings')
      .select(`*, seller:profiles!seller_id (id, full_name, avatar_url, institution)`)
      .order('created_at', { ascending: false });
    if (status && status !== 'all') q = q.eq('status', status);
    if (category && category !== 'all') q = q.eq('category', category);
    if (search && String(search).trim()) {
      const s = String(search).trim().replace(/[,()]/g, ' ');
      q = q.or(`title.ilike.%${s}%,description.ilike.%${s}%`);
    }
    if (u?.educationLevel) q = q.or(`education_level.eq.${u.educationLevel},education_level.is.null`);
    if (visibility === 'institution' && u?.institution) {
      q = q.or(`visibility.eq.public,and(visibility.eq.institution,institution.eq.${u.institution})`);
    }
    const { data } = await q;
    return data || [];
  }

  async function uploadListingImage(file, { onProgress } = {}) {
    await assertUploadAllowed('post');
    requireActive();
    if (!file) throw new Error('No image selected.');
    const mime = inferMimeType(file, '');
    if (!ALLOWED_IMAGE_MIMES.has(mime)) {
      throw new Error('Please choose a JPEG, PNG, WebP, GIF, or HEIC photo.');
    }
    if (file.size > MAX_IMAGE_BYTES) throw new Error('Image must be under 10 MB.');
    return uploadFileToCloud(file, { folder: 'marketplace-images', contentType: mime, onProgress });
  }

  async function createListing(listing) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    if (!(await isFeatureEnabled('marketplace', true))) {
      throw new Error('Marketplace is temporarily disabled by the platform admin');
    }
    if (!(await isFeatureEnabled('allow_create_listing', true))) {
      throw new Error('Creating listings is temporarily disabled by the platform admin');
    }
    const row = {
      seller_id: u.id,
      title: listing.title,
      description: listing.description,
      category: listing.category || 'other',
      price: listing.price || 0,
      listing_type: listing.listing_type || 'sale',
      condition: listing.condition || 'good',
      institution: u.institution,
      education_level: u.educationLevel,
      visibility: listing.visibility || 'institution',
      programme: listing.programme || u.programme || null,
      status: 'available'
    };
    if (listing.image_url) row.image_url = listing.image_url;
    const { data, error } = await c.from('marketplace_listings').insert(row).select().single();
    if (error) throw error;
    return data;
  }

  async function updateListingStatus(id, status) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    const { error } = await c.from('marketplace_listings').update({ status }).eq('id', id).eq('seller_id', u.id);
    if (error) throw error;
    return true;
  }

  // ---------- RESOURCES ----------
  async function getResources({ groupId = null, subject = null, search = null, resourceType = null } = {}) {
    const c = client(); const u = user();
    if (!c) return [];
    let q = c.from('resources')
      .select(`*, uploader:profiles!uploader_id (full_name, avatar_url)`)
      .order('created_at', { ascending: false }).limit(80);
    if (groupId) q = q.eq('group_id', groupId);
    else if (u?.educationLevel) q = q.or(`education_level.eq.${u.educationLevel},education_level.is.null,visibility.eq.public`);
    if (subject) q = q.ilike('subject', `%${subject}%`);
    if (resourceType && resourceType !== 'all') q = q.eq('resource_type', resourceType);
    if (search) q = q.or(`title.ilike.%${search}%,description.ilike.%${search}%`);
    let { data, error } = await q;
    if (error && resourceType && resourceType !== 'all') {
      // Fallback if resource_type column isn't present in an older deployment
      let q2 = c.from('resources')
        .select(`*, uploader:profiles!uploader_id (full_name, avatar_url)`)
        .order('created_at', { ascending: false }).limit(80);
      if (groupId) q2 = q2.eq('group_id', groupId);
      if (search) q2 = q2.or(`title.ilike.%${search}%,description.ilike.%${search}%`);
      const res2 = await q2;
      data = (res2.data || []).filter(r => !r.resource_type || String(r.resource_type).toLowerCase() === String(resourceType).toLowerCase());
      error = res2.error;
    }
    if (error) { console.error(error); return []; }
    return data || [];
  }

  async function createResource(meta) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    if (!(await isFeatureEnabled('resources', true))) {
      throw new Error('Study Hub is temporarily disabled by the platform admin');
    }
    if (!meta.title || !String(meta.title).trim()) throw new Error('Title required');
    const row = {
      uploader_id: u.id,
      title: String(meta.title).trim(),
      description: meta.description || '',
      subject: meta.subject || '',
      institution: u.institution,
      education_level: u.educationLevel,
      visibility: meta.visibility || 'institution',
      programme: meta.programme || u.programme || null,
      file_url: meta.file_url || null,
      file_type: meta.file_type || meta.mime_type || null,
      group_id: meta.groupId || null
    };
    if (meta.resource_type) row.resource_type = meta.resource_type;
    if (meta.file_size) row.file_size = meta.file_size;
    if (meta.mime_type) row.mime_type = meta.mime_type;
    const { data, error } = await c.from('resources').insert(row).select().single();
    if (error) throw error;
    return data;
  }

  async function uploadResourceFile(file, { onProgress } = {}) {
    await assertUploadAllowed('resource');
    requireActive();
    if (!file) throw new Error('No file selected.');
    const mime = inferMimeType(file, '');
    const isImage = ALLOWED_IMAGE_MIMES.has(mime);
    const isDoc = ALLOWED_DOC_MIMES.has(mime);
    if (!isImage && !isDoc) {
      throw new Error('Unsupported file type. Upload PDF, Word, Excel, PowerPoint, CSV, TXT, RTF, or an image.');
    }
    const maxBytes = isImage ? MAX_IMAGE_BYTES : MAX_DOC_BYTES;
    if (file.size > maxBytes) {
      throw new Error('File must be under ' + Math.round(maxBytes / (1024 * 1024)) + ' MB.');
    }
    // Align with Android StorageUploadHelper bucket: study-resources
    const url = await uploadFileToCloud(file, {
      folder: 'study-resources',
      contentType: mime,
      onProgress
    });
    return { url, mime, size: file.size, name: file.name };
  }

  async function toggleResourceBookmark(resourceId) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const { data: existing } = await c.from('resource_bookmarks').select('resource_id')
      .eq('resource_id', resourceId).eq('user_id', u.id).maybeSingle();
    if (existing) {
      await c.from('resource_bookmarks').delete().eq('resource_id', resourceId).eq('user_id', u.id);
      return false;
    }
    const { error } = await c.from('resource_bookmarks').insert({ resource_id: resourceId, user_id: u.id });
    if (error) throw error;
    return true;
  }

  async function getResourceBookmarkIds() {
    const c = client(); const u = user();
    if (!c || !u) return {};
    try {
      const { data, error } = await c.from('resource_bookmarks').select('resource_id').eq('user_id', u.id);
      if (error || !Array.isArray(data)) return {};
      const map = {};
      data.forEach(r => { if (r && r.resource_id) map[r.resource_id] = true; });
      return map;
    } catch (e) {
      return {};
    }
  }

  async function deleteResource(resourceId) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const { error } = await c.from('resources').delete().eq('id', resourceId).eq('uploader_id', u.id);
    if (error) throw error;
    return true;
  }

  // ---------- TASKS ----------
  function normalizeTaskPriority(p) {
    const s = String(p || 'medium').toLowerCase();
    if (s === 'normal') return 'medium';
    if (s === 'high' || s === 'low' || s === 'medium') return s;
    return 'medium';
  }

  async function getTasks() {
    const c = client(); const u = user();
    if (!c || !u) return [];
    const { data } = await c.from('tasks').select('*').eq('user_id', u.id).order('due_date', { ascending: true });
    return (data || []).map(t => Object.assign({}, t, { priority: normalizeTaskPriority(t.priority) }));
  }

  async function createTask(title, dueDate, priority = 'medium', notes = '', category = 'general') {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    if (!title || !String(title).trim()) throw new Error('Task title required');
    const row = {
      user_id: u.id,
      title: String(title).trim(),
      due_date: dueDate || null,
      priority: normalizeTaskPriority(priority)
    };
    if (notes) row.notes = notes;
    if (category) row.category = category;
    const { data, error } = await c.from('tasks').insert(row).select().single();
    if (error) throw error;
    return Object.assign({}, data, { priority: normalizeTaskPriority(data.priority) });
  }

  async function toggleTask(id, completed) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    await c.from('tasks').update({ completed: !!completed }).eq('id', id).eq('user_id', u.id);
    return true;
  }

  async function deleteTask(id) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    await c.from('tasks').delete().eq('id', id).eq('user_id', u.id);
    return true;
  }

  // ---------- OPPORTUNITIES ----------
  async function getOpportunities({ category = null } = {}) {
    const c = client(); const u = user();
    if (!c) return [];
    let q = c.from('opportunities').select('*').order('deadline', { ascending: true });
    if (u?.educationLevel) q = q.or(`education_level.eq.${u.educationLevel},education_level.is.null,visibility.eq.public`);
    if (category) q = q.eq('category', category);
    const { data } = await q;
    return (data || [])
      .filter(o => o && o.is_active !== false)
      .map(o => {
        const resolvedLink = o.link || o.application_url || o.link_url || null;
        return Object.assign({}, o, {
          link: resolvedLink,
          link_url: resolvedLink,
          category: o.category || o.type || 'other'
        });
      });
  }

  // ---------- PROMOTED BANNERS (synced with Android) ----------
  async function getPromotedBanners(placement = null, educationLevel = null) {
    const c = client(); const u = user();
    if (!c) return [];
    try {
      const { data, error } = await c.from('promoted_banners')
        .select('*')
        .eq('is_active', true)
        .order('priority', { ascending: true })
        .order('created_at', { ascending: false });
      if (error || !Array.isArray(data)) return [];
      const level = normalizeEducationLevel(educationLevel || (u && u.educationLevel));
      return data.filter(b => {
        if (!b || b.is_active === false) return false;
        if (placement && b.target_placement && b.target_placement !== 'all' && b.target_placement !== placement) return false;
        const target = b.target_education_level ? String(b.target_education_level).toLowerCase() : 'all';
        if (target && target !== 'all' && level && normalizeEducationLevel(target) !== level) return false;
        return true;
      });
    } catch (e) {
      return [];
    }
  }

  // ---------- AI QUOTA (synced with control plane /api/ai/quota) ----------
  async function getAiQuota() {
    const c = client();
    const conf = cfg();
    const base = String(conf.API_BASE_URL || '').replace(/\/$/, '');
    if (!c || !base || base.indexOf('YOUR_BACKEND') >= 0) return null;
    try {
      const { data: sess } = await c.auth.getSession();
      const token = sess && sess.session && sess.session.access_token;
      if (!token) return null;
      const res = await fetch(base + '/ai/quota', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token }
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) {
      return null;
    }
  }

  async function toggleSaveOpportunity(opportunityId) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const { data: existing } = await c.from('saved_opportunities').select('opportunity_id')
      .eq('opportunity_id', opportunityId).eq('user_id', u.id).maybeSingle();
    if (existing) {
      await c.from('saved_opportunities').delete().eq('opportunity_id', opportunityId).eq('user_id', u.id);
      return false;
    }
    const { error } = await c.from('saved_opportunities').insert({ opportunity_id: opportunityId, user_id: u.id });
    if (error) throw error;
    return true;
  }

  async function getSavedOpportunityIds() {
    const c = client(); const u = user();
    if (!c || !u) return {};
    const { data } = await c.from('saved_opportunities').select('opportunity_id').eq('user_id', u.id);
    const map = {};
    (data || []).forEach(r => { map[r.opportunity_id] = true; });
    return map;
  }

  async function submitReport({ targetType, targetId, reason, details }) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    const { data, error } = await c.from('reports').insert({
      reporter_id: u.id,
      target_type: targetType,
      target_id: String(targetId),
      reason,
      details: details || null
    }).select().single();
    if (error) throw error;
    return data;
  }

  let _flagCache = null;
  let _flagCacheAt = 0;

  /**
   * Map admin live control plane (app_config) → web feature flag keys.
   * Keys match Android AppConfigDto + control-plane mirror into feature_flags.
   */
  function mapAppConfigToFlags(appCfg, target) {
    if (!appCfg || typeof appCfg !== 'object') return target;
    const allowUp = appCfg.allow_uploads !== false;
    target.marketplace = appCfg.feature_marketplace !== false;
    target.messaging = appCfg.feature_messaging !== false;
    target.planner = appCfg.feature_planner !== false;
    target.aiTutor = appCfg.feature_ai_tutor !== false;
    target.opportunities = appCfg.feature_opportunities !== false;
    target.resources = appCfg.feature_study_hub !== false;
    target.communities = appCfg.feature_communities !== false;
    target.friends = appCfg.feature_communities !== false; // connections live under social/communities track
    target.uploads_posts = allowUp && appCfg.allow_post_image_uploads !== false;
    target.uploads_chat = allowUp && appCfg.allow_chat_attachments !== false;
    target.uploads_resources = allowUp && appCfg.allow_study_hub_uploads !== false;
    target.uploads_avatar = allowUp;
    target.group_avatars = allowUp;
    target.opportunity_user_posts = appCfg.allow_post_opportunity !== false;
    target.notifications = appCfg.show_notifications_tab !== false;
    target.notif_messages = appCfg.allow_in_app_notifications !== false;
    target.notif_groups = appCfg.allow_in_app_notifications !== false;
    target.notif_social = appCfg.allow_in_app_notifications !== false;
    target.notif_admin = appCfg.allow_in_app_notifications !== false;
    target.maintenance_mode = !!appCfg.maintenance_mode;
    target.maintenance_message = appCfg.maintenance_message || '';
    target.global_announcement_enabled = !!appCfg.global_announcement_enabled;
    target.global_announcement_title = appCfg.global_announcement_title || '';
    target.global_announcement_body = appCfg.global_announcement_body || '';
    target.global_announcement_cta_url = appCfg.global_announcement_cta_url || '';
    target.allow_create_post = appCfg.allow_create_post !== false;
    target.allow_create_listing = appCfg.allow_create_listing !== false;
    target.allow_create_community = appCfg.allow_create_community !== false;
    target.allow_comments = appCfg.allow_comments !== false;
    target.allow_registration = appCfg.allow_registration !== false;
    target.allow_push_notifications = appCfg.allow_push_notifications !== false;
    target._appConfig = appCfg;
    return target;
  }

  async function fetchLiveConfigFromControlPlane() {
    try {
      const c = cfg();
      const base = (c.CONTROL_PLANE_URL || c.API_BASE_URL || '').replace(/\/api\/?$/, '').replace(/\/$/, '');
      if (!base || base.includes('YOUR_')) return null;
      const res = await fetch(base + '/api/live-config', { method: 'GET' });
      if (!res.ok) return null;
      const json = await res.json();
      return json && json.config ? json.config : null;
    } catch (e) {
      return null;
    }
  }

  async function getFeatureFlags(force = false) {
    const now = Date.now();
    if (!force && _flagCache && (now - _flagCacheAt) < 30000) return _flagCache;
    const c = client();
    const defaults = Object.assign({}, (cfg().FEATURES || {}));
    const map = Object.assign({}, defaults);

    // 1) Legacy feature_flags table (may be mirrored from app_config by admin API)
    if (c) {
      try {
        const { data, error } = await c.from('feature_flags').select('key, enabled');
        if (!error && Array.isArray(data)) {
          data.forEach(function (f) {
            if (f && f.key != null) map[f.key] = !!f.enabled;
          });
        }
      } catch (e) {
        console.warn('getFeatureFlags feature_flags:', e && e.message);
      }
      // 2) Primary: app_config (same row admin dashboard edits)
      try {
        const { data: appCfg, error } = await c.from('app_config').select('*').eq('id', 'global').maybeSingle();
        if (!error && appCfg) mapAppConfigToFlags(appCfg, map);
      } catch (e2) {
        console.warn('getFeatureFlags app_config:', e2 && e2.message);
      }
    }

    // 3) Control plane HTTP (works even if RLS blocks app_config for anon)
    try {
      const remote = await fetchLiveConfigFromControlPlane();
      if (remote) mapAppConfigToFlags(remote, map);
    } catch (e3) {}

    _flagCache = map;
    _flagCacheAt = now;
    return map;
  }

  async function isFeatureEnabled(key, fallback = true) {
    const flags = await getFeatureFlags();
    if (flags[key] === undefined) return fallback;
    return !!flags[key];
  }

  async function assertUploadAllowed(kind) {
    const keyMap = {
      post: 'uploads_posts',
      chat: 'uploads_chat',
      resource: 'uploads_resources',
      avatar: 'uploads_avatar'
    };
    const key = keyMap[kind] || kind;
    const ok = await isFeatureEnabled(key, true);
    if (!ok) throw new Error('Uploads are temporarily disabled by the platform admin');
  }

  async function deletePost(postId) {
    return softDeletePost(postId);
  }

  async function deleteComment(commentId) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    const { error } = await c.from('post_comments').delete().eq('id', commentId).eq('author_id', u.id);
    if (error) throw error;
    return true;
  }

  async function requestProfileChange(fieldOrPayload, newValue, extraReason) {
    const c = client(); const u = user();
    if (!c || !u) throw new Error('Not authenticated');
    let payload;
    if (fieldOrPayload && typeof fieldOrPayload === 'object') {
      payload = {
        user_id: u.id,
        request_type: fieldOrPayload.request_type || 'institution_change',
        current_institution: fieldOrPayload.current_institution || u.institution || null,
        current_education_level: fieldOrPayload.current_education_level || u.educationLevel || null,
        requested_institution: fieldOrPayload.requested_institution || null,
        requested_education_level: fieldOrPayload.requested_education_level || null,
        requested_domain_code: fieldOrPayload.requested_domain_code || null,
        reason: fieldOrPayload.reason || '',
        status: 'pending'
      };
    } else {
      const f = String(fieldOrPayload || 'institution');
      const val = String(newValue || '').trim();
      const isLevel = f === 'education_level' || f === 'educationLevel';
      payload = {
        user_id: u.id,
        request_type: isLevel ? 'education_level_change' : 'institution_change',
        current_institution: u.institution || null,
        current_education_level: u.educationLevel || null,
        requested_institution: isLevel ? null : val,
        requested_education_level: isLevel ? val : null,
        requested_domain_code: null,
        reason: extraReason || ('Requested via web: ' + f + ' → ' + val),
        status: 'pending'
      };
    }
    let { error } = await c.from('profile_change_requests').insert(payload);
    if (error && /request_type|requested_institution|column/i.test(error.message || '')) {
      // Fallback to legacy schema (field, old_value, new_value)
      const field = typeof fieldOrPayload === 'string'
        ? fieldOrPayload
        : (payload.requested_education_level ? 'education_level' : 'institution');
      const val = typeof fieldOrPayload === 'string'
        ? String(newValue || '').trim()
        : (payload.requested_education_level || payload.requested_institution || '');
      const oldVal = u[field] || u.educationLevel || u.institution || '';
      const res2 = await c.from('profile_change_requests').insert({
        user_id: u.id, field, old_value: String(oldVal), new_value: String(val), status: 'pending'
      });
      error = res2.error;
    }
    if (error) throw error;
    return true;
  }

  async function getMyChangeRequests() {
    const c = client(); const u = user();
    if (!c || !u) return [];
    const { data, error } = await c.from('profile_change_requests')
      .select('*')
      .eq('user_id', u.id)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) return [];
    return data || [];
  }

  // ---------- SINGLE POST (shared link preview) ----------
  async function getPostById(postId) {
    const c = client();
    if (!c || !postId) return null;
    const { data, error } = await c.from('posts').select(`
      id, content, post_type, visibility, likes_count, comments_count, created_at,
      institution, education_level, programme, group_id, image_url, link_url, edited_at, is_deleted,
      author:profiles!author_id (id, full_name, avatar_url, institution, programme, education_level, is_verified, email_verified, institution_verified)
    `).eq('id', postId).maybeSingle();
    if (error || !data || data.is_deleted) return null;
    return data;
  }

  // ---------- GROUP AVATAR / INVITES / POLLS ----------
  async function uploadGroupAvatar(groupId, file, { onProgress } = {}) {
    const c = client();
    requireActive();
    if (!c) throw new Error('Not authenticated');
    if (!(await isFeatureEnabled('group_avatars'))) throw new Error('Group avatars are disabled by admin');
    if (!file) throw new Error('No image selected.');
    const mime = inferMimeType(file, '');
    if (!ALLOWED_IMAGE_MIMES.has(mime)) {
      throw new Error('Please choose a JPEG, PNG, WebP, GIF, or HEIC photo.');
    }
    if (file.size > 5 * 1024 * 1024) throw new Error('Group photo must be under 5 MB.');
    const mem = await isGroupMember(groupId);
    if (!mem || (mem.role !== 'admin' && mem.role !== 'moderator')) throw new Error('Only group admins can set the photo');
    const publicUrl = await uploadFileToCloud(file, {
      folder: 'groups',
      groupId,
      contentType: mime,
      onProgress
    });
    const avatar_url = publicUrl + (publicUrl.includes('?') ? '&' : '?') + 't=' + Date.now();
    const { error } = await c.from('groups').update({ avatar_url }).eq('id', groupId);
    if (error) throw error;
    return avatar_url;
  }

  async function inviteFriendsToGroup(groupId, friendIds) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const mem = await isGroupMember(groupId);
    if (!mem) throw new Error('Join the group first');
    const ids = (friendIds || []).filter(Boolean);
    if (!ids.length) throw new Error('Select at least one friend');
    const rows = ids.map(id => ({
      group_id: groupId,
      inviter_id: u.id,
      invitee_id: id,
      status: 'pending'
    }));
    const { error } = await c.from('group_invitations').upsert(rows, { onConflict: 'group_id,invitee_id' });
    if (error) throw error;
    // Best-effort notifications
    for (const fid of ids) {
      try {
        await createNotification({
          userId: fid,
          type: 'group_invite',
          title: 'Group invitation',
          body: (u.fullName || 'A friend') + ' invited you to a group',
          link: 'communities.html#group:' + groupId,
          actorId: u.id
        });
      } catch (e) {}
    }
    return true;
  }

  async function getMyGroupInvitations() {
    const c = client();
    const u = user();
    if (!c || !u) return [];
    const { data } = await c.from('group_invitations')
      .select(`*, group:groups(id, name, description, avatar_url), inviter:profiles!inviter_id(id, full_name, avatar_url)`)
      .eq('invitee_id', u.id).eq('status', 'pending').order('created_at', { ascending: false });
    return data || [];
  }

  async function respondGroupInvitation(inviteId, accept) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const { data: inv, error } = await c.from('group_invitations').select('*').eq('id', inviteId).eq('invitee_id', u.id).single();
    if (error || !inv) throw new Error('Invitation not found');
    await c.from('group_invitations').update({ status: accept ? 'accepted' : 'declined' }).eq('id', inviteId);
    if (accept) {
      await c.from('group_members').upsert({ group_id: inv.group_id, user_id: u.id, role: 'member' }, { onConflict: 'group_id,user_id' });
    }
    return { groupId: inv.group_id, accepted: !!accept };
  }

  async function getGroupPolls(groupId) {
    const c = client();
    const u = user();
    if (!c || !groupId) return [];
    const { data: polls, error } = await c.from('group_polls')
      .select(`*, creator:profiles!created_by(full_name)`)
      .eq('group_id', groupId).order('created_at', { ascending: false }).limit(20);
    if (error) return [];
    const ids = (polls || []).map(p => p.id);
    let votes = [];
    if (ids.length) {
      const { data: v } = await c.from('group_poll_votes').select('*').in('poll_id', ids);
      votes = v || [];
    }
    return (polls || []).map(p => {
      const pv = votes.filter(v => v.poll_id === p.id);
      const counts = {};
      (p.options || []).forEach((_, i) => { counts[i] = 0; });
      pv.forEach(v => { counts[v.option_index] = (counts[v.option_index] || 0) + 1; });
      const mine = pv.find(v => v.user_id === u?.id);
      return Object.assign({}, p, { voteCounts: counts, totalVotes: pv.length, myVote: mine ? mine.option_index : null });
    });
  }

  async function createGroupPoll(groupId, question, options) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    if (!(await isFeatureEnabled('group_polls'))) throw new Error('Polls are disabled by admin');
    const mem = await isGroupMember(groupId);
    if (!mem) throw new Error('Members only');
    const opts = (options || []).map(o => String(o).trim()).filter(Boolean).slice(0, 6);
    if (!question || opts.length < 2) throw new Error('Question and at least 2 options required');
    const { data, error } = await c.from('group_polls').insert({
      group_id: groupId,
      created_by: u.id,
      question: String(question).trim(),
      options: opts
    }).select().single();
    if (error) throw error;
    return data;
  }

  async function voteGroupPoll(pollId, optionIndex) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    const idx = parseInt(optionIndex, 10);
    if (isNaN(idx) || idx < 0) throw new Error('Invalid option');
    const { data: poll } = await c.from('group_polls').select('*').eq('id', pollId).single();
    if (!poll || poll.is_closed) throw new Error('Poll closed or missing');
    const { error } = await c.from('group_poll_votes').upsert({
      poll_id: pollId,
      user_id: u.id,
      option_index: idx
    }, { onConflict: 'poll_id,user_id' });
    if (error) throw error;
    return true;
  }

  async function createOpportunity(opp) {
    const c = client();
    const u = requireActive();
    if (!c) throw new Error('Not authenticated');
    if (!(await isFeatureEnabled('opportunity_user_posts'))) throw new Error('Student opportunity posts are disabled by admin');
    if (!opp.title || !String(opp.title).trim()) throw new Error('Title required');
    // Schema column is `link` (not link_url)
    const row = {
      title: String(opp.title).trim(),
      description: opp.description || '',
      category: opp.category || 'other',
      link: opp.link_url || opp.link || null,
      deadline: opp.deadline || null,
      institution: u.institution,
      education_level: u.educationLevel,
      visibility: 'public',
      created_by: u.id,
      is_active: true
    };
    const { data, error } = await c.from('opportunities').insert(row).select().single();
    if (error) throw error;
    return data;
  }

  return {
    submitReport, getFeatureFlags, isFeatureEnabled, assertUploadAllowed, deletePost, adminDeletePost, deleteComment, requestProfileChange, getMyChangeRequests, markNotificationRead,
    normalizeEducationLevel, viewerEducationLevel, getPosts, getPostById, createPost, toggleLike, hasLiked, getMyReactionMap, addComment, getComments,
    toggleBookmark, getMyBookmarks, isBookmarked, getBookmarkMap, sharePost,
    updatePost, softDeletePost, uploadPostImage, uploadPostVideo, uploadPostMedia, uploadFileToCloud,
    inferMimeType, isVideoFile, isImageFile, isVideoMediaUrl, formatFileSize, normalizeExternalUrl,
    searchStudents, searchPosts, getPublicProfile,
    getGroups, getGroup, getGroupMembers, createGroup, joinGroup, leaveGroup, myGroups,
    isGroupMember, approveJoinRequest, getJoinRequests, removeMember,
    uploadGroupAvatar, inviteFriendsToGroup, getMyGroupInvitations, respondGroupInvitation,
    setMemberRole, updateGroupInfo,
    getGroupPolls, createGroupPoll, voteGroupPoll,
    sendFriendRequest, respondFriendRequest, getFriendRequests, getFriends, getFriendshipStatus, blockUser, unblockUser, isBlockedEitherWay, getBlockedUsers,
    createNotification, getNotifications, markNotificationsRead, unreadNotificationCount, unreadMessageCount,
    sendAdminMessage, getMyAdminMessages, getInstitutionsList,
    getMyConversations, getMessages, sendMessage, editMessage, deleteMessage, markConversationRead,
    uploadMessageAttachment, startDirectConversation,
    getListings, createListing, uploadListingImage, updateListingStatus,
    getResources, createResource, uploadResourceFile, toggleResourceBookmark, getResourceBookmarkIds, deleteResource,
    getTasks, createTask, toggleTask, deleteTask, normalizeTaskPriority,
    getOpportunities, createOpportunity, toggleSaveOpportunity, getSavedOpportunityIds,
    getPromotedBanners, getAiQuota
  };
})();
window.StudeCoDB = StudeCoDB;

/**
 * Stude-Co Platform Admin Dashboard
 * Accepts roles synced with the control plane: admin, superadmin, platform_admin
 */
(async function () {
  const cfg = window.StudeCoConfig || {};
  let user = StudeCoAuth.getCurrentUser();

  if (!user && StudeCoAuth.hasRealKeys()) {
    user = await StudeCoAuth.restoreSession();
  }

  function client() { return StudeCoAuth.getClient(); }

  async function ensureAdmin() {
    if (!user) {
      document.getElementById('gate').style.display = 'flex';
      return false;
    }
    const c = client();
    if (!c) {
      document.getElementById('gate').style.display = 'flex';
      document.getElementById('gateErr').style.display = 'block';
      document.getElementById('gateErr').textContent = 'Configure Supabase keys first.';
      return false;
    }
    const { data: profile } = await c.from('profiles').select('role, full_name, email, is_suspended').eq('id', user.id).single();
    const roleLower = String((profile && profile.role) || '').toLowerCase();
    const isAdminRole = roleLower === 'admin' || roleLower === 'superadmin' || roleLower === 'platform_admin';
    if (!profile || !isAdminRole) {
      document.getElementById('gate').style.display = 'flex';
      document.getElementById('gateErr').style.display = 'block';
      document.getElementById('gateErr').textContent = 'This account does not have admin permissions. Sign in with an admin or superadmin account (or manage via studeco-app.vercel.app).';
      return false;
    }
    if (profile.is_suspended) {
      document.getElementById('gate').style.display = 'flex';
      document.getElementById('gateErr').style.display = 'block';
      document.getElementById('gateErr').textContent = 'Account suspended.';
      return false;
    }
    document.getElementById('adminApp').style.display = 'flex';
    document.getElementById('adminWho').textContent = profile.full_name || profile.email;
    return true;
  }

  if (!(await ensureAdmin())) return;

  async function audit(action, targetType, targetId, meta) {
    const c = client();
    // Primary: control-plane admin_audit_logs schema
    const { error } = await c.from('admin_audit_logs').insert({
      admin_id: user.id,
      admin_email: user.email || null,
      action,
      target_type: targetType,
      target_id: targetId != null ? String(targetId) : null,
      details: meta || {}
    });
    if (error) {
      // Fallback to legacy admin_audit table
      try {
        await c.from('admin_audit').insert({
          admin_id: user.id, action, target_type: targetType, target_id: targetId, meta: meta || {}
        });
      } catch (e2) {}
    }
  }

  function toast(msg, type) {
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2800);
  }

  const body = document.getElementById('adminBody');
  const title = document.getElementById('adminTitle');

  async function renderOverview() {
    title.textContent = 'Overview';
    body.innerHTML = '<p>Loading metrics…</p>';
    const c = client();
    const [
      { count: users },
      { count: posts },
      { count: reports },
      { count: groups },
      { count: listings },
      { count: suspended }
    ] = await Promise.all([
      c.from('profiles').select('*', { count: 'exact', head: true }),
      c.from('posts').select('*', { count: 'exact', head: true }),
      c.from('reports').select('*', { count: 'exact', head: true }).eq('status', 'open'),
      c.from('groups').select('*', { count: 'exact', head: true }),
      c.from('marketplace_listings').select('*', { count: 'exact', head: true }).eq('status', 'available'),
      c.from('profiles').select('*', { count: 'exact', head: true }).eq('is_suspended', true)
    ]);

    const { data: recentUsers } = await c.from('profiles').select('full_name, email, institution, education_level, created_at').order('created_at', { ascending: false }).limit(8);

    body.innerHTML = `
      <div class="stat-grid">
        <div class="stat-card"><strong>${users || 0}</strong><span>Total users</span></div>
        <div class="stat-card"><strong>${posts || 0}</strong><span>Posts</span></div>
        <div class="stat-card"><strong>${groups || 0}</strong><span>Groups</span></div>
        <div class="stat-card"><strong>${listings || 0}</strong><span>Active listings</span></div>
        <div class="stat-card"><strong>${reports || 0}</strong><span>Open reports</span></div>
        <div class="stat-card"><strong>${suspended || 0}</strong><span>Suspended</span></div>
      </div>
      <div class="card">
        <h3 style="margin-bottom:1rem">Recent signups</h3>
        <table class="data-table"><thead><tr><th>Name</th><th>Email</th><th>Institution</th><th>Level</th><th>Joined</th></tr></thead>
        <tbody>${(recentUsers || []).map(u => `<tr>
          <td>${esc(u.full_name)}</td><td>${esc(u.email)}</td><td>${esc(u.institution)}</td>
          <td>${esc(u.education_level)}</td><td>${u.created_at ? new Date(u.created_at).toLocaleDateString() : ''}</td>
        </tr>`).join('') || '<tr><td colspan="5">No users yet</td></tr>'}</tbody></table>
      </div>`;
  }

  function esc(s) {
    if (!s) return '';
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  async function renderUsers() {
    title.textContent = 'Users';
    body.innerHTML = '<p>Loading users…</p>';
    const c = client();
    const { data: users } = await c.from('profiles')
      .select('id, full_name, email, institution, education_level, role, is_verified, is_suspended, is_minor, created_at, plan')
      .order('created_at', { ascending: false }).limit(100);

    body.innerHTML = `
      <div class="card" style="margin-bottom:1rem;padding:1rem;background:white;border:1px solid var(--border);border-radius:12px">
        <strong>Assign institution</strong>
        <p style="font-size:0.85rem;color:var(--text-muted);margin:0.35rem 0 0.75rem">Change a user's campus and mark verified.</p>
        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center">
          <input id="aiEmail" placeholder="User email" style="padding:0.45rem;border:1px solid var(--border);border-radius:6px;min-width:180px" />
          <input id="aiInst" placeholder="Institution id e.g. unima" style="padding:0.45rem;border:1px solid var(--border);border-radius:6px;min-width:160px" />
          <select id="aiLevel" style="padding:0.45rem;border:1px solid var(--border);border-radius:6px">
            <option value="">Keep level</option>
            <option value="university">University</option>
            <option value="secondary">Secondary</option>
          </select>
          <button type="button" class="btn btn-sm btn-primary" id="aiAssign">Assign</button>
        </div>
      </div>
      <div class="card" style="margin-bottom:1rem">
        <input id="userSearch" placeholder="Filter by name or email…" style="width:100%;max-width:320px;padding:0.6rem;border:1px solid var(--border);border-radius:8px">
      </div>
      <table class="data-table" id="usersTable">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Verified</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${(users || []).map(u => rowUser(u)).join('')}</tbody>
      </table>`;

    document.getElementById('userSearch').oninput = function () {
      const q = this.value.toLowerCase();
      document.querySelectorAll('#usersTable tbody tr').forEach(tr => {
        tr.style.display = tr.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    };
    bindUserActions();
    const aiBtn = document.getElementById('aiAssign');
    if (aiBtn) {
      aiBtn.onclick = async () => {
        const email = document.getElementById('aiEmail').value.trim();
        const inst = document.getElementById('aiInst').value.trim();
        const level = document.getElementById('aiLevel').value;
        if (!email || !inst) return toast('Email and institution id required', 'error');
        const { data: prof, error } = await c.from('profiles').select('id').eq('email', email).maybeSingle();
        if (error || !prof) return toast('User not found', 'error');
        const patch = { institution: inst, institution_verified: true, pending_institution: null, updated_at: new Date().toISOString() };
        if (level) patch.education_level = level;
        const { error: e2 } = await c.from('profiles').update(patch).eq('id', prof.id);
        if (e2) return toast(e2.message, 'error');
        await audit('assign_institution', 'profile', prof.id, { institution: inst, level });
        toast('Institution assigned', 'success');
        renderUsers();
      };
    }
  }

  function rowUser(u) {
    return `<tr data-id="${u.id}">
      <td>${esc(u.full_name)} ${u.is_minor ? '<span class="badge badge-soon">Minor</span>' : ''}<br><small style="color:var(--text-muted)">${esc(u.institution)} · ${esc(u.education_level)}</small></td>
      <td>${esc(u.email)}</td>
      <td>${esc(u.role || 'student')}</td>
      <td>${u.is_verified ? '✓' : '—'}</td>
      <td>${u.is_suspended ? '<span style="color:var(--danger)">Suspended</span>' : 'Active'}</td>
      <td style="white-space:nowrap">
        <button class="btn btn-sm btn-outline" data-act="verify" data-id="${u.id}">${u.is_verified ? 'Unverify' : 'Verify'}</button>
        <button class="btn btn-sm btn-outline" data-act="suspend" data-id="${u.id}">${u.is_suspended ? 'Unsuspend' : 'Suspend'}</button>
        ${!['admin', 'superadmin', 'platform_admin'].includes(String(u.role || '').toLowerCase()) ? `<button class="btn btn-sm btn-outline" data-act="makeadmin" data-id="${u.id}">Make admin</button>` : ''}
      </td>
    </tr>`;
  }

  function bindUserActions() {
    body.querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = async () => {
        const c = client();
        const id = btn.dataset.id;
        const act = btn.dataset.act;
        try {
          if (act === 'verify') {
            const { data } = await c.from('profiles').select('is_verified').eq('id', id).single();
            const { data: u2, error } = await c.from('profiles').update({ is_verified: !data.is_verified }).eq('id', id).select('id').maybeSingle();
            if (error) throw error;
            if (!u2) throw new Error('Update blocked — run schema-v15 and confirm platform_admin role');
            await audit('toggle_verify', 'user', id);
            try {
              await c.from('notifications').insert({
                user_id: id,
                actor_id: user.id,
                type: 'admin',
                title: data.is_verified ? 'Verification removed' : 'Account verified',
                body: data.is_verified
                  ? 'An admin removed your verified status.'
                  : 'An admin verified your student account.',
                link: 'profile.html'
              });
            } catch (ne) {}
            toast('Updated verification — user notified');
            renderUsers();
          } else if (act === 'suspend') {
            const { data } = await c.from('profiles').select('is_suspended').eq('id', id).single();
            const reason = data.is_suspended ? null : (prompt('Suspension reason:') || 'Policy violation');
            const { data: u2, error } = await c.from('profiles').update({
              is_suspended: !data.is_suspended,
              suspended_reason: data.is_suspended ? null : reason
            }).eq('id', id).select('id').maybeSingle();
            if (error) throw error;
            if (!u2) throw new Error('Update blocked — run schema-v15');
            await audit(data.is_suspended ? 'unsuspend' : 'suspend', 'user', id, { reason });
            try {
              await c.from('notifications').insert({
                user_id: id,
                actor_id: user.id,
                type: 'admin',
                title: data.is_suspended ? 'Account restored' : 'Account suspended',
                body: data.is_suspended
                  ? 'An admin restored your account access.'
                  : ('Your account was suspended. Reason: ' + (reason || 'Policy violation')),
                link: 'profile.html'
              });
            } catch (ne) {}
            toast(data.is_suspended ? 'User unsuspended' : 'User suspended — they will be signed out live');
            renderUsers();
          } else if (act === 'makeadmin') {
            if (!confirm('Grant admin role to this account?')) return;
            const { data: u2, error } = await c.from('profiles').update({ role: 'admin' }).eq('id', id).select('id').maybeSingle();
            if (error) throw error;
            if (!u2) throw new Error('Update blocked by RLS — manage role via control plane (studeco-app.vercel.app).');
            await audit('make_admin', 'user', id);
            toast('User is now admin');
            renderUsers();
          }
        } catch (e) {
          toast(e.message || 'Action failed', 'error');
        }
      };
    });
  }

  async function renderReports() {
    title.textContent = 'Reports';
    body.innerHTML = '<p>Loading reports…</p>';
    const c = client();
    const { data: reports } = await c.from('reports')
      .select(`*, reporter:profiles!reporter_id (full_name, email)`)
      .order('created_at', { ascending: false }).limit(50);

    body.innerHTML = `
      <table class="data-table">
        <thead><tr><th>When</th><th>Type</th><th>Reason</th><th>Reporter</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${(reports || []).map(r => `<tr>
          <td>${new Date(r.created_at).toLocaleString()}</td>
          <td>${esc(r.target_type)}<br><small>${esc(r.target_id).slice(0, 12)}…</small></td>
          <td>${esc(r.reason)}<br><small>${esc(r.details || '')}</small></td>
          <td>${esc(r.reporter?.full_name || '—')}</td>
          <td>${esc(r.status)}</td>
          <td>
            ${r.status === 'open' ? `
              <button class="btn btn-sm btn-primary" data-resolve="${r.id}" data-status="resolved">Resolve</button>
              <button class="btn btn-sm btn-outline" data-resolve="${r.id}" data-status="dismissed">Dismiss</button>
            ` : '—'}
          </td>
        </tr>`).join('') || '<tr><td colspan="6">No reports</td></tr>'}
        </tbody>
      </table>`;

    body.querySelectorAll('[data-resolve]').forEach(btn => {
      btn.onclick = async () => {
        const note = prompt('Resolution note (optional):') || '';
        await client().from('reports').update({
          status: btn.dataset.status,
          resolved_by: user.id,
          resolution_note: note,
          resolved_at: new Date().toISOString()
        }).eq('id', btn.dataset.resolve);
        await audit('resolve_report', 'report', btn.dataset.resolve, { status: btn.dataset.status });
        renderReports();
      };
    });
  }

  async function renderInstitutions() {
    title.textContent = 'Institutions';
    const c = client();
    const { data: list } = await c.from('institutions').select('*').order('name');
    body.innerHTML = `
      <div class="card" style="margin-bottom:1rem">
        <h3 style="margin-bottom:0.75rem">Add institution</h3>
        <div class="form-row">
          <div class="form-group"><label>ID (slug)</label><input id="iId" placeholder="e.g. unima"></div>
          <div class="form-group"><label>Name</label><input id="iName" placeholder="Full name"></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Type</label><select id="iType"><option value="university">University</option><option value="secondary">Secondary</option><option value="other">Other</option></select></div>
          <div class="form-group"><label>Country</label><input id="iCountry" value="MW"></div>
        </div>
        <button class="btn btn-primary btn-sm" id="addInst">Add</button>
      </div>
      <table class="data-table">
        <thead><tr><th>ID</th><th>Name</th><th>Type</th><th>Active</th><th>Actions</th></tr></thead>
        <tbody>${(list || []).map(i => `<tr>
          <td><code>${esc(i.id)}</code></td><td>${esc(i.name)}</td><td>${esc(i.type)}</td>
          <td>${i.is_active ? 'Yes' : 'No'}</td>
          <td><button class="btn btn-sm btn-outline" data-toggle-inst="${i.id}" data-active="${i.is_active}">${i.is_active ? 'Disable' : 'Enable'}</button></td>
        </tr>`).join('')}</tbody>
      </table>`;

    document.getElementById('addInst').onclick = async () => {
      const id = document.getElementById('iId').value.trim().toLowerCase().replace(/\s+/g, '_');
      const name = document.getElementById('iName').value.trim();
      if (!id || !name) return toast('ID and name required');
      const { error } = await c.from('institutions').insert({
        id, name, type: document.getElementById('iType').value, country: document.getElementById('iCountry').value
      });
      if (error) return toast(error.message);
      await audit('add_institution', 'institution', id);
      renderInstitutions();
    };
    body.querySelectorAll('[data-toggle-inst]').forEach(btn => {
      btn.onclick = async () => {
        await c.from('institutions').update({ is_active: btn.dataset.active !== 'true' }).eq('id', btn.dataset.toggleInst);
        await audit('toggle_institution', 'institution', btn.dataset.toggleInst);
        renderInstitutions();
      };
    });
  }

  /**
   * Platform & Feature Controls — writes app_config (same row Android + control plane use)
   * and mirrors into feature_flags so all clients stay in sync.
   */
  const APP_CONFIG_CONTROLS = [
    { field: 'feature_marketplace', flagKey: 'marketplace', label: 'Marketplace module', group: 'modules' },
    { field: 'feature_messaging', flagKey: 'messaging', label: 'Messaging module', group: 'modules' },
    { field: 'feature_planner', flagKey: 'planner', label: 'Planner module', group: 'modules' },
    { field: 'feature_ai_tutor', flagKey: 'aiTutor', label: 'AI Tutor module', group: 'modules' },
    { field: 'feature_opportunities', flagKey: 'opportunities', label: 'Opportunities module', group: 'modules' },
    { field: 'feature_study_hub', flagKey: 'resources', label: 'Study Hub module', group: 'modules' },
    { field: 'feature_communities', flagKey: 'communities', label: 'Communities module', group: 'modules' },
    { field: 'allow_uploads', flagKey: 'uploads_avatar', label: 'Allow all uploads (master)', group: 'uploads' },
    { field: 'allow_post_image_uploads', flagKey: 'uploads_posts', label: 'Post image uploads', group: 'uploads' },
    { field: 'allow_chat_attachments', flagKey: 'uploads_chat', label: 'Chat attachments', group: 'uploads' },
    { field: 'allow_study_hub_uploads', flagKey: 'uploads_resources', label: 'Study Hub file uploads', group: 'uploads' },
    { field: 'allow_create_post', flagKey: 'allow_create_post', label: 'Students can create posts', group: 'actions' },
    { field: 'allow_comments', flagKey: 'allow_comments', label: 'Students can comment', group: 'actions' },
    { field: 'allow_create_listing', flagKey: 'allow_create_listing', label: 'Students can create marketplace listings', group: 'actions' },
    { field: 'allow_create_community', flagKey: 'allow_create_community', label: 'Students can create communities', group: 'actions' },
    { field: 'allow_post_opportunity', flagKey: 'opportunity_user_posts', label: 'Students can post opportunities', group: 'actions' },
    { field: 'allow_registration', flagKey: 'allow_registration', label: 'New registrations open', group: 'actions' },
    { field: 'show_notifications_tab', flagKey: 'notifications', label: 'Notifications tab', group: 'notify' },
    { field: 'allow_in_app_notifications', flagKey: 'notif_social', label: 'In-app notifications', group: 'notify' },
    { field: 'allow_push_notifications', flagKey: 'notif_messages', label: 'Push notifications', group: 'notify' },
    { field: 'maintenance_mode', flagKey: 'maintenance_mode', label: 'Maintenance mode (blocks app use)', group: 'platform' },
    { field: 'global_announcement_enabled', flagKey: 'global_announcement_enabled', label: 'Show global announcement banner', group: 'platform' }
  ];

  async function mirrorFlag(c, key, enabled) {
    try {
      await c.from('feature_flags').upsert({
        key,
        enabled: !!enabled,
        label: key,
        description: 'Mirrored from app_config (web admin)',
        updated_at: new Date().toISOString(),
        updated_by: user.id
      }, { onConflict: 'key' });
    } catch (e) { /* best-effort */ }
  }

  async function loadAppConfigRow(c) {
    const { data, error } = await c.from('app_config').select('*').eq('id', 'global').maybeSingle();
    if (error) throw error;
    if (data) return data;
    const seed = { id: 'global' };
    await c.from('app_config').upsert(seed, { onConflict: 'id' });
    const again = await c.from('app_config').select('*').eq('id', 'global').maybeSingle();
    return again.data || seed;
  }

  async function renderFlags() {
    title.textContent = 'Feature & Upload Flags';
    const c = client();
    body.innerHTML = '<p>Loading platform controls…</p>';

    let cfgRow;
    try {
      cfgRow = await loadAppConfigRow(c);
    } catch (e) {
      body.innerHTML = '<div class="card"><p style="color:var(--danger)">Could not load <code>app_config</code>. Run Phase 1 SQL first.</p><p style="color:var(--text-muted)">' + esc(e.message || '') + '</p></div>';
      return;
    }

    const controlPlaneUrl = (cfg.CONTROL_PLANE_URL || (cfg.API_BASE_URL || '').replace(/\/api\/?$/, '') || 'https://studeco-app.vercel.app');

    function rowHtml(item) {
      const on = cfgRow[item.field] !== false && cfgRow[item.field] !== null && cfgRow[item.field] !== undefined
        ? !!cfgRow[item.field]
        : true;
      // maintenance / announcement default false
      const enabled = (item.field === 'maintenance_mode' || item.field === 'global_announcement_enabled')
        ? !!cfgRow[item.field]
        : (cfgRow[item.field] !== false);
      return `<tr>
        <td>${esc(item.label)}</td>
        <td><code>${esc(item.field)}</code></td>
        <td>${enabled ? '<span style="color:green">On</span>' : '<span style="color:var(--danger)">Off</span>'}</td>
        <td><button type="button" class="btn btn-sm btn-outline" data-cfg-field="${esc(item.field)}" data-flag-key="${esc(item.flagKey)}" data-on="${enabled}">${enabled ? 'Turn off' : 'Turn on'}</button></td>
      </tr>`;
    }

    const modules = APP_CONFIG_CONTROLS.filter(x => x.group === 'modules').map(rowHtml).join('');
    const uploads = APP_CONFIG_CONTROLS.filter(x => x.group === 'uploads').map(rowHtml).join('');
    const actions = APP_CONFIG_CONTROLS.filter(x => x.group === 'actions').map(rowHtml).join('');
    const notify = APP_CONFIG_CONTROLS.filter(x => x.group === 'notify').map(rowHtml).join('');
    const platform = APP_CONFIG_CONTROLS.filter(x => x.group === 'platform').map(rowHtml).join('');

    body.innerHTML = `
      <div class="card" style="margin-bottom:1rem;border-left:4px solid #0f766e">
        <p style="margin:0 0 0.5rem"><strong>Shared with Android</strong></p>
        <p style="margin:0;color:var(--text-muted);font-size:0.9rem">
          These controls write <code>app_config</code> (id=<code>global</code>) — the same row the
          <a href="${esc(controlPlaneUrl)}" target="_blank" rel="noopener">Admin Control Plane</a>
          and the Android app use. Changes appear on web and app without a new deploy.
        </p>
      </div>

      <div class="card" style="margin-bottom:1rem">
        <h3 style="margin-bottom:0.75rem">Platform banner</h3>
        <label style="display:block;margin-bottom:0.5rem;font-size:0.85rem;color:var(--text-muted)">Maintenance message</label>
        <textarea id="cfgMaintMsg" rows="2" style="width:100%;margin-bottom:0.75rem;padding:0.5rem;border-radius:8px;border:1px solid var(--border)">${esc(cfgRow.maintenance_message || '')}</textarea>
        <label style="display:block;margin-bottom:0.5rem;font-size:0.85rem;color:var(--text-muted)">Announcement title</label>
        <input id="cfgAnnTitle" type="text" style="width:100%;margin-bottom:0.75rem;padding:0.5rem;border-radius:8px;border:1px solid var(--border)" value="${esc(cfgRow.global_announcement_title || '')}" />
        <label style="display:block;margin-bottom:0.5rem;font-size:0.85rem;color:var(--text-muted)">Announcement body</label>
        <textarea id="cfgAnnBody" rows="2" style="width:100%;margin-bottom:0.75rem;padding:0.5rem;border-radius:8px;border:1px solid var(--border)">${esc(cfgRow.global_announcement_body || '')}</textarea>
        <label style="display:block;margin-bottom:0.5rem;font-size:0.85rem;color:var(--text-muted)">Announcement CTA URL</label>
        <input id="cfgAnnCta" type="url" style="width:100%;margin-bottom:0.75rem;padding:0.5rem;border-radius:8px;border:1px solid var(--border)" value="${esc(cfgRow.global_announcement_cta_url || '')}" />
        <button type="button" class="btn btn-primary btn-sm" id="cfgSaveBanner">Save banner text</button>
      </div>

      <h3 style="margin:1rem 0 0.5rem">Campus modules</h3>
      <table class="data-table"><thead><tr><th>Control</th><th>app_config field</th><th>Status</th><th></th></tr></thead><tbody>${modules}</tbody></table>
      <h3 style="margin:1.25rem 0 0.5rem">Uploads</h3>
      <table class="data-table"><thead><tr><th>Control</th><th>app_config field</th><th>Status</th><th></th></tr></thead><tbody>${uploads}</tbody></table>
      <h3 style="margin:1.25rem 0 0.5rem">Student actions</h3>
      <table class="data-table"><thead><tr><th>Control</th><th>app_config field</th><th>Status</th><th></th></tr></thead><tbody>${actions}</tbody></table>
      <h3 style="margin:1.25rem 0 0.5rem">Notifications</h3>
      <table class="data-table"><thead><tr><th>Control</th><th>app_config field</th><th>Status</th><th></th></tr></thead><tbody>${notify}</tbody></table>
      <h3 style="margin:1.25rem 0 0.5rem">Platform</h3>
      <table class="data-table"><thead><tr><th>Control</th><th>app_config field</th><th>Status</th><th></th></tr></thead><tbody>${platform}</tbody></table>

      <p style="margin-top:1rem;font-size:0.85rem;color:var(--text-muted)">
        Full marketing, email studio, AI budget, and banners: use the
        <a href="${esc(controlPlaneUrl)}" target="_blank" rel="noopener">Control Plane</a>.
      </p>`;

    body.querySelectorAll('[data-cfg-field]').forEach(btn => {
      btn.onclick = async () => {
        const field = btn.dataset.cfgField;
        const flagKey = btn.dataset.flagKey;
        const next = btn.dataset.on !== 'true';
        btn.disabled = true;
        try {
          const patch = { [field]: next, updated_at: new Date().toISOString() };
          const { error } = await c.from('app_config').update(patch).eq('id', 'global');
          if (error) throw error;
          if (flagKey) await mirrorFlag(c, flagKey, next);
          // Extra mirrors for upload master switch
          if (field === 'allow_uploads') {
            await mirrorFlag(c, 'uploads_posts', next);
            await mirrorFlag(c, 'uploads_chat', next);
            await mirrorFlag(c, 'uploads_resources', next);
            await mirrorFlag(c, 'uploads_avatar', next);
            await mirrorFlag(c, 'group_avatars', next);
          }
          await audit('update_app_config', 'app_config', field, { enabled: next });
          toast((next ? 'Enabled: ' : 'Disabled: ') + field, 'success');
          renderFlags();
        } catch (e) {
          toast(e.message || 'Could not update app_config', 'error');
        } finally {
          btn.disabled = false;
        }
      };
    });

    const saveBanner = document.getElementById('cfgSaveBanner');
    if (saveBanner) {
      saveBanner.onclick = async () => {
        saveBanner.disabled = true;
        try {
          const patch = {
            maintenance_message: (document.getElementById('cfgMaintMsg') || {}).value || '',
            global_announcement_title: (document.getElementById('cfgAnnTitle') || {}).value || '',
            global_announcement_body: (document.getElementById('cfgAnnBody') || {}).value || '',
            global_announcement_cta_url: (document.getElementById('cfgAnnCta') || {}).value || '',
            updated_at: new Date().toISOString()
          };
          const { error } = await c.from('app_config').update(patch).eq('id', 'global');
          if (error) throw error;
          await audit('update_app_config', 'app_config', 'banner_text', patch);
          toast('Banner text saved', 'success');
        } catch (e) {
          toast(e.message || 'Save failed', 'error');
        } finally {
          saveBanner.disabled = false;
        }
      };
    }
  }

  async function renderSubscriptions() {
    title.textContent = 'Subscriptions';
    const c = client();
    const { data: subs } = await c.from('subscriptions')
      .select(`*, user:profiles!user_id (full_name, email)`)
      .order('created_at', { ascending: false }).limit(50);

    body.innerHTML = `
      <div class="card" style="margin-bottom:1rem">
        <h3 style="margin-bottom:0.5rem">Manual entitlement</h3>
        <p style="font-size:0.85rem;color:var(--text-muted);margin-bottom:0.75rem">For scholarships or institution-funded Plus. Stripe/payment provider can be wired to API_BASE_URL later.</p>
        <div class="form-row">
          <div class="form-group"><label>User UUID</label><input id="subUid" placeholder="profile id"></div>
          <div class="form-group"><label>Plan</label><select id="subPlan"><option value="plus">Plus</option><option value="free">Free</option></select></div>
        </div>
        <button class="btn btn-primary btn-sm" id="grantSub">Grant / update</button>
      </div>
      <table class="data-table">
        <thead><tr><th>User</th><th>Plan</th><th>Status</th><th>Period end</th><th>AI quota</th></tr></thead>
        <tbody>${(subs || []).map(s => `<tr>
          <td>${esc(s.user?.full_name)}<br><small>${esc(s.user?.email)}</small></td>
          <td>${esc(s.plan)}</td><td>${esc(s.status)}</td>
          <td>${s.current_period_end ? new Date(s.current_period_end).toLocaleDateString() : '—'}</td>
          <td>${s.ai_used || 0} / ${s.ai_quota || 0}</td>
        </tr>`).join('') || '<tr><td colspan="5">No subscription rows yet</td></tr>'}</tbody>
      </table>`;

    document.getElementById('grantSub').onclick = async () => {
      const uid = document.getElementById('subUid').value.trim();
      const plan = document.getElementById('subPlan').value;
      if (!uid) return toast('User id required');
      const end = new Date(); end.setMonth(end.getMonth() + 1);
      await c.from('subscriptions').insert({
        user_id: uid, plan, status: 'active',
        current_period_end: end.toISOString(),
        ai_quota: plan === 'plus' ? 100 : 0, provider: 'manual'
      });
      await c.from('profiles').update({ plan }).eq('id', uid);
      await audit('grant_subscription', 'user', uid, { plan });
      toast('Subscription granted');
      renderSubscriptions();
    };
  }

  async function renderPosts() {
    title.textContent = 'Content moderation';
    const c = client();
    const { data: posts } = await c.from('posts')
      .select(`id, content, created_at, author:profiles!author_id (full_name, email)`)
      .order('created_at', { ascending: false }).limit(40);

    body.innerHTML = `
      <table class="data-table">
        <thead><tr><th>Author</th><th>Content</th><th>When</th><th>Actions</th></tr></thead>
        <tbody>${(posts || []).map(p => `<tr>
          <td>${esc(p.author?.full_name)}<br><small>${esc(p.author?.email)}</small></td>
          <td style="max-width:360px">${esc(p.content).slice(0, 160)}</td>
          <td>${new Date(p.created_at).toLocaleString()}</td>
          <td><button class="btn btn-sm btn-outline" data-del-post="${p.id}">Delete</button></td>
        </tr>`).join('')}</tbody>
      </table>`;

    body.querySelectorAll('[data-del-post]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('Delete this post?')) return;
        await c.from('posts').delete().eq('id', btn.dataset.delPost);
        await audit('delete_post', 'post', btn.dataset.delPost);
        renderPosts();
      };
    });
  }


  async function renderOpportunitiesAdmin() {
    title.textContent = 'Opportunities';
    const c = client();
    const { data: opps } = await c.from('opportunities').select('*').order('created_at', { ascending: false }).limit(40);
    body.innerHTML = `
      <div class="card" style="margin-bottom:1rem">
        <h3 style="margin-bottom:0.75rem">Add opportunity</h3>
        <div class="form-group"><label>Title</label><input id="oTitle"></div>
        <div class="form-group"><label>Description</label><textarea id="oDesc" rows="2" style="width:100%;padding:0.6rem;border:1px solid var(--border);border-radius:8px"></textarea></div>
        <div class="form-row">
          <div class="form-group"><label>Category</label><select id="oCat"><option value="scholarship">Scholarship</option><option value="event">Event</option><option value="internship">Internship</option><option value="research">Research</option><option value="competition">Competition</option></select></div>
          <div class="form-group"><label>Education level</label><select id="oLevel"><option value="">All</option><option value="university">University</option><option value="secondary">Secondary</option></select></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Link / URL</label><input id="oLink" placeholder="https://..."></div>
          <div class="form-group"><label>Deadline</label><input id="oDead" type="date"></div>
        </div>
        <label style="display:flex;gap:0.4rem;align-items:center;margin-bottom:0.75rem;font-size:0.9rem"><input type="checkbox" id="oNotify"> Notify students (in-app)</label>
        <button class="btn btn-primary btn-sm" id="oAdd">Publish</button>
      </div>
      <table class="data-table"><thead><tr><th>Title</th><th>Level</th><th>Deadline</th><th></th></tr></thead>
      <tbody>${(opps||[]).map(o=>`<tr>
        <td>${esc(o.title)}${o.link?`<br><a href="${esc(o.link)}" target="_blank" rel="noopener">Open link</a>`:''}</td>
        <td>${esc(o.education_level||'all')}</td>
        <td>${o.deadline||'—'}</td>
        <td><button class="btn btn-sm btn-outline" data-del-opp="${o.id}">Remove</button></td>
      </tr>`).join('')}</tbody></table>`;
    document.getElementById('oAdd').onclick = async () => {
      const titleV = document.getElementById('oTitle').value.trim();
      if (!titleV) return toast('Title required');
      const level = document.getElementById('oLevel').value || null;
      const { data: row, error } = await c.from('opportunities').insert({
        title: titleV,
        description: document.getElementById('oDesc').value.trim(),
        category: document.getElementById('oCat').value,
        education_level: level,
        link: document.getElementById('oLink').value.trim() || null,
        deadline: document.getElementById('oDead').value || null,
        visibility: 'public',
        created_by: user.id
      }).select().single();
      if (error) return toast(error.message);
      if (document.getElementById('oNotify').checked) {
        // notify recent users matching level
        let q = c.from('profiles').select('id').limit(200);
        if (level) q = q.eq('education_level', level);
        const { data: targets } = await q;
        for (const t of (targets || [])) {
          await c.from('notifications').insert({
            user_id: t.id, actor_id: user.id, type: 'opportunity',
            title: 'New opportunity', body: titleV,
            link: '#opportunities'
          });
        }
      }
      await audit('add_opportunity', 'opportunity', row?.id);
      toast('Opportunity published');
      renderOpportunitiesAdmin();
    };
    body.querySelectorAll('[data-del-opp]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('Remove opportunity?')) return;
        await c.from('opportunities').delete().eq('id', btn.dataset.delOpp);
        await audit('delete_opportunity', 'opportunity', btn.dataset.delOpp);
        renderOpportunitiesAdmin();
      };
    });
  }

  async function renderNotifyAdmin() {
    title.textContent = 'Send notification';
    body.innerHTML = `
      <div class="card">
        <h3 style="margin-bottom:0.75rem">Broadcast or target a user</h3>
        <div class="form-group"><label>Title</label><input id="nTitle"></div>
        <div class="form-group"><label>Message</label><textarea id="nBody" rows="3" style="width:100%;padding:0.6rem;border:1px solid var(--border);border-radius:8px"></textarea></div>
        <div class="form-group"><label>Target</label>
          <select id="nTarget"><option value="all">All students</option><option value="university">University only</option><option value="secondary">Secondary only</option><option value="user">Single user (UUID)</option></select>
        </div>
        <div class="form-group" id="nUserWrap" style="display:none"><label>User UUID</label><input id="nUid"></div>
        <div class="form-group"><label>Link (optional hash)</label><input id="nLink" placeholder="#home or #opportunities"></div>
        <button class="btn btn-primary" id="nSend">Send in-app notification</button>
      </div>`;
    document.getElementById('nTarget').onchange = function() {
      document.getElementById('nUserWrap').style.display = this.value === 'user' ? 'block' : 'none';
    };
    document.getElementById('nSend').onclick = async () => {
      const c = client();
      const titleV = document.getElementById('nTitle').value.trim();
      const bodyV = document.getElementById('nBody').value.trim();
      if (!titleV || !bodyV) return toast('Title and message required');
      const target = document.getElementById('nTarget').value;
      let ids = [];
      if (target === 'user') {
        ids = [document.getElementById('nUid').value.trim()].filter(Boolean);
      } else {
        let q = c.from('profiles').select('id').limit(500);
        if (target === 'university' || target === 'secondary') q = q.eq('education_level', target);
        const { data } = await q;
        ids = (data || []).map(d => d.id);
      }
      let n = 0;
      for (const id of ids) {
        await c.from('notifications').insert({
          user_id: id, actor_id: user.id, type: 'admin',
          title: titleV, body: bodyV, link: document.getElementById('nLink').value.trim() || null
        });
        n++;
      }
      await audit('broadcast_notification', 'notification', null, { count: n });
      toast('Sent to ' + n + ' users');
    };
  }

  async function renderMarketplaceAdmin() {
    title.textContent = 'Marketplace moderation';
    body.innerHTML = '<p>Loading listings…</p>';
    const c = client();
    const { data, error } = await c.from('marketplace_listings')
      .select('id, title, price, status, listing_type, created_at, seller:profiles!seller_id (id, full_name, email)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) { body.innerHTML = '<p>Failed to load: ' + esc(error.message) + '</p>'; return; }
    const rows = (data || []).map(l => `
      <tr>
        <td>${esc(l.title)}</td>
        <td>${esc(l.seller?.full_name || l.seller?.email || '—')}</td>
        <td>${esc(String(l.price ?? 0))} · ${esc(l.listing_type || '')}</td>
        <td>${esc(l.status || '')}</td>
        <td>
          ${l.status !== 'removed' ? `<button class="btn btn-sm btn-outline" data-act="remove" data-id="${l.id}">Remove</button>` : ''}
          ${l.status === 'available' ? `<button class="btn btn-sm btn-outline" data-act="sold" data-id="${l.id}">Mark sold</button>` : ''}
        </td>
      </tr>`).join('') || '<tr><td colspan="5">No listings</td></tr>';
    body.innerHTML = `<table class="data-table"><thead><tr><th>Title</th><th>Seller</th><th>Price</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    body.querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.id;
        const status = btn.dataset.act === 'remove' ? 'removed' : 'sold';
        if (status === 'removed' && !confirm('Remove this listing from the marketplace?')) return;
        const { error: e2 } = await c.from('marketplace_listings').update({ status }).eq('id', id);
        if (e2) return toast(e2.message, 'error');
        await audit('moderate_listing', 'listing', id, { status });
        toast('Updated', 'success');
        renderMarketplaceAdmin();
      };
    });
  }

  async function renderGroupsAdmin() {
    title.textContent = 'Communities moderation';
    body.innerHTML = '<p>Loading groups…</p>';
    const c = client();
    const { data, error } = await c.from('groups')
      .select('id, name, description, education_level, institution, requires_approval, created_at, creator:profiles!created_by (full_name, email)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) {
      // created_by column may differ
      const alt = await c.from('groups').select('*').order('created_at', { ascending: false }).limit(100);
      if (alt.error) { body.innerHTML = '<p>Failed: ' + esc(error.message) + '</p>'; return; }
      body.innerHTML = renderGroupsTable(alt.data || []);
      bindGroupActions(c);
      return;
    }
    body.innerHTML = renderGroupsTable(data || []);
    bindGroupActions(c);
  }

  function renderGroupsTable(rows) {
    const tr = rows.map(g => `
      <tr>
        <td>${esc(g.name)}</td>
        <td>${esc(g.institution || '—')} / ${esc(g.education_level || '—')}</td>
        <td>${esc(g.creator?.full_name || g.created_by || '—')}</td>
        <td>${g.requires_approval ? 'Approval' : 'Open'}</td>
        <td><button class="btn btn-sm btn-outline" data-del-group="${g.id}">Delete</button></td>
      </tr>`).join('') || '<tr><td colspan="5">No groups</td></tr>';
    return `<table class="data-table"><thead><tr><th>Name</th><th>Campus</th><th>Creator</th><th>Join</th><th></th></tr></thead><tbody>${tr}</tbody></table>`;
  }

  function bindGroupActions(c) {
    body.querySelectorAll('[data-del-group]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('Delete this community and its memberships?')) return;
        const id = btn.getAttribute('data-del-group');
        const { error } = await c.from('groups').delete().eq('id', id);
        if (error) return toast(error.message, 'error');
        await audit('delete_group', 'group', id, {});
        toast('Group deleted', 'success');
        renderGroupsAdmin();
      };
    });
  }



  async function renderInbox() {
    title.textContent = 'User messages';
    body.innerHTML = '<p>Loading…</p>';
    const c = client();
    const { data, error } = await c.from('admin_messages')
      .select('*, sender:profiles!sender_id (full_name, email, institution)')
      .order('created_at', { ascending: false }).limit(100);
    if (error) { body.innerHTML = '<p>Failed (apply schema-v8): ' + esc(error.message) + '</p>'; return; }
    const rows = (data || []).map(m => `
      <tr>
        <td>${esc(m.sender?.full_name || m.sender?.email || '—')}<div style="font-size:0.75rem;color:#6b7280">${esc(m.sender?.institution || '')}</div></td>
        <td><strong>${esc(m.subject)}</strong><div style="font-size:0.85rem">${esc((m.body || '').slice(0, 160))}</div></td>
        <td>${esc(m.status)}</td>
        <td>
          <button class="btn btn-sm btn-outline" data-reply="${m.id}">Reply</button>
          <button class="btn btn-sm btn-outline" data-close="${m.id}">Close</button>
        </td>
      </tr>`).join('') || '<tr><td colspan="4">No messages</td></tr>';
    body.innerHTML = `<table class="data-table"><thead><tr><th>From</th><th>Message</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    body.querySelectorAll('[data-reply]').forEach(btn => {
      btn.onclick = async () => {
        const reply = prompt('Admin reply');
        if (reply == null) return;
        const { error: e2 } = await c.from('admin_messages').update({
          admin_reply: reply, status: 'replied', replied_by: user.id, replied_at: new Date().toISOString()
        }).eq('id', btn.getAttribute('data-reply'));
        if (e2) return toast(e2.message, 'error');
        await audit('reply_admin_message', 'admin_message', btn.getAttribute('data-reply'), {});
        toast('Replied', 'success');
        renderInbox();
      };
    });
    body.querySelectorAll('[data-close]').forEach(btn => {
      btn.onclick = async () => {
        await c.from('admin_messages').update({ status: 'closed' }).eq('id', btn.getAttribute('data-close'));
        renderInbox();
      };
    });
  }

  async function renderChangeRequests() {
    title.textContent = 'Profile change requests';
    body.innerHTML = '<p>Loading…</p>';
    const c = client();
    const { data, error } = await c.from('profile_change_requests')
      .select('*, user:profiles!user_id (full_name, email, institution, education_level)')
      .eq('status', 'pending')
      .order('created_at', { ascending: false });
    if (error) { body.innerHTML = '<p>' + esc(error.message) + '</p>'; return; }
    const rows = (data || []).map(r => {
      const reqField = r.field || (r.requested_education_level ? 'education_level' : 'institution');
      const oldVal = r.old_value || r.current_institution || r.current_education_level || '';
      const newVal = r.new_value || r.requested_institution || r.requested_education_level || '';
      const label = r.request_type ? String(r.request_type).replace(/_/g, ' ') : reqField;
      return `
      <tr>
        <td>${esc(r.user?.full_name || r.user?.email || r.user_id)}${r.reason ? `<div style="font-size:0.78rem;color:var(--text-muted)">${esc(r.reason)}</div>` : ''}</td>
        <td>${esc(label)}: ${esc(oldVal)} → <strong>${esc(newVal)}</strong></td>
        <td>
          <button class="btn btn-sm btn-primary" data-approve="${r.id}" data-uid="${r.user_id}" data-field="${esc(reqField)}" data-val="${esc(newVal)}">Approve</button>
          <button class="btn btn-sm btn-outline" data-reject="${r.id}">Reject</button>
        </td>
      </tr>`;
    }).join('') || '<tr><td colspan="3">No pending requests</td></tr>';
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;flex-wrap:wrap;gap:0.5rem">
        <span style="color:var(--text-muted);font-size:0.88rem">Synced with Android app &amp; control plane</span>
        <a class="btn btn-sm btn-outline" href="https://studeco-app.vercel.app" target="_blank" rel="noopener">Open Control Plane</a>
      </div>
      <table class="data-table"><thead><tr><th>User</th><th>Change</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    body.querySelectorAll('[data-approve]').forEach(btn => {
      btn.onclick = async () => {
        const field = btn.getAttribute('data-field');
        const val = btn.getAttribute('data-val');
        const uid = btn.getAttribute('data-uid');
        const reqId = btn.getAttribute('data-approve');
        btn.disabled = true;
        try {
          const patch = { updated_at: new Date().toISOString() };
          if (field === 'institution') {
            patch.institution = val;
            patch.institution_verified = true;
            patch.pending_institution = null;
          } else if (field === 'education_level' || field === 'educationLevel') {
            patch.education_level = val;
          } else if (field === 'programme') {
            patch.programme = val;
          } else if (field) {
            patch[field] = val;
          }
          const { data: updated, error: e1 } = await c.from('profiles').update(patch).eq('id', uid).select('id, institution, institution_verified, education_level').maybeSingle();
          if (e1) throw e1;
          if (!updated) {
            throw new Error('Profile update blocked by RLS. Approve via studeco-app.vercel.app or verify admin role.');
          }
          const { error: e2 } = await c.from('profile_change_requests')
            .update({ status: 'approved', reviewed_by: user.id, reviewed_at: new Date().toISOString() })
            .eq('id', reqId);
          if (e2) console.warn('request status', e2.message);
          await audit('approve_profile_change', 'profile', uid, { field, val });
          try {
            await c.from('notifications').insert({
              user_id: uid,
              actor_id: user.id,
              type: 'admin',
              title: 'Profile change approved',
              body: field === 'institution'
                ? ('Your institution was set to ' + val)
                : ('Your ' + field + ' was updated to ' + val),
              link: 'profile.html'
            });
          } catch (ne) {}
          toast('Approved — change applied to the user account', 'success');
          renderChangeRequests();
        } catch (e) {
          toast(e.message || 'Approve failed', 'error');
          btn.disabled = false;
        }
      };
    });
    body.querySelectorAll('[data-reject]').forEach(btn => {
      btn.onclick = async () => {
        try {
          const { error } = await c.from('profile_change_requests')
            .update({ status: 'rejected', reviewed_by: user.id, reviewed_at: new Date().toISOString() })
            .eq('id', btn.getAttribute('data-reject'));
          if (error) throw error;
          toast('Rejected', 'success');
          renderChangeRequests();
        } catch (e) {
          toast(e.message || 'Reject failed', 'error');
        }
      };
    });
  }


  async function renderAiAgents() {
    title.textContent = 'AI campus agents';
    body.innerHTML = '<p>Loading…</p>';
    const c = client();
    let settings = null;
    let personas = [];
    let logs = [];
    try {
      const s = await c.from('ai_agent_settings').select('*').eq('id', 1).maybeSingle();
      settings = s.data || { master_enabled: false, auto_comment_enabled: true, auto_post_enabled: false, target_university: true, target_secondary: true, max_comments_per_run: 8, max_posts_per_run: 2, extra_system_prompt: '', avoid_keywords: [] };
      const p = await c.from('ai_personas').select('*').order('created_at', { ascending: false });
      personas = p.data || [];
      const l = await c.from('ai_agent_log').select('*').order('created_at', { ascending: false }).limit(25);
      logs = l.data || [];
    } catch (e) {
      body.innerHTML = `<div class="card"><p>Apply <code>sql/schema-v19-ai-agents.sql</code> first.</p><p style="color:var(--danger)">${esc(e.message)}</p></div>`;
      return;
    }

    body.innerHTML = `
      <div class="card" style="margin-bottom:1rem">
        <h3 style="margin-bottom:0.5rem">Master controls</h3>
        <p style="font-size:0.9rem;color:var(--text-muted);margin-bottom:1rem">AI personas can comment on student posts and publish public posts across university & secondary feeds. All generation goes through the secure backend (Gemini). Keep master off until configured.</p>
        <div class="form-row" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:0.75rem">
          <label><input type="checkbox" id="aaMaster" ${settings.master_enabled ? 'checked' : ''}> Master enabled</label>
          <label><input type="checkbox" id="aaComment" ${settings.auto_comment_enabled !== false ? 'checked' : ''}> Auto-comment</label>
          <label><input type="checkbox" id="aaPost" ${settings.auto_post_enabled ? 'checked' : ''}> Auto-post</label>
          <label><input type="checkbox" id="aaUni" ${settings.target_university !== false ? 'checked' : ''}> University feed</label>
          <label><input type="checkbox" id="aaSec" ${settings.target_secondary !== false ? 'checked' : ''}> Secondary feed</label>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;margin-top:0.75rem">
          <div class="form-group"><label>Max comments / run</label><input type="number" id="aaMaxC" value="${settings.max_comments_per_run || 8}" min="0" max="30"></div>
          <div class="form-group"><label>Max posts / run</label><input type="number" id="aaMaxP" value="${settings.max_posts_per_run || 2}" min="0" max="10"></div>
        </div>
        <div class="form-group"><label>Avoid keywords (comma-separated)</label><input id="aaAvoid" value="${esc((settings.avoid_keywords || []).join(', '))}"></div>
        <div class="form-group"><label>Extra system instructions</label><textarea id="aaExtra" rows="3" style="width:100%;padding:0.6rem;border:1px solid var(--border);border-radius:8px">${esc(settings.extra_system_prompt || '')}</textarea></div>
        <button class="btn btn-primary btn-sm" type="button" id="aaSaveSettings">Save settings</button>
        <button class="btn btn-outline btn-sm" type="button" id="aaRunNow">Run agents now</button>
        <span id="aaRunStatus" style="margin-left:0.5rem;font-size:0.85rem;color:var(--text-muted)"></span>
      </div>

      <div class="card" style="margin-bottom:1rem">
        <h3 style="margin-bottom:0.75rem">Create persona</h3>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem">
          <div class="form-group"><label>Display name</label><input id="apName" placeholder="e.g. Campus Guide Amina"></div>
          <div class="form-group"><label>Handle slug</label><input id="apSlug" placeholder="e.g. guide-amina"></div>
          <div class="form-group"><label>Education focus</label>
            <select id="apLevel"><option value="both">University + Secondary</option><option value="university">University only</option><option value="secondary">Secondary only</option></select>
          </div>
          <div class="form-group"><label>Tone</label>
            <select id="apTone">
              <option value="friendly_helpful">Friendly helpful</option>
              <option value="motivational">Motivational</option>
              <option value="study_coach">Study coach</option>
              <option value="casual_peer">Casual peer</option>
            </select>
          </div>
        </div>
        <div class="form-group"><label>Topics (comma-separated)</label><input id="apTopics" value="study tips, exams, campus life, motivation"></div>
        <div class="form-group"><label>Bio</label><input id="apBio" placeholder="Short bio shown on profile"></div>
        <div class="form-group"><label>Notes for AI (style rules)</label><textarea id="apNotes" rows="2" style="width:100%;padding:0.6rem;border:1px solid var(--border);border-radius:8px" placeholder="Prefer simple English. Encourage study groups."></textarea></div>
        <label style="display:block;margin:0.5rem 0"><input type="checkbox" id="apCanPost" checked> Can post</label>
        <label style="display:block;margin:0.5rem 0"><input type="checkbox" id="apCanComment" checked> Can comment</label>
        <button class="btn btn-primary btn-sm" type="button" id="apCreate">Add persona</button>
      </div>

      <div class="card" style="margin-bottom:1rem">
        <h3 style="margin-bottom:0.75rem">Personas (${personas.length})</h3>
        <table class="data-table"><thead><tr>
          <th>Name</th><th>Focus</th><th>Post</th><th>Comment</th><th>Today</th><th>On</th><th></th>
        </tr></thead><tbody>
        ${personas.map(p => `<tr>
          <td><strong>${esc(p.display_name)}</strong><div style="font-size:0.75rem;color:var(--text-muted)">${esc(p.tone || '')}</div></td>
          <td>${esc(p.education_level || 'both')}</td>
          <td>${p.can_post ? 'Yes' : 'No'}</td>
          <td>${p.can_comment ? 'Yes' : 'No'}</td>
          <td>${p.posts_today || 0}p / ${p.comments_today || 0}c</td>
          <td>${p.enabled ? '✓' : '—'}</td>
          <td>
            <button class="btn btn-sm btn-outline" data-toggle-persona="${p.id}" data-on="${p.enabled}">${p.enabled ? 'Disable' : 'Enable'}</button>
            <button class="btn btn-sm btn-outline" data-del-persona="${p.id}">Delete</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="7">No personas yet</td></tr>'}
        </tbody></table>
      </div>

      <div class="card">
        <h3 style="margin-bottom:0.75rem">Recent agent activity</h3>
        <table class="data-table"><thead><tr><th>When</th><th>Action</th><th>Preview</th><th>OK</th></tr></thead>
        <tbody>
        ${logs.map(l => `<tr>
          <td style="white-space:nowrap;font-size:0.8rem">${esc(String(l.created_at || '').replace('T',' ').slice(0,19))}</td>
          <td>${esc(l.action)}</td>
          <td style="font-size:0.85rem">${esc(l.content_preview || l.error || '')}</td>
          <td>${l.success ? '✓' : '✗'}</td>
        </tr>`).join('') || '<tr><td colspan="4">No runs yet</td></tr>'}
        </tbody></table>
        <p style="font-size:0.8rem;color:var(--text-muted);margin-top:0.75rem">Phase 2 cron: <code>POST /api/ai-agents/cron</code> with header <code>x-cron-secret</code>.</p>
      </div>`;

    document.getElementById('aaSaveSettings').onclick = async () => {
      try {
        const avoid = (document.getElementById('aaAvoid').value || '').split(',').map(s => s.trim()).filter(Boolean);
        const { error } = await c.from('ai_agent_settings').upsert({
          id: 1,
          master_enabled: document.getElementById('aaMaster').checked,
          auto_comment_enabled: document.getElementById('aaComment').checked,
          auto_post_enabled: document.getElementById('aaPost').checked,
          target_university: document.getElementById('aaUni').checked,
          target_secondary: document.getElementById('aaSec').checked,
          max_comments_per_run: parseInt(document.getElementById('aaMaxC').value, 10) || 8,
          max_posts_per_run: parseInt(document.getElementById('aaMaxP').value, 10) || 2,
          avoid_keywords: avoid,
          extra_system_prompt: document.getElementById('aaExtra').value.trim(),
          updated_at: new Date().toISOString(),
          updated_by: user.id
        });
        if (error) throw error;
        await audit('ai_agent_settings', 'ai_agent_settings', '1', {});
        toast('Agent settings saved', 'success');
      } catch (e) { toast(e.message, 'error'); }
    };

    document.getElementById('aaRunNow').onclick = async () => {
      const st = document.getElementById('aaRunStatus');
      st.textContent = 'Running…';
      try {
        const base = (cfg.API_BASE_URL || '').replace(/\/$/, '');
        if (!base || base.indexOf('YOUR_BACKEND') >= 0) throw new Error('Set API_BASE_URL to your backend');
        const { data: sess } = await c.auth.getSession();
        const token = sess && sess.session && sess.session.access_token;
        const resp = await fetch(base + '/ai-agents/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({})
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Run failed');
        st.textContent = data.ok ? `Done — ${data.comments || 0} comments, ${data.posts || 0} posts` : (data.reason || 'Stopped');
        toast(st.textContent, 'success');
        setTimeout(() => renderAiAgents(), 800);
      } catch (e) {
        st.textContent = e.message;
        toast(e.message, 'error');
      }
    };

    document.getElementById('apCreate').onclick = async () => {
      const name = document.getElementById('apName').value.trim();
      if (!name) return toast('Name required', 'error');
      try {
        const topics = (document.getElementById('apTopics').value || '').split(',').map(s => s.trim()).filter(Boolean);
        const { error } = await c.from('ai_personas').insert({
          display_name: name,
          handle_slug: (document.getElementById('apSlug').value || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
          education_level: document.getElementById('apLevel').value,
          tone: document.getElementById('apTone').value,
          topics,
          bio: document.getElementById('apBio').value.trim(),
          system_notes: document.getElementById('apNotes').value.trim(),
          can_post: document.getElementById('apCanPost').checked,
          can_comment: document.getElementById('apCanComment').checked,
          enabled: true
        });
        if (error) throw error;
        toast('Persona created', 'success');
        renderAiAgents();
      } catch (e) { toast(e.message, 'error'); }
    };

    body.querySelectorAll('[data-toggle-persona]').forEach(btn => {
      btn.onclick = async () => {
        try {
          await c.from('ai_personas').update({ enabled: btn.dataset.on !== 'true' }).eq('id', btn.dataset.togglePersona);
          renderAiAgents();
        } catch (e) { toast(e.message, 'error'); }
      };
    });
    body.querySelectorAll('[data-del-persona]').forEach(btn => {
      btn.onclick = async () => {
        if (!confirm('Delete this persona?')) return;
        try {
          await c.from('ai_personas').delete().eq('id', btn.dataset.delPersona);
          renderAiAgents();
        } catch (e) { toast(e.message, 'error'); }
      };
    });
  }


  const panels = {
    overview: renderOverview,
    users: renderUsers,
    reports: renderReports,
    institutions: renderInstitutions,
    flags: renderFlags,
    aiagents: renderAiAgents,
    subscriptions: renderSubscriptions,
    posts: renderPosts,
    opportunities: renderOpportunitiesAdmin,
    notify: renderNotifyAdmin,
    marketplace: renderMarketplaceAdmin,
    groups: renderGroupsAdmin,
    inbox: renderInbox,
    changes: renderChangeRequests
  };

  function showPanel(name) {
    document.querySelectorAll('.admin-nav a[data-panel]').forEach(a => {
      a.classList.toggle('active', a.dataset.panel === name);
    });
    (panels[name] || renderOverview)();
  }

  document.querySelectorAll('.admin-nav a[data-panel]').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      showPanel(a.dataset.panel);
    });
  });

  document.getElementById('adminLogout').onclick = e => {
    e.preventDefault();
    StudeCoAuth.signOut();
  };

  showPanel('overview');
})();

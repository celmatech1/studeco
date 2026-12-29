/**
 * Stude-Co – Global download banner
 * Reads StudeCoConfig.DOWNLOAD (single place to change the APK URL).
 * - Marketing pages: shows at top
 * - App shell pages (dashboard etc.): dismissible; remembers per version
 * - Skipped on: about, privacy, terms, guidelines (data-no-dl-banner or path)
 */
(function () {
  'use strict';

  function getCfg() {
    var c = (window.StudeCoConfig && window.StudeCoConfig.DOWNLOAD) || {};
    return {
      enabled: c.ENABLED !== false,
      version: String(c.VERSION || '1.0.0'),
      apkUrl: c.APK_URL || '',
      releasesPage: c.RELEASES_PAGE || '',
      label: c.LABEL || 'Download for Android',
      subtitle: c.SUBTITLE || 'Official APK',
      publisher: c.PUBLISHER || 'Celma Tech',
      country: c.COUNTRY || 'Malawi'
    };
  }

  function pathName() {
    try {
      var p = (window.location.pathname || '').toLowerCase();
      return p.replace(/\/+$/, '') || '/';
    } catch (e) {
      return '/';
    }
  }

  function shouldSkip() {
    if (document.documentElement.hasAttribute('data-no-dl-banner')) return true;
    if (document.body && document.body.hasAttribute('data-no-dl-banner')) return true;
    var p = pathName();
    var blocked = [
      '/about', '/about.html',
      '/privacy', '/privacy.html',
      '/terms', '/terms.html',
      '/guidelines', '/guidelines.html'
    ];
    for (var i = 0; i < blocked.length; i++) {
      if (p === blocked[i] || p.endsWith(blocked[i])) return true;
    }
    return false;
  }

  function isAppShell() {
    return typeof window.STUDECO_PAGE === 'string' && window.STUDECO_PAGE.length > 0;
  }

  function storageKey(version) {
    return 'studeco_dl_banner_dismissed_v' + version;
  }

  function isDismissed(version) {
    try {
      return localStorage.getItem(storageKey(version)) === '1';
    } catch (e) {
      return false;
    }
  }

  function setDismissed(version) {
    try {
      localStorage.setItem(storageKey(version), '1');
    } catch (e) {}
  }

  function escapeAttr(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;');
  }

  function injectStyles() {
    if (document.getElementById('studeco-dl-banner-styles')) return;
    var css = document.createElement('style');
    css.id = 'studeco-dl-banner-styles';
    css.textContent = [
      '.studeco-dl-banner{',
      'position:relative;z-index:60;width:100%;',
      'background:linear-gradient(105deg,#0f172a 0%,#1e3a8a 48%,#0e7490 100%);',
      'color:#f8fafc;box-shadow:0 4px 20px rgba(15,23,42,.18);',
      'border-bottom:1px solid rgba(255,255,255,.08);',
      '}',
      '.studeco-dl-banner *{box-sizing:border-box}',
      '.studeco-dl-inner{',
      'max-width:1120px;margin:0 auto;padding:.7rem 1rem;',
      'display:flex;align-items:center;justify-content:space-between;gap:.85rem;flex-wrap:wrap',
      '}',
      '.studeco-dl-left{display:flex;align-items:center;gap:.85rem;min-width:0;flex:1}',
      '.studeco-dl-icon{',
      'flex-shrink:0;width:42px;height:42px;border-radius:12px;',
      'background:rgba(255,255,255,.12);display:grid;place-items:center;',
      'font-size:1.25rem;border:1px solid rgba(255,255,255,.15)',
      '}',
      '.studeco-dl-copy{min-width:0}',
      '.studeco-dl-copy strong{',
      'display:block;font-size:.95rem;font-weight:700;letter-spacing:-.01em;',
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis',
      '}',
      '.studeco-dl-copy span{',
      'display:block;font-size:.78rem;opacity:.85;margin-top:.12rem;',
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis',
      '}',
      '.studeco-dl-actions{display:flex;align-items:center;gap:.5rem;flex-shrink:0}',
      '.studeco-dl-btn{',
      'display:inline-flex;align-items:center;justify-content:center;gap:.4rem;',
      'padding:.55rem 1rem;border-radius:10px;font-size:.875rem;font-weight:700;',
      'text-decoration:none;border:none;cursor:pointer;line-height:1.2;',
      'background:#22c55e;color:#052e16;box-shadow:0 2px 8px rgba(34,197,94,.35);',
      'transition:transform .15s ease,box-shadow .15s ease,background .15s ease',
      '}',
      '.studeco-dl-btn:hover{background:#16a34a;transform:translateY(-1px);box-shadow:0 4px 14px rgba(34,197,94,.4)}',
      '.studeco-dl-btn:active{transform:translateY(0)}',
      '.studeco-dl-link{',
      'color:rgba(248,250,252,.9);font-size:.8rem;font-weight:600;text-decoration:none;',
      'padding:.35rem .5rem;border-radius:8px',
      '}',
      '.studeco-dl-link:hover{background:rgba(255,255,255,.1);color:#fff}',
      '.studeco-dl-close{',
      'display:inline-flex;align-items:center;justify-content:center;',
      'width:32px;height:32px;border-radius:8px;border:none;cursor:pointer;',
      'background:rgba(255,255,255,.1);color:#e2e8f0;font-size:1.1rem;line-height:1',
      '}',
      '.studeco-dl-close:hover{background:rgba(255,255,255,.2);color:#fff}',
      '.studeco-dl-banner.is-hidden{display:none!important}',
      '@media(max-width:560px){',
      '.studeco-dl-inner{padding:.65rem .85rem}',
      '.studeco-dl-copy strong{font-size:.88rem}',
      '.studeco-dl-icon{width:38px;height:38px;font-size:1.1rem}',
      '.studeco-dl-btn{padding:.5rem .85rem;font-size:.82rem}',
      '}'
    ].join('');
    document.head.appendChild(css);
  }

  function buildBanner(cfg, dismissible) {
    var href = cfg.apkUrl || cfg.releasesPage || 'download';
    var ver = escapeAttr(cfg.version);
    var el = document.createElement('div');
    el.id = 'studecoDlBanner';
    el.className = 'studeco-dl-banner';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Download Stude-Co Android app');

    var closeHtml = dismissible
      ? '<button type="button" class="studeco-dl-close" id="studecoDlClose" aria-label="Dismiss download banner" title="Dismiss">×</button>'
      : '';

    el.innerHTML =
      '<div class="studeco-dl-inner">' +
        '<div class="studeco-dl-left">' +
          '<div class="studeco-dl-icon" aria-hidden="true">↓</div>' +
          '<div class="studeco-dl-copy">' +
            '<strong>Get Stude-Co on Android · v' + ver + '</strong>' +
            '<span>' + escapeAttr(cfg.subtitle) + ' · by ' + escapeAttr(cfg.publisher) + ' · ' + escapeAttr(cfg.country) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="studeco-dl-actions">' +
          '<a class="studeco-dl-btn" id="studecoDlApkBtn" href="' + escapeAttr(href) + '" rel="noopener noreferrer" download>' +
            escapeAttr(cfg.label) +
          '</a>' +
          '<a class="studeco-dl-link" href="download">All options</a>' +
          closeHtml +
        '</div>' +
      '</div>';

    return el;
  }

  function mount() {
    var cfg = getCfg();
    if (!cfg.enabled || !cfg.apkUrl) return;
    if (shouldSkip()) return;
    if (isAppShell() && isDismissed(cfg.version)) return;
    if (document.getElementById('studecoDlBanner')) return;

    injectStyles();

    var dismissible = isAppShell();
    var banner = buildBanner(cfg, dismissible);

    var body = document.body;
    if (!body) return;

    // App shell: place banner as first child of body so sticky + margin-left CSS applies
    // Marketing: same (full width top bar)
    if (body.firstChild) {
      body.insertBefore(banner, body.firstChild);
    } else {
      body.appendChild(banner);
    }

    // Measure height for layout offsets (messages shell, sidebar top)
    function setBannerHeight() {
      try {
        var h = banner.offsetHeight || 0;
        document.documentElement.style.setProperty('--studeco-dl-h', h + 'px');
      } catch (e) {}
    }
    setBannerHeight();
    if (window.ResizeObserver) {
      try {
        new ResizeObserver(setBannerHeight).observe(banner);
      } catch (e2) {}
    }

    if (dismissible) {
      var closeBtn = document.getElementById('studecoDlClose');
      if (closeBtn) {
        closeBtn.addEventListener('click', function () {
          setDismissed(cfg.version);
          banner.classList.add('is-hidden');
          try {
            document.documentElement.style.setProperty('--studeco-dl-h', '0px');
            banner.remove();
          } catch (e) {}
        });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }

  // Expose for optional admin / manual refresh
  window.StudeCoDownloadBanner = {
    refresh: mount,
    getConfig: getCfg
  };
})();

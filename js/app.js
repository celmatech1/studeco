/**
 * Stude-Co Dashboard App – multi-page shell
 * Email verification is required before any dashboard page unless
 * the admin feature flag `email_verification` is turned off.
 */
(function () {
  // ---- shared helpers (available before initApp) ----
  function escapeHtml(s) {
    if (!s) return "";
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function safeUrl(raw, fallback) {
    var fb = fallback || "#";
    if (!raw) return fb;
    var s = String(raw).trim();
    if (!s) return fb;
    if (/^(javascript|vbscript|data):/i.test(s)) return fb;
    if (/^(https?:\/\/|mailto:|tel:|studeco:\/\/|\/|#)/i.test(s)) return s;
    if (/^[a-z0-9._-]+\.(html|php)?(\?|#|$)/i.test(s)) return s;
    return fb;
  }

  function copyTextToClipboard(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          toast(okMsg || "Link copied", "success");
        }).catch(function () {
          toast(text, "info");
        });
      } else {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        toast(okMsg || "Link copied", "success");
      }
    } catch (e) {
      toast("Could not copy link", "error");
    }
  }

  function toast(msg, type) {
    type = type || "info";
    var el = document.getElementById("toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast";
      el.style.cssText =
        "position:fixed;bottom:24px;left:50%;transform:translateX(-50%);padding:12px 20px;border-radius:8px;color:#fff;font-weight:500;z-index:9999;box-shadow:0 4px 12px rgba(0,0,0,.15);transition:opacity .3s;max-width:90vw;text-align:center";
      document.body.appendChild(el);
    }
    el.style.background = type === "error" ? "#e02424" : type === "success" ? "#0e9f6e" : "#1a56db";
    el.textContent = msg;
    el.style.opacity = "1";
    clearTimeout(el._t);
    el._t = setTimeout(function () {
      el.style.opacity = "0";
    }, 2800);
  }
  window.toast = toast;

  // Restore session + hard email gate, then init
  async function boot() {
    try {
      if (StudeCoAuth.hasRealKeys()) {
        // Restore session first (required for auth gate)
        await StudeCoAuth.restoreSession();
        // Feature flags: use short-lived session cache to speed page switches
        try {
          var cached = null;
          try { cached = JSON.parse(sessionStorage.getItem("studeco_flags_cache") || "null"); } catch (e2) {}
          if (cached && cached.at && (Date.now() - cached.at) < 45000 && cached.flags) {
            window.__STUDECO_FLAGS = cached.flags;
          } else if (window.StudeCoDB && StudeCoDB.getFeatureFlags) {
            window.__STUDECO_FLAGS = await StudeCoDB.getFeatureFlags(true);
            try {
              sessionStorage.setItem("studeco_flags_cache", JSON.stringify({ at: Date.now(), flags: window.__STUDECO_FLAGS }));
            } catch (e3) {}
          }
          if (window.__STUDECO_FLAGS && window.__STUDECO_FLAGS.email_verification === false) {
            if (window.StudeCoConfig && window.StudeCoConfig.FEATURES) {
              window.StudeCoConfig.FEATURES.email_verification = false;
            }
          }
        } catch (e) {
          console.warn("feature flags load", e);
        }
      }

      // Shared post links (/post/{id}) can be opened by guests (public/institution posts).
      // All other app pages still require auth + email confirmation.
      var isSharedPostPage = (window.STUDECO_PAGE === "post") || /\/post(\/|$)/.test(location.pathname || "") || /\/p(\/|$)/.test(location.pathname || "");
      if (isSharedPostPage) window.STUDECO_PAGE = "post";
      if (!isSharedPostPage) {
        if (StudeCoAuth.ensureEmailConfirmedOrRedirect) {
          if (!(await StudeCoAuth.ensureEmailConfirmedOrRedirect())) return;
        }
        if (!StudeCoAuth.requireAuth()) return;
      } else {
        // Best-effort session restore for logged-in viewers
        try { await StudeCoAuth.restoreSession(); } catch (eR) {}
      }

      var user = StudeCoAuth.getCurrentUser();
      if (!user && !isSharedPostPage) {
        window.location.href = "login";
        return;
      }
      if (!user && isSharedPostPage) {
        // Minimal guest user so shell can render post detail only
        user = { id: null, fullName: "Guest", email: "", isGuest: true };
      }
      initApp(user);
    } catch (err) {
      console.error("boot failed", err);
      var area = document.getElementById("contentArea");
      if (area) {
        area.innerHTML =
          '<div class="card"><div class="empty-state"><p>Could not start the app.</p><p style="font-size:0.9rem;color:var(--text-muted)">' +
          escapeHtml(err && err.message ? err.message : "Check console / Supabase config") +
          '</p><a class="btn btn-primary btn-sm" href="login">Back to login</a></div></div>';
      }
      toast("App failed to start – see console", "error");
    }
  }

  function initApp(user) {
    const cfg = window.StudeCoConfig || {};
    const contentArea = document.getElementById("contentArea");
    const pageTitle = document.getElementById("pageTitle");
    const sidebar = document.getElementById("sidebar");
    const overlay = document.getElementById("sidebarOverlay");

    if (!contentArea) {
      console.error("Missing #contentArea – page shell incomplete");
      return;
    }

    /**
     * Platform banners from app_config (same source as Android + control plane).
     * Shows maintenance block and optional global announcement.
     */
    function applyPlatformBanners() {
      var flags = window.__STUDECO_FLAGS || {};
      var existing = document.getElementById("studecoPlatformBanners");
      if (existing) existing.remove();

      if (flags.maintenance_mode) {
        var block = document.createElement("div");
        block.id = "studecoPlatformBanners";
        block.setAttribute("role", "alert");
        block.style.cssText = "position:sticky;top:0;z-index:9000;background:#7f1d1d;color:#fff;padding:0.85rem 1rem;text-align:center;font-size:0.95rem";
        block.innerHTML =
          "<strong>Maintenance</strong> — " +
          escapeHtml(flags.maintenance_message || "Stude-Co is temporarily unavailable. Please try again later.");
        document.body.insertBefore(block, document.body.firstChild);
        return;
      }

      if (flags.global_announcement_enabled && (flags.global_announcement_title || flags.global_announcement_body)) {
        var ann = document.createElement("div");
        ann.id = "studecoPlatformBanners";
        ann.setAttribute("role", "status");
        ann.style.cssText = "position:sticky;top:0;z-index:8000;background:#0f766e;color:#fff;padding:0.75rem 1rem;text-align:center;font-size:0.9rem";
        var cta = "";
        if (flags.global_announcement_cta_url) {
          cta =
            ' <a href="' +
            escapeHtml(flags.global_announcement_cta_url) +
            '" style="color:#fff;text-decoration:underline;font-weight:600" target="_blank" rel="noopener">Learn more</a>';
        }
        ann.innerHTML =
          "<strong>" +
          escapeHtml(flags.global_announcement_title || "Announcement") +
          "</strong>" +
          (flags.global_announcement_body
            ? " — " + escapeHtml(flags.global_announcement_body)
            : "") +
          cta;
        document.body.insertBefore(ann, document.body.firstChild);
      }
    }
    applyPlatformBanners();

    // Keep local user in sync with admin changes (verify, institution, plan, suspend)
    window.addEventListener("studeco:profile-updated", function (ev) {
      if (ev && ev.detail) {
        user = ev.detail;
        try {
          var nameEl = document.getElementById("userName");
          if (nameEl) nameEl.textContent = user.fullName || user.email || "Student";
        } catch (e) {}
        if (user.is_suspended) {
          try { toast("Your account was suspended by an admin.", "error"); } catch (e2) {}
          setTimeout(function () { location.href = "login.html?suspended=1"; }, 400);
          return;
        }
        // Reflect verification / institution in UI without full reload
        try {
          var badge = document.getElementById("planBadge") || document.querySelector(".plan-badge");
          if (badge && user.plan) badge.textContent = user.plan;
        } catch (e3) {}
        try {
          if (window.STUDECO_PAGE === "profile" && typeof renderProfile === "function") {
            /* soft hint only — avoid wipe mid-edit */
          }
        } catch (e4) {}
      }
    });
    window.addEventListener("studeco:account-locked", function (ev) {
      try {
        toast((ev && ev.detail && ev.detail.reason) || "Account locked", "error");
      } catch (e) {}
    });
    // Live multiplexed Supabase Realtime sync across all 22 tables (matches Android SupabaseRealtimeClient.kt)
    try {
      var fc = StudeCoAuth.getClient();
      if (fc) {
        if (window.__studecoLiveChannel) {
          try { fc.removeChannel(window.__studecoLiveChannel); } catch (eRm) {}
        }
        var _rtTimers = {};
        function rtDebounce(key, fn, delay) {
          clearTimeout(_rtTimers[key]);
          _rtTimers[key] = setTimeout(function () {
            try { fn(); } catch (eFn) {}
          }, delay || 250);
        }
        var ch = fc.channel("studeco-web-live:" + (user && user.id ? user.id : "guest"));
        var refreshConfig = function () {
          rtDebounce("cfg", function () {
            loadFeatureFlags(true).then(function () {
              applyUploadFlagsIn(document);
              if (typeof window.__studecoRefreshBanners === "function") window.__studecoRefreshBanners();
            }).catch(function () {});
          }, 250);
        };
        ch.on("postgres_changes", { event: "*", schema: "public", table: "feature_flags" }, refreshConfig)
          .on("postgres_changes", { event: "*", schema: "public", table: "app_config" }, refreshConfig)
          .on("postgres_changes", { event: "*", schema: "public", table: "promoted_banners" }, function () {
            rtDebounce("banners", function () {
              if (typeof window.__studecoRefreshBanners === "function") window.__studecoRefreshBanners();
            }, 300);
          })
          .on("postgres_changes", { event: "*", schema: "public", table: "institutions" }, refreshConfig);

        // Live feed, communities, study hub, marketplace, opportunities
        ["posts", "post_comments", "post_likes", "post_bookmarks"].forEach(function (tbl) {
          ch.on("postgres_changes", { event: "*", schema: "public", table: tbl }, function () {
            rtDebounce("feed", function () {
              if ((window.STUDECO_PAGE || "home") === "home" && typeof window.__studecoSoftRefreshFeed === "function") {
                window.__studecoSoftRefreshFeed();
              }
            }, 600);
          });
        });
        ["groups", "group_members", "group_join_requests"].forEach(function (tbl) {
          ch.on("postgres_changes", { event: "*", schema: "public", table: tbl }, function () {
            rtDebounce("groups", function () {
              if (window.STUDECO_PAGE === "communities" && typeof window.__studecoRefreshCommunities === "function") {
                window.__studecoRefreshCommunities();
              }
            }, 500);
          });
        });
        ch.on("postgres_changes", { event: "*", schema: "public", table: "resources" }, function () {
          rtDebounce("study", function () {
            if (window.STUDECO_PAGE === "study" && typeof window.__studecoRefreshStudy === "function") {
              window.__studecoRefreshStudy();
            }
          }, 500);
        });
        ch.on("postgres_changes", { event: "*", schema: "public", table: "marketplace_listings" }, function () {
          rtDebounce("market", function () {
            if (window.STUDECO_PAGE === "marketplace" && typeof window.__studecoRefreshMarketplace === "function") {
              window.__studecoRefreshMarketplace();
            }
          }, 500);
        });
        ch.on("postgres_changes", { event: "*", schema: "public", table: "opportunities" }, function () {
          rtDebounce("opps", function () {
            if (window.STUDECO_PAGE === "opportunities" && typeof window.__studecoRefreshOpportunities === "function") {
              window.__studecoRefreshOpportunities();
            }
          }, 500);
        });
        if (user && user.id) {
          ["tasks"].forEach(function (tbl) {
            ch.on("postgres_changes", { event: "*", schema: "public", table: tbl, filter: "user_id=eq." + user.id }, function () {
              rtDebounce("tasks", function () {
                if (window.STUDECO_PAGE === "planner" && typeof window.__studecoRefreshPlanner === "function") {
                  window.__studecoRefreshPlanner();
                }
              }, 350);
            });
          });
          ["conversations", "conversation_members"].forEach(function (tbl) {
            ch.on("postgres_changes", { event: "*", schema: "public", table: tbl }, function () {
              rtDebounce("convs", function () {
                try { refreshMsgBadge(); } catch (eM) {}
                if (document.getElementById("convList") && typeof loadConversations === "function") {
                  loadConversations();
                }
              }, 350);
            });
          });
          ["student_connections", "user_blocks", "profile_change_requests"].forEach(function (tbl) {
            ch.on("postgres_changes", { event: "*", schema: "public", table: tbl }, function () {
              rtDebounce("social", function () {
                if (typeof refreshNotifBadge === "function") refreshNotifBadge();
                if (window.STUDECO_PAGE === "profile" && typeof window.__studecoRefreshProfileMeta === "function") {
                  window.__studecoRefreshProfileMeta();
                }
              }, 450);
            });
          });
          ch.on("postgres_changes", { event: "UPDATE", schema: "public", table: "profiles", filter: "id=eq." + user.id }, function () {
            rtDebounce("self-prof", function () {
              if (StudeCoAuth.refreshProfileFromServer) {
                StudeCoAuth.refreshProfileFromServer().then(function (u2) { if (u2) user = u2; }).catch(function () {});
              }
            }, 300);
          });
        }
        window.__studecoLiveChannel = ch.subscribe();
        window.addEventListener("beforeunload", function () {
          try { if (window.__studecoLiveChannel) fc.removeChannel(window.__studecoLiveChannel); } catch (eU) {}
        });
      }
    } catch (e) {}
    // Heartbeat: re-check privileged profile every 2 minutes + on focus
    setInterval(function () {
      if (document.visibilityState !== "visible") return;
      if (window.__STUDECO_FORCE_LOCKED) return;
      if (StudeCoAuth.refreshProfileFromServer) {
        StudeCoAuth.refreshProfileFromServer().then(function (u) {
          if (u) user = u;
        }).catch(function () {});
      }
    }, 120000);
    // Refresh privileged fields whenever the tab becomes visible again
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && StudeCoAuth.refreshProfileFromServer) {
        StudeCoAuth.refreshProfileFromServer().then(function (u) { if (u) user = u; }).catch(function () {});
      }
    });
    // Real Web Push – permission + PushManager.subscribe + save on backend
    async function urlBase64ToUint8Array(base64String) {
      var padding = "=".repeat((4 - (base64String.length % 4)) % 4);
      var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
      var raw = atob(base64);
      var out = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    }
    async function registerStudeCoWebPush() {
      try {
        if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
        var base = (cfg.API_BASE_URL || "").replace(/\/$/, "");
        if (!base || base.indexOf("YOUR_BACKEND") >= 0) {
          // Fallback: local Notification permission only (no closed-tab push without backend)
          if (Notification.permission === "default" && !sessionStorage.getItem("studeco_notif_prompted")) {
            sessionStorage.setItem("studeco_notif_prompted", "1");
            setTimeout(function () { Notification.requestPermission().catch(function () {}); }, 2500);
          }
          return;
        }
        var perm = Notification.permission;
        if (perm === "default") {
          perm = await Notification.requestPermission();
        }
        if (perm !== "granted") return;
        var reg = await navigator.serviceWorker.ready;
        var publicKey = cfg.VAPID_PUBLIC_KEY || "";
        if (!publicKey) {
          try {
            var r = await fetch(base + "/push/vapid-public-key");
            if (!r.ok) return;
            var j = await r.json();
            publicKey = (j && j.publicKey) || "";
          } catch (e) { return; }
        }
        if (!publicKey) return;
        var sub = await reg.pushManager.getSubscription();
        if (!sub) {
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: await urlBase64ToUint8Array(publicKey)
          });
        }
        var subJson = sub.toJSON ? sub.toJSON() : {};
        var c = StudeCoAuth.getClient();
        var { data: sess } = await c.auth.getSession();
        var token = sess && sess.session && sess.session.access_token;
        var uid = sess && sess.session && sess.session.user && sess.session.user.id;
        // Save directly in Supabase push_subscriptions (RLS-scoped to auth.uid())
        if (c && uid && subJson.endpoint && subJson.keys && subJson.keys.p256dh && subJson.keys.auth) {
          try {
            await c.from("push_subscriptions").upsert({
              user_id: uid,
              endpoint: subJson.endpoint,
              p256dh: subJson.keys.p256dh,
              auth: subJson.keys.auth,
              user_agent: (navigator.userAgent || "").slice(0, 300),
              updated_at: new Date().toISOString()
            }, { onConflict: "endpoint" });
          } catch (eSubDb) {}
        }
        if (!token) return;
        try {
          await fetch(base + "/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
            body: JSON.stringify({ subscription: subJson })
          });
        } catch (ePushApi) {}
      } catch (e) {
        console.warn("Web Push register failed", e && e.message);
      }
    }
    setTimeout(function () { registerStudeCoWebPush(); }, 3000);
    // Helper used by notification realtime
    window.__studecoShowDesktopNotif = function (title, body, url) {
      try {
        if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
        if (document.visibilityState === "visible") return; // only when tab is in background
        var n = new Notification(title || "Stude-Co", {
          body: body || "",
          icon: "assets/logo-sm.png",
          badge: "assets/logo-sm.png",
          tag: "studeco-" + (url || "general")
        });
        n.onclick = function () {
          window.focus();
          if (url) {
            try { window.location.href = url; } catch (e2) {}
          }
          n.close();
        };
      } catch (e) {}
    };

    function instLabel(code) {
      return (cfg.INSTITUTIONS && cfg.INSTITUTIONS[code]) || code || "Institution";
    }
    
    function openEditModal(opts) {
      opts = opts || {};
      return new Promise(function (resolve) {
        var existing = document.getElementById("studecoEditModal");
        if (existing) existing.remove();
        var overlay = document.createElement("div");
        overlay.id = "studecoEditModal";
        overlay.className = "edit-modal-overlay";
        overlay.innerHTML =
          '<div class="edit-modal" role="dialog" aria-modal="true">' +
          '<div class="edit-modal-header"><h3>' + escapeHtml(opts.title || "Edit") + '</h3>' +
          '<button type="button" class="edit-modal-close" aria-label="Close">×</button></div>' +
          '<p class="edit-modal-hint">' + escapeHtml(opts.hint || "Update your text below, then save.") + "</p>" +
          '<textarea class="edit-modal-input" rows="' + (opts.rows || 6) + '" maxlength="' + (opts.max || 5000) + '">' + escapeHtml(opts.value || "") + "</textarea>" +
          '<div class="edit-modal-meta"><span class="edit-modal-count"></span></div>' +
          '<div class="edit-modal-actions">' +
          '<button type="button" class="btn btn-outline edit-modal-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-primary edit-modal-save">Save changes</button></div></div>';
        document.body.appendChild(overlay);
        var ta = overlay.querySelector(".edit-modal-input");
        var count = overlay.querySelector(".edit-modal-count");
        function syncCount() {
          count.textContent = (ta.value.length) + " / " + (opts.max || 5000);
        }
        syncCount();
        ta.addEventListener("input", syncCount);
        setTimeout(function () { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 50);
        function close(val) {
          overlay.remove();
          resolve(val);
        }
        overlay.querySelector(".edit-modal-close").onclick = function () { close(null); };
        overlay.querySelector(".edit-modal-cancel").onclick = function () { close(null); };
        overlay.querySelector(".edit-modal-save").onclick = function () {
          var v = ta.value.trim();
          if (!v && !opts.allowEmpty) {
            toast("Please enter some text", "error");
            return;
          }
          close(ta.value);
        };
        overlay.addEventListener("click", function (e) {
          if (e.target === overlay) close(null);
        });
        ta.addEventListener("keydown", function (e) {
          if (e.key === "Escape") close(null);
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            overlay.querySelector(".edit-modal-save").click();
          }
        });
      });
    }


    function initials(name) {
      if (!name) return "SC";
      return name.split(/\s+/).map(function (p) { return p[0]; }).join("").slice(0, 2).toUpperCase();
    }
    function authorLabel(author) {
      if (!author) return "Student";
      var name = author.full_name || author.fullName || "Student";
      if (author.is_ai_persona) return name + " · Campus guide";
      return name;
    }

    function timeAgo(d) {
      var sec = Math.floor((Date.now() - new Date(d)) / 1000);
      if (sec < 60) return "just now";
      if (sec < 3600) return Math.floor(sec / 60) + "m ago";
      if (sec < 86400) return Math.floor(sec / 3600) + "h ago";
      return Math.floor(sec / 86400) + "d ago";
    }
    
    
    function formatAiContent(s) {
      if (!s) return "";
      var t = String(s);
      // Normalize markdown-ish to clean HTML for Stude-Co AI
      t = t.replace(/\r\n/g, "\n");
      // fenced code
      t = t.replace(/```([\s\S]*?)```/g, function (_, code) {
        return "<pre class=\"ai-code\"><code>" + escapeHtml(code.trim()) + "</code></pre>";
      });
      // inline code
      t = t.replace(/`([^`]+)`/g, function (_, c) { return "<code class=\"ai-inline-code\">" + escapeHtml(c) + "</code>"; });
      // bold **text** or __text__
      t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      t = t.replace(/__([^_]+)__/g, "<strong>$1</strong>");
      // italic *text* or _text_ (avoid breaking words)
      t = t.replace(/(^|[^\*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
      // headings
      t = t.replace(/^###\s+(.+)$/gm, "<h4 class=\"ai-h\">$1</h4>");
      t = t.replace(/^##\s+(.+)$/gm, "<h3 class=\"ai-h\">$1</h3>");
      t = t.replace(/^#\s+(.+)$/gm, "<h3 class=\"ai-h\">$1</h3>");
      // unordered lists
      t = t.replace(/^(?:[-•*]\s+.+(?:\n|$))+ /gm, function (block) {
        var items = block.trim().split(/\n/).map(function (line) {
          return "<li>" + line.replace(/^[-•*]\s+/, "") + "</li>";
        }).join("");
        return "<ul class=\"ai-list\">" + items + "</ul>";
      });
      // numbered lists simple
      t = t.replace(/^(?:\d+\.\s+.+(?:\n|$))+/gm, function (block) {
        var items = block.trim().split(/\n/).map(function (line) {
          return "<li>" + line.replace(/^\d+\.\s+/, "") + "</li>";
        }).join("");
        return "<ol class=\"ai-list\">" + items + "</ol>";
      });
      // paragraphs
      t = t.split(/\n{2,}/).map(function (p) {
        if (/^<(ul|ol|pre|h\d)/.test(p.trim())) return p;
        return "<p class=\"ai-p\">" + p.replace(/\n/g, "<br>") + "</p>";
      }).join("");
      // strip leftover lone **
      t = t.replace(/\*\*/g, "");
      return t;
    }

    function formatPostContent(s) {
      if (!s) return "";
      var escaped = escapeHtml(s);
      return escaped.replace(/#([\w]+)/g, '<span class="hashtag" data-tag="$1">#$1</span>')
        .replace(/\n/g, "<br>");
    }
    function applyTheme(theme) {
      document.documentElement.setAttribute("data-theme", theme === "dark" ? "dark" : "light");
      localStorage.setItem((cfg.STORAGE_KEYS && cfg.STORAGE_KEYS.theme) || "studeco_theme", theme);
    }
    // Theme is applied in <head> before paint; only resync if needed
    try {
      var savedTheme = localStorage.getItem((cfg.STORAGE_KEYS && cfg.STORAGE_KEYS.theme) || "studeco_theme") || "light";
      var want = savedTheme === "dark" ? "dark" : "light";
      if (document.documentElement.getAttribute("data-theme") !== want) applyTheme(savedTheme);
    } catch (e) {}

    function markContentReady() {
      if (!contentArea) return;
      contentArea.classList.remove("content-ready");
      void contentArea.offsetWidth;
      contentArea.classList.add("content-ready");
      if (window.lucide) {
        try { lucide.createIcons(); } catch (e) {}
      }
    }

    function avatarHtml(url, name, size) {
      size = size || "";
      var cls = size === "lg" ? "avatar-lg" : size === "sm" ? "avatar-sm" : "avatar";
      if (url) return '<div class="' + cls + '"><img src="' + escapeHtml(safeUrl(url, "")) + '" alt=""></div>';
      return '<div class="' + cls + '">' + initials(name) + "</div>";
    }
    function verifiedBadgeHtml(person) {
      if (!person) return "";
      var isFull = !!(person.is_verified || person.institution_verified);
      var isEmailOnly = !isFull && !!person.email_verified;
      if (!isFull && !isEmailOnly) return "";
      var label = isFull ? "Verified student" : "Email verified";
      var stroke = isFull ? "#1a56db" : "#0e9f6e";
      return '<span class="verified-badge" title="' + label + '" aria-label="' + label + '">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="' + stroke + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg></span>';
    }
    /** Presence — same rules as Android PresenceAndScopeUtils */
    function presenceOf(p) {
      if (!p) return null;
      return p.last_seen_at || p.last_seen || null;
    }
    function isPeerActive(p) {
      if (!p) return false;
      var lastSeen = presenceOf(p);
      var now = Date.now();
      if (lastSeen) {
        try {
          var t = new Date(lastSeen).getTime();
          if (t && !isNaN(t)) {
            var age = now - t;
            if (age >= -60000 && age <= 180000) return true;
            if (age > 300000) return false;
          }
        } catch (e) {}
      }
      return p.is_online === true;
    }
    function isOnline(lastSeenOrProfile) {
      if (lastSeenOrProfile && typeof lastSeenOrProfile === "object") {
        return isPeerActive(lastSeenOrProfile);
      }
      if (!lastSeenOrProfile) return false;
      try {
        var t = new Date(lastSeenOrProfile).getTime();
        if (!t || isNaN(t)) return false;
        return (Date.now() - t) < 3 * 60 * 1000;
      } catch (e) { return false; }
    }
    /** Label matches Android: "Active now" / "Last seen Xm ago" / "Offline" */
    function formatPresenceLabel(p, isGroup) {
      if (isGroup) return "Group study chat";
      if (!p) return "Offline";
      if (isPeerActive(p)) return "Active now";
      var lastSeen = presenceOf(p);
      if (!lastSeen) return "Offline";
      try {
        var seen = new Date(lastSeen).getTime();
        if (!seen || isNaN(seen)) return "Offline";
        var diffMin = Math.max(1, Math.floor((Date.now() - seen) / 60000));
        if (diffMin < 60) return "Last seen " + diffMin + "m ago";
        if (diffMin < 24 * 60) return "Last seen " + Math.floor(diffMin / 60) + "h ago";
        if (diffMin < 48 * 60) return "Last seen yesterday";
        var d = new Date(seen);
        var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
        return "Last seen " + months[d.getMonth()] + " " + d.getDate();
      } catch (e2) {
        return "Offline";
      }
    }

    // User chip
    function refreshUserChip() {
      var u = StudeCoAuth.getCurrentUser();
      var chip = document.getElementById("userChip");
      if (!chip) return;
      var nameEl = document.getElementById("userName");
      var metaEl = document.getElementById("userMeta");
      var av = document.getElementById("userAvatar");
      if (!nameEl || !metaEl || !av) {
        // Build chip if shell only has empty container
        chip.innerHTML =
          '<div class="avatar" id="userAvatar"></div>' +
          '<div class="user-chip-text"><div id="userName" class="user-name"></div><div id="userMeta" class="user-meta"></div></div>';
        nameEl = document.getElementById("userName");
        metaEl = document.getElementById("userMeta");
        av = document.getElementById("userAvatar");
      }
      if (nameEl) nameEl.textContent = (u && u.fullName) || "Student";
      if (metaEl) metaEl.textContent = ((u && (u.programme || instLabel(u.institution))) || "").slice(0, 28);
      if (av) {
        if (u && u.avatar_url) {
          av.innerHTML = '<img src="' + escapeHtml(u.avatar_url) + '" alt="">';
        } else {
          av.textContent = initials((u && u.fullName) || "SC");
        }
      }
      var planBadge = document.getElementById("planBadge");
      if (planBadge && u) {
        var plan = u.plan || "free";
        planBadge.textContent = plan.charAt(0).toUpperCase() + plan.slice(1);
      }
    }
    refreshUserChip();

    document.getElementById("themeBtn")?.addEventListener("click", function () {
      var cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
      var next = cur === "dark" ? "light" : "dark";
      applyTheme(next);
      var icon = document.getElementById("themeIcon");
      if (icon) {
        icon.setAttribute("data-lucide", next === "dark" ? "sun" : "moon");
        if (window.lucide) try { lucide.createIcons(); } catch (e) {}
      }
    });

    // Profile completion modal for Google users
    if (StudeCoAuth.needsProfileCompletion(user) || location.hash === "#complete-profile") {
      showCompleteProfile();
    }

    function showCompleteProfile() {
      var overlay = document.createElement("div");
      overlay.className = "modal-overlay";
      overlay.innerHTML = '<div class="modal"><h2 style="margin-bottom:0.5rem">Complete your profile</h2><p style="color:var(--text-muted);margin-bottom:1rem;font-size:0.9rem">Tell us a bit more so we can personalise your campus.</p>' +
        '<div class="form-group"><label>Full name</label><input id="cpName" value="' + escapeHtml(user.fullName || "") + '"></div>' +
        '<div class="form-group"><label>Age</label><input id="cpAge" type="number" min="10" max="100" placeholder="Optional"></div>' +
        '<div class="form-group"><label>Education level</label><select id="cpLevel"><option value="">Select…</option><option value="secondary">Secondary school</option><option value="university">University</option></select></div>' +
        '<div class="form-group"><label>Country</label><select id="cpCountry"><option value="MW">Malawi</option><option value="ZM">Zambia</option><option value="TZ">Tanzania</option><option value="KE">Kenya</option><option value="OTHER">Other</option></select></div>' +
        '<div class="form-group"><label>Institution</label><select id="cpInst"><option value="kuhes">KUHES</option><option value="unima">University of Malawi</option><option value="mubas">MUBAS</option><option value="must">MUST</option><option value="luanar">LUANAR</option><option value="sec_demo">Demo Secondary</option><option value="other">Other</option></select></div>' +
        '<div class="form-group"><label>Programme / Class</label><input id="cpProg" placeholder="e.g. BSc Medicine Year 2"></div>' +
        '<button class="btn btn-primary" style="width:100%" id="cpSave">Save & continue</button></div>';
      document.body.appendChild(overlay);
      document.getElementById("cpSave").onclick = async function () {
        var level = document.getElementById("cpLevel").value;
        var inst = document.getElementById("cpInst").value;
        if (!level || !inst) return toast("Education level and institution are required", "error");
        try {
          var res = await StudeCoAuth.completeProfile({
            fullName: document.getElementById("cpName").value.trim(),
            age: document.getElementById("cpAge").value,
            educationLevel: level,
            country: document.getElementById("cpCountry").value,
            institution: inst,
            programme: document.getElementById("cpProg").value.trim()
          });
          if (res.success) {
            overlay.remove();
            user = res.user;
            refreshUserChip();
            toast("Profile complete!", "success");
            navigate("home");
          } else toast(res.message, "error");
        } catch (e) { toast(e.message, "error"); }
      };
    }

    // Notifications
    var featureFlags = {};
    async function loadFeatureFlags() {
      try {
        featureFlags = await StudeCoDB.getFeatureFlags(true);
        window.__STUDECO_FLAGS = featureFlags;
      } catch (e) {
        featureFlags = (cfg.FEATURES || {});
        window.__STUDECO_FLAGS = featureFlags;
      }
      try { applyPlatformBanners(); } catch (e2) {}
      return featureFlags;
    }
    function isFeatureEnabled(key) {
      if (!featureFlags || featureFlags[key] === undefined) {
        // default: most features on; opportunity_user_posts follows config
        if (cfg.FEATURES && cfg.FEATURES[key] !== undefined) return !!cfg.FEATURES[key];
        return true;
      }
      return !!featureFlags[key];
    }
    function uploadsEnabled(kind) {
      var key = ({ post: 'uploads_posts', chat: 'uploads_chat', resource: 'uploads_resources', avatar: 'uploads_avatar' })[kind] || kind;
      if (featureFlags[key] === undefined) return true;
      return !!featureFlags[key];
    }
    async function applyUploadFlagsIn(root) {
      root = root || document;
      if (!uploadsEnabled('post')) {
        root.querySelectorAll('#postImage, #gPostImg').forEach(function (el) {
          var lab = el.closest('label');
          if (lab) lab.style.display = 'none';
          else el.style.display = 'none';
        });
      }
      if (!uploadsEnabled('chat')) {
        var mf = root.querySelector('#msgFile');
        if (mf) { var l = mf.closest('label'); if (l) l.style.display = 'none'; }
      }
      if (!uploadsEnabled('resource')) {
        var rf = root.querySelector('#rFile');
        if (rf) rf.style.display = 'none';
      }
      if (!uploadsEnabled('avatar')) {
        var av = root.querySelector('#avatarInput');
        if (av) { var al = av.closest('label'); if (al) al.style.display = 'none'; }
      }
    }

    async function refreshNotifBadge() {
      try {
        var n = await StudeCoDB.unreadNotificationCount();
        var badge = document.getElementById("notifCount");
        if (badge) {
          if (n > 0) { badge.textContent = n > 9 ? "9+" : n; badge.style.display = "inline"; }
          else badge.style.display = "none";
        }
      } catch (e) {}
    }
    async function refreshMsgBadge() {
      try {
        var n = await StudeCoDB.unreadMessageCount();
        var badge = document.getElementById("msgCount");
        if (badge) {
          if (n > 0) { badge.textContent = n > 9 ? "9+" : n; badge.style.display = "inline"; }
          else badge.style.display = "none";
        }
      } catch (e) {}
    }
    loadFeatureFlags().then(function () { applyUploadFlagsIn(document); });
    refreshNotifBadge();
    refreshMsgBadge();
    setInterval(refreshMsgBadge, 45000);
    // Global realtime: new messages update badge + conversation list without refresh
    try {
      var mc = StudeCoAuth.getClient();
      if (mc && user.id) {
        mc.channel("inbox-msgs:" + user.id)
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, function (payload) {
            var m = payload && payload.new;
            if (!m || m.sender_id === user.id) return;
            if (activeConv && m.conversation_id === activeConv) {
              try { StudeCoDB.markConversationRead(activeConv); } catch (e) {}
            } else {
              try { refreshMsgBadge(); } catch (e) {}
            }
            try {
              if (document.getElementById("convList")) loadConversations();
            } catch (e2) {}
          })
          .subscribe();
      }
    } catch (e) {}

    // Realtime notifications + desktop/phone system notifications
    try {
      if (user && user.id) {
        var nc = StudeCoAuth.getClient();
        if (nc) {
          nc.channel("notif:" + user.id)
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: "user_id=eq." + user.id }, function (payload) {
              refreshNotifBadge();
              try {
                var row = payload && payload.new;
                if (row && window.__studecoShowDesktopNotif) {
                  window.__studecoShowDesktopNotif(
                    row.title || "Stude-Co",
                    row.body || row.message || "",
                    row.link || null
                  );
                }
              } catch (eN) {}
            })
            .subscribe();
        }
      }
    } catch (e) {}

    setInterval(refreshNotifBadge, 20000);
    // Presence heartbeat every 45s so last active stays in sync with the Android app
    if (StudeCoAuth.touchPresence) {
      StudeCoAuth.touchPresence();
      setInterval(function () { StudeCoAuth.touchPresence(); }, 45000);
    }
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && StudeCoAuth.touchPresence) StudeCoAuth.touchPresence();
    });

    function closeNotifPanel() {
      var panel = document.getElementById("notifPanel");
      if (!panel) return;
      panel.classList.remove("open");
      panel.setAttribute("hidden", "");
      panel.style.display = "none";
    }
    function openNotifPanel() {
      var panel = document.getElementById("notifPanel");
      if (!panel) return;
      panel.removeAttribute("hidden");
      panel.classList.add("open");
      panel.style.display = "block";
    }
    function navigateFromNotifLink(link, meta) {
      link = (link || "").trim();
      meta = meta || {};
      var type = (meta.type || "").toLowerCase();
      // Normalize Android slash paths & studeco:// scheme
      var clean = link.replace(/^studeco:\/\//i, "").replace(/^https?:\/\/(www\.)?studeco\.space\//i, "").replace(/^\/+/, "");
      var slashPost = clean.match(/^(?:post|p)\/([a-zA-Z0-9-]{4,})/i);
      if (slashPost) {
        try { sessionStorage.setItem("studeco_pending_post_id", slashPost[1]); } catch (eSP) {}
        location.href = "/post.html?id=" + encodeURIComponent(slashPost[1]);
        return;
      }
      var slashGroup = clean.match(/^group\/([a-zA-Z0-9-]{4,})/i);
      if (slashGroup) {
        location.href = "communities.html#group:" + encodeURIComponent(slashGroup[1]);
        return;
      }
      var slashProfile = clean.match(/^(?:profile|user)\/([a-zA-Z0-9-]{4,})/i);
      if (slashProfile) {
        location.href = "profile.html?user=" + encodeURIComponent(slashProfile[1]);
        return;
      }
      var slashChat = clean.match(/^chat\/([a-zA-Z0-9-]{4,})/i);
      if (slashChat) {
        location.href = "messages.html#conv:" + encodeURIComponent(slashChat[1]);
        return;
      }
      if (!link && meta.post_id) {
        try { sessionStorage.setItem("studeco_pending_post_id", meta.post_id); } catch (eN) {}
        location.href = "/post.html?id=" + encodeURIComponent(meta.post_id);
        return;
      }
      if (type.indexOf("message") >= 0 || link.indexOf("messages") >= 0 || link === "#messages" || clean === "chat") {
        var convId = meta.conversation_id || "";
        if (!convId && link.indexOf("conv:") >= 0) convId = link.split("conv:")[1].split("&")[0];
        location.href = convId ? ("messages.html#conv:" + encodeURIComponent(convId)) : "messages.html";
        return;
      }
      if (type.indexOf("group") >= 0 || link.indexOf("group") >= 0 || clean === "communities") {
        var gid = meta.group_id || "";
        if (!gid && link.indexOf("#group:") >= 0) gid = link.split("#group:")[1];
        else if (!gid && link.indexOf("group:") >= 0) gid = link.split("group:")[1];
        gid = String(gid || "").replace(/[^a-zA-Z0-9-]/g, "");
        location.href = gid ? ("communities.html#group:" + gid) : "communities.html";
        return;
      }
      if (type.indexOf("friend") >= 0 || link.indexOf("friend") >= 0) {
        location.href = "profile.html#friends";
        return;
      }
      if (type.indexOf("admin") >= 0 || type.indexOf("verify") >= 0 || type.indexOf("institution") >= 0 || type.indexOf("account") >= 0) {
        location.href = "profile.html";
        return;
      }
      if (type.indexOf("opportunity") >= 0 || link.indexOf("opportunit") >= 0) {
        location.href = "opportunities.html";
        return;
      }
      if (type.indexOf("market") >= 0 || link.indexOf("market") >= 0) {
        location.href = "marketplace.html";
        return;
      }
      if (clean === "study" || link.indexOf("study") >= 0) {
        location.href = "study.html";
        return;
      }
      if (clean === "planner" || link.indexOf("planner") >= 0) {
        location.href = "planner.html";
        return;
      }
      if (clean === "ai" || link.indexOf("ai.html") >= 0) {
        location.href = "ai.html";
        return;
      }
      if (clean === "saved") {
        location.href = "profile.html#saved";
        return;
      }
      if (link.indexOf("profile") >= 0 || meta.user_id) {
        var uid = meta.user_id || (link.split("profile:")[1] || "").replace(/[^a-zA-Z0-9-]/g, "");
        if (uid) {
          location.href = "profile.html?user=" + encodeURIComponent(uid);
        } else location.href = "profile.html";
        return;
      }
      if (link.indexOf("post=") >= 0 || link.indexOf("post:") >= 0 || link.indexOf("?post=") >= 0) {
        var pid = "";
        if (link.indexOf("post=") >= 0) pid = link.split("post=")[1].split("&")[0];
        else if (link.indexOf("post:") >= 0) pid = link.split("post:")[1].split("&")[0];
        pid = (pid || "").replace(/[^a-zA-Z0-9-]/g, "");
        if (pid) { try { sessionStorage.setItem("studeco_pending_post_id", pid); } catch (eP) {} location.href = "/post.html?id=" + encodeURIComponent(pid); } else location.href = "/dashboard.html";
        return;
      }
      if (link === "#home" || link === "home") {
        location.href = "dashboard.html";
        return;
      }
      var safeDest = safeUrl(link, "dashboard.html");
      location.href = (safeDest.indexOf(".html") > 0 || safeDest.indexOf("https://") === 0) ? safeDest : "dashboard.html";
    }

    document.getElementById("notifBtn")?.addEventListener("click", async function (e) {
      e.stopPropagation();
      var panel = document.getElementById("notifPanel");
      if (!panel) return;
      if (panel.classList.contains("open")) {
        closeNotifPanel();
        return;
      }
      openNotifPanel();
      panel.innerHTML = '<div style="padding:1rem;font-weight:600;border-bottom:1px solid var(--border)">Notifications</div><div style="padding:1rem;color:var(--text-muted)">Loading…</div>';
      try {
        // Clear red badge as soon as user opens the inbox
        var nb = document.getElementById("notifCount");
        if (nb) { nb.style.display = "none"; nb.textContent = ""; }
        try { await StudeCoDB.markNotificationsRead(); } catch (e0) {}
        var list = await StudeCoDB.getNotifications();
        var friends = await StudeCoDB.getFriendRequests();
        var html = "";
        (friends || []).forEach(function (f) {
          html += '<div class="notif-item unread" data-type="friend">' +
            '<strong>Friend request</strong>' +
            '<div style="font-size:0.85rem">' + escapeHtml((f.requester && f.requester.full_name) || "Someone") + " wants to connect</div>" +
            '<div style="margin-top:0.5rem;display:flex;gap:0.4rem">' +
            '<button class="btn btn-sm btn-primary" type="button" data-fr="' + f.id + '" data-act="accept">Accept</button>' +
            '<button class="btn btn-sm btn-outline" type="button" data-fr="' + f.id + '" data-act="reject">Decline</button></div></div>';
        });
        (list || []).forEach(function (n) {
          var link = n.link || "";
          var actor = (n.actor && n.actor.full_name) ? n.actor.full_name : "";
          html += '<div class="notif-item' + (n.is_read ? "" : " unread") + '" data-id="' + escapeHtml(n.id || "") + '" data-link="' + escapeHtml(link) + '" data-type="' + escapeHtml(n.type || "") + '" style="cursor:pointer">' +
            '<strong>' + escapeHtml(n.title || "Notification") + "</strong>" +
            (actor ? '<div style="font-size:0.8rem;color:var(--text-muted)">' + escapeHtml(actor) + "</div>" : "") +
            '<div style="font-size:0.85rem;color:var(--text-muted)">' + escapeHtml(n.body || "") + "</div>" +
            '<div style="font-size:0.75rem;color:var(--text-muted);margin-top:0.2rem">' + timeAgo(n.created_at) + "</div></div>";
        });
        if (!html) html = '<div style="padding:1.5rem;color:var(--text-muted);text-align:center">No notifications yet</div>';
        panel.innerHTML =
          '<div style="padding:1rem;font-weight:600;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">' +
          "<span>Notifications</span>" +
          '<button class="btn btn-sm btn-outline" type="button" id="markRead">Mark all read</button></div>' + html;

        document.getElementById("markRead")?.addEventListener("click", async function (ev) {
          ev.stopPropagation();
          await StudeCoDB.markNotificationsRead();
          refreshNotifBadge();
          closeNotifPanel();
        });
        panel.querySelectorAll(".notif-item[data-link]").forEach(function (item) {
          item.addEventListener("click", async function () {
            var nid = item.getAttribute("data-id");
            var link = item.getAttribute("data-link") || "";
            try {
              if (nid && StudeCoDB.markNotificationRead) await StudeCoDB.markNotificationRead(nid);
            } catch (e) {}
            refreshNotifBadge();
            closeNotifPanel();
            navigateFromNotifLink(link, {});
          });
        });
        panel.querySelectorAll("[data-fr]").forEach(function (btn) {
          btn.addEventListener("click", async function (ev) {
            ev.stopPropagation();
            try {
              await StudeCoDB.respondFriendRequest(btn.dataset.fr, btn.dataset.act === "accept");
              toast(btn.dataset.act === "accept" ? "Friend added" : "Request declined", "success");
              refreshNotifBadge();
              openNotifPanel();
              document.getElementById("notifBtn").click();
              setTimeout(function () { document.getElementById("notifBtn").click(); }, 50);
            } catch (err) { toast(err.message, "error"); }
          });
        });
      } catch (err) {
        panel.innerHTML = '<div style="padding:1rem">Could not load notifications. Check schema & RLS.</div>';
      }
    });
    document.addEventListener("click", function (e) {
      var panel = document.getElementById("notifPanel");
      var btn = document.getElementById("notifBtn");
      if (!panel || !panel.classList.contains("open")) return;
      if (panel.contains(e.target) || (btn && btn.contains(e.target))) return;
      closeNotifPanel();
    });
    document.addEventListener("click", function () {
      document.getElementById("notifPanel")?.classList.remove("open");
    });

    // First-time / cleared storage → public academic feed (not institution)
    // v2 key forces Public as the default academic feed (not programme)
    var _ffKey = "studeco_feed_filter_v2";
    var feedFilter = localStorage.getItem(_ffKey);
    if (!feedFilter || ["public", "institution", "programme", "bookmarks"].indexOf(feedFilter) < 0) {
      feedFilter = "public";
      try { localStorage.setItem(_ffKey, "public"); } catch (e) {}
    }
    var feedOffset = 0;
    var feedLoadingMore = false;
    var feedHasMore = true;

    // ========== HOME ==========
    async function renderHome() {
      pageTitle.textContent = "Home";
      contentArea.innerHTML =
        '<div id="homePromotedBanners" class="promoted-banner-strip" style="display:none"></div>' +
        '<div class="search-bar"><input id="globalSearch" placeholder="Search students or posts…" aria-label="Search"><button class="btn btn-primary btn-sm" id="doSearch" type="button">Search</button></div>' +
        '<div id="searchResults" style="display:none;margin-bottom:1rem"></div>' +
        '<div class="dash-grid"><div><div class="feed-card"><div class="feed-header"><strong>Academic feed</strong>' +
        '<button class="btn btn-primary composer-launch" id="openComposer" type="button">New post</button></div>' +
        '<div class="feed-filter-bar" style="padding:0.75rem 1.25rem 0">' +
        '<button type="button" data-f="public" class="' + (feedFilter === "public" ? "active" : "") + '">Public</button>' +
        '<button type="button" data-f="institution" class="' + (feedFilter === "institution" ? "active" : "") + '">My institution</button>' +
        '<button type="button" data-f="programme" class="' + (feedFilter === "programme" ? "active" : "") + '">My programme</button>' +
        '<button type="button" data-f="bookmarks" class="' + (feedFilter === "bookmarks" ? "active" : "") + '">Saved</button></div>' +
        '<div id="composer" style="display:none;padding:1rem 1.25rem;border-bottom:1px solid var(--border)">' +
        '<textarea id="postContent" rows="4" maxlength="5000" placeholder="Share a question, tip, resource or campus update…" style="width:100%;padding:0.75rem;border:1px solid var(--border);border-radius:8px;font-family:inherit;resize:vertical"></textarea>' +
        '<div class="composer-meta"><span id="postCharCount">0 / 5000</span><span class="composer-hint">Public posts may appear in discovery</span></div>' +
        '<div id="postImagePreview" style="display:none;margin-top:0.5rem"></div>' +
        '<div style="display:flex;gap:0.5rem;margin-top:0.75rem;flex-wrap:wrap;align-items:center">' +
        '<select id="postType" style="padding:0.4rem 0.6rem;border-radius:6px;border:1px solid var(--border)"><option value="discussion">Discussion</option><option value="question">Question</option><option value="resource">Resource</option><option value="update">Update</option></select>' +
        '<select id="postVis" style="padding:0.4rem 0.6rem;border-radius:6px;border:1px solid var(--border)"><option value="institution">Institution</option><option value="public">Public</option><option value="programme">Programme only</option></select>' +
        '<label class="btn btn-sm btn-outline" style="cursor:pointer;margin:0">Image<input type="file" id="postImage" accept="image/*" style="display:none"></label>' +
        '<button class="btn btn-sm btn-primary" id="submitPost" type="button">Post</button><button class="btn btn-sm btn-outline" id="cancelPost" type="button">Cancel</button></div></div>' +
        '<div id="feedList"><div class="empty-state">Loading feed…</div></div></div></div>' +
        '<div class="dash-rail">' +
        '<div class="widget"><h3>Your campus</h3>' +
        '<p class="rail-inst">' + escapeHtml(instLabel(user.institution)) + "</p>" +
        '<p class="rail-meta">' + escapeHtml(user.educationLevel === "secondary" ? "Secondary track" : "University track") + (user.programme ? (" · " + escapeHtml(user.programme)) : "") + "</p>" +
        '<div class="pulse-stats" id="campusPulseStats">' +
        '<div class="pulse-stat"><strong id="pulseTasks">—</strong><span>Open tasks</span></div>' +
        '<div class="pulse-stat"><strong id="pulseMsgs">—</strong><span>Unread</span></div>' +
        '<div class="pulse-stat"><strong id="pulseFriends">—</strong><span>Connections</span></div>' +
        '</div>' +
        '<div class="rail-links">' +
        '<button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'study\')">Study Hub</button>' +
        '<button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'planner\')">Planner</button>' +
        '<button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'messages\')">Messages</button>' +
        '<button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'communities\')">Communities</button>' +
        '<button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'marketplace\')">Marketplace</button>' +
        '<button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'opportunities\')">Opportunities</button>' +
        '</div></div></div></div>';

      async function loadHomeBanners() {
        var box = document.getElementById("homePromotedBanners");
        if (!box || !StudeCoDB.getPromotedBanners) return;
        try {
          var banners = await StudeCoDB.getPromotedBanners("home", user && user.educationLevel);
          if (!banners || !banners.length) {
            box.style.display = "none";
            box.innerHTML = "";
            return;
          }
          box.style.display = "grid";
          box.innerHTML = banners.slice(0, 2).map(function (b) {
            var ctaUrl = b.cta_url ? safeUrl(b.cta_url, "#") : "";
            var isExt = ctaUrl && /^https?:\/\//i.test(ctaUrl) && ctaUrl.indexOf("studeco.space") < 0;
            return '<article class="promoted-banner-card">' +
              '<div class="promoted-banner-copy">' +
              (b.badge ? '<span class="meta-kicker">' + escapeHtml(b.badge) + '</span>' : '') +
              '<h3>' + escapeHtml(b.title || "Campus update") + '</h3>' +
              (b.subtitle ? '<p>' + escapeHtml(b.subtitle) + '</p>' : '') +
              '</div>' +
              (ctaUrl && b.cta_label ? '<a class="btn btn-primary btn-sm" href="' + escapeHtml(ctaUrl) + '"' + (isExt ? ' target="_blank" rel="noopener"' : '') + '>' + escapeHtml(b.cta_label) + '</a>' : '') +
              '</article>';
          }).join("");
        } catch (e) {
          box.style.display = "none";
        }
      }
      window.__studecoRefreshBanners = loadHomeBanners;
      window.__studecoSoftRefreshFeed = function () {
        var composer = document.getElementById("composer");
        if (composer && composer.style.display === "block") return;
        if (document.getElementById("feedList")) loadFeed();
      };
      loadHomeBanners();
      (async function loadCampusPulse() {
        try {
          var tasksP = StudeCoDB.getTasks().catch(function () { return []; });
          var unreadP = StudeCoDB.unreadMessageCount().catch(function () { return 0; });
          var friendsP = StudeCoDB.getFriends().catch(function () { return []; });
          var res = await Promise.all([tasksP, unreadP, friendsP]);
          var openTasks = (res[0] || []).filter(function (t) { return !t.completed; }).length;
          var tEl = document.getElementById("pulseTasks");
          var mEl = document.getElementById("pulseMsgs");
          var fEl = document.getElementById("pulseFriends");
          if (tEl) tEl.textContent = String(openTasks);
          if (mEl) mEl.textContent = String(res[1] || 0);
          if (fEl) fEl.textContent = String((res[2] || []).length);
        } catch (e) {}
      })();

      document.querySelectorAll(".feed-filter-bar button").forEach(function (btn) {
        btn.onclick = function () {
          feedFilter = btn.dataset.f;
          localStorage.setItem("studeco_feed_filter_v2", feedFilter);
          document.querySelectorAll(".feed-filter-bar button").forEach(function (b) {
            b.classList.toggle("active", b.dataset.f === feedFilter);
          });
          loadFeed();
        };
      });
      document.getElementById("openComposer").onclick = function () {
        if (isFeatureEnabled("allow_create_post") === false) {
          toast("Posting is temporarily disabled by the platform admin", "error");
          return;
        }
        document.getElementById("composer").style.display = "block";
        try {
          var draft = localStorage.getItem("studeco_post_draft");
          if (draft && !document.getElementById("postContent").value) document.getElementById("postContent").value = draft;
        } catch (e) {}
      };
      document.getElementById("postContent").addEventListener("input", function () {
        var ccel = document.getElementById("postCharCount"); if (ccel) ccel.textContent = (this.value || "").length + " / 5000";
        try { localStorage.setItem("studeco_post_draft", document.getElementById("postContent").value); } catch (e) {}
      });
      document.getElementById("cancelPost").onclick = function () {
        document.getElementById("composer").style.display = "none";
        document.getElementById("postContent").value = "";
        document.getElementById("postImage").value = "";
        document.getElementById("postImagePreview").style.display = "none";
        document.getElementById("postImagePreview").innerHTML = "";
      };
      var pendingImageFile = null;
      document.getElementById("postImage").onchange = function (e) {
        pendingImageFile = e.target.files && e.target.files[0];
        var prev = document.getElementById("postImagePreview");
        if (!pendingImageFile) { prev.style.display = "none"; prev.innerHTML = ""; return; }
        var url = URL.createObjectURL(pendingImageFile);
        prev.style.display = "block";
        prev.innerHTML = '<img src="' + url + '" alt="Preview" style="max-height:160px;border-radius:8px;border:1px solid var(--border)"> <button type="button" class="btn btn-sm btn-outline" id="clearImg">Remove</button>';
        document.getElementById("clearImg").onclick = function () {
          pendingImageFile = null;
          document.getElementById("postImage").value = "";
          prev.style.display = "none"; prev.innerHTML = "";
        };
      };
      document.getElementById("submitPost").onclick = async function () {
        var btn = document.getElementById("submitPost");
        var content = document.getElementById("postContent").value.trim();
        if (!content && !pendingImageFile) return toast("Write something or add an image", "error");
        btn.disabled = true; btn.classList.add("is-loading");
        try {
          var imageUrl = null;
          if (pendingImageFile) {
            imageUrl = await StudeCoDB.uploadPostImage(pendingImageFile);
          }
          await StudeCoDB.createPost({
            content: content,
            postType: document.getElementById("postType").value,
            visibility: document.getElementById("postVis").value,
            imageUrl: imageUrl
          });
          document.getElementById("postContent").value = "";
          document.getElementById("postImage").value = "";
          pendingImageFile = null;
          document.getElementById("postImagePreview").style.display = "none";
          document.getElementById("postImagePreview").innerHTML = "";
          document.getElementById("composer").style.display = "none";
          try { localStorage.removeItem("studeco_post_draft"); } catch (e) {}
          toast("Posted", "success");
          // Refresh feed without full page navigation; keep filter and scroll top of list
          feedOffset = 0;
          loadFeed();
        } catch (e) { toast(e.message, "error"); }
        finally { btn.disabled = false; btn.classList.remove("is-loading"); }
      };
      document.getElementById("doSearch").onclick = runSearch;
      var searchTimer = null;
      document.getElementById("globalSearch").oninput = function () {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(runSearch, 350);
      };
      document.getElementById("globalSearch").onkeydown = function (e) { if (e.key === "Enter") runSearch(); };
      if (user.institution === "other_uni" || user.institution === "other_sec" || user.institution === "other") {
        var banner = document.createElement("div");
        banner.className = "card";
        banner.style.cssText = "margin-bottom:1rem;border-left:4px solid var(--accent)";
        banner.innerHTML = "<strong>Complete your school verification</strong><p style=\"font-size:0.9rem;color:var(--text-muted);margin:0.35rem 0\">Your institution is pending. Open Profile to request the correct school, or message an admin.</p>" +
          "<button type=\"button\" class=\"btn btn-sm btn-primary\" onclick=\"navigate('profile')\">Go to Profile</button>";
        contentArea.insertBefore(banner, contentArea.firstChild);
      }
      applyUploadFlagsIn(contentArea);
      loadFeed();
    }

    async function runSearch() {
      var q = document.getElementById("globalSearch").value.trim();
      var box = document.getElementById("searchResults");
      if (!q) { box.style.display = "none"; return; }
      box.style.display = "block";
      box.innerHTML = '<div class="card">Searching…</div>';
      try {
        var level = (user && user.educationLevel) ? user.educationLevel : null;
        var students = await StudeCoDB.searchStudents(q, level);
        var posts = await StudeCoDB.searchPosts(q, level);
        var trackLabel = (level === "secondary") ? "Secondary school" : (level === "university" ? "University" : "Your track");
        var html = '<div class="card"><h3 style="margin-bottom:0.75rem">Search results <span style="font-size:0.8rem;font-weight:500;color:var(--text-muted)">· ' + trackLabel + ' only</span></h3>';
        if (students.length) {
          html += "<strong>Students</strong><div style=\"margin:0.5rem 0 1rem\">";
          students.forEach(function (s) {
            html += '<div style="display:flex;align-items:center;gap:0.75rem;padding:0.5rem 0;cursor:pointer" onclick="viewProfile(\'' + s.id + '\')">' +
              avatarHtml(s.avatar_url, s.full_name, "sm") +
              "<div><div style=\"font-weight:600\">" + escapeHtml(s.full_name) + "</div>" +
              '<div style="font-size:0.8rem;color:var(--text-muted)">' + escapeHtml(instLabel(s.institution) || s.programme || "") + "</div></div></div>";
          });
          html += "</div>";
        }
        if (posts.length) {
          html += "<strong>Posts</strong>";
          posts.slice(0, 10).forEach(function (p) {
            var place = p.group_id ? "Group" : (p.visibility === "public" ? "Public feed" : (p.visibility === "programme" ? "Programme" : "Institution feed"));
            html += '<div style="padding:0.75rem 0;border-top:1px solid var(--border)">' +
              '<div style="display:flex;gap:0.5rem;align-items:center;margin-bottom:0.35rem;cursor:pointer" onclick="viewProfile(\'' + (p.author && p.author.id || "") + '\')">' +
              avatarHtml(p.author && p.author.avatar_url, p.author && p.author.full_name, "sm") +
              "<div><strong style=\"font-size:0.9rem\">" + escapeHtml((p.author && p.author.full_name) || "Student") + "</strong>" +
              '<div style="font-size:0.75rem;color:var(--text-muted)">' + escapeHtml(place) + " · " + escapeHtml(instLabel(p.institution) || "") + " · " + timeAgo(p.created_at) + "</div></div></div>" +
              '<div style="font-size:0.9rem">' + escapeHtml((p.content || "").slice(0, 160)) + "</div>" +
              '<div style="margin-top:0.5rem;display:flex;gap:0.5rem;flex-wrap:wrap">' +
              '<button type="button" class="btn btn-sm btn-outline sp-like" data-id="' + p.id + '">👍 Like</button>' +
              '<button type="button" class="btn btn-sm btn-primary sp-comments" data-id="' + p.id + '">Comment</button></div>' +
              '<div class="comments-box" id="comments-' + p.id + '" style="display:none;margin-top:0.5rem"></div></div>';
          });
        }
        if (!students.length && !posts.length) html += '<p style="color:var(--text-muted)">No results</p>';
        html += "</div>";
        box.innerHTML = html;
        box.querySelectorAll(".sp-like").forEach(function (btn) {
          btn.onclick = async function () {
            try { await StudeCoDB.toggleLike(btn.dataset.id); toast("Liked", "success"); }
            catch (e) { toast(e.message, "error"); }
          };
        });
        box.querySelectorAll(".sp-comments").forEach(function (btn) {
          btn.onclick = function () { toggleComments(btn.dataset.id); };
        });
      } catch (e) { box.innerHTML = '<div class="card">Search failed</div>'; }
    }

    async function loadFeed(opts) {
      opts = opts || {};
      var append = !!opts.append;
      var list = document.getElementById("feedList");
      if (!list) return;
      if (!append) {
        feedOffset = 0;
        feedHasMore = true;
        list.innerHTML = '<div class="empty-state">Loading feed…</div>';
      }

      try {
        if (feedFilter === "bookmarks") {
          var marks = await StudeCoDB.getMyBookmarks();
          if (!marks.length) {
            list.innerHTML = '<div class="empty-state"><p>No saved posts yet. Tap Save on a post to keep it here.</p></div>';
            return;
          }
          var posts = marks.map(function (m) { return m.post; }).filter(Boolean);
          renderFeedPosts(list, posts, {});
          return;
        }
        var posts = await StudeCoDB.getPosts({
          visibility: feedFilter === "bookmarks" ? "institution" : feedFilter,
          limit: 15,
          offset: append ? feedOffset : 0
        });
        if (!append && !posts.length) {
          list.innerHTML = '<div class="empty-state"><p>No posts yet. Be the first to share something useful.</p></div>';
          return;
        }
        if (append && !posts.length) {
          feedHasMore = false;
          var moreBtn = document.getElementById("loadMoreFeed");
          if (moreBtn) moreBtn.textContent = "No more posts";
          return;
        }
        feedOffset = (append ? feedOffset : 0) + posts.length;
        feedHasMore = posts.length >= 15;
        var ids = posts.map(function (p) { return p.id; });
        var reactions = await StudeCoDB.getMyReactionMap(ids);
        var bookmarks = await StudeCoDB.getBookmarkMap(ids);
        renderFeedPosts(list, posts, { reactions: reactions, bookmarks: bookmarks, append: append });
        var existingMore = document.getElementById("loadMoreFeed");
        if (existingMore) existingMore.remove();
        if (feedHasMore && feedFilter !== "bookmarks") {
          var wrap = document.createElement("div");
          wrap.style.cssText = "text-align:center;padding:1rem";
          wrap.innerHTML = '<button type="button" class="btn btn-outline btn-sm" id="loadMoreFeed">Load more</button>';
          list.parentNode.appendChild(wrap);
          document.getElementById("loadMoreFeed").onclick = function () {
            if (feedLoadingMore) return;
            feedLoadingMore = true;
            loadFeed({ append: true }).finally(function () { feedLoadingMore = false; });
          };
        }
      } catch (e) {
        console.error("loadFeed failed:", e);
        var msg = (e && e.message) ? escapeHtml(e.message) : "Please try again in a moment.";
        list.innerHTML = '<div class="empty-state"><p>Could not load feed.</p><p style="font-size:0.85rem;color:var(--text-muted);margin-top:0.35rem">' + msg + '</p></div>';
      }
    }

    function actionIcon(name) {
      var paths = {
        heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
        comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
        bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
        share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>'
      };
      return '<svg class="feed-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || "") + "</svg>";
    }

    function renderFeedPosts(list, posts, meta) {
      meta = meta || {};
      var reactions = meta.reactions || {};
      var bookmarks = meta.bookmarks || {};
      var canModerate = !!meta.canModerate;
      var groupId = meta.groupId || null;
      var html = posts.map(function (p) {
        if (!p) return "";
        var myRx = reactions[p.id];
        var bookmarked = !!bookmarks[p.id];
        var isAuthor = p.author && p.author.id === user.id;
        var imgSrc = p.image_url ? safeUrl(p.image_url, "") : "";
        var img = imgSrc
          ? '<div class="feed-image"><img src="' + escapeHtml(imgSrc) + '" alt="" loading="lazy"></div>'
          : "";
        var safeLink = p.link_url ? safeUrl(p.link_url, "") : "";
        var edited = p.edited_at ? ' · <span class="feed-edited">edited</span>' : "";
        var typeLabel = (p.post_type || "discussion").replace(/_/g, " ");
        return '<article class="feed-item" data-id="' + p.id + '">' +
          '<div class="feed-meta" data-author="' + escapeHtml((p.author && p.author.id) || "") + '">' +
          avatarHtml(p.author && p.author.avatar_url, p.author && p.author.full_name) +
          '<div><div class="feed-author">' + escapeHtml((p.author && p.author.full_name) || "Student") +
          verifiedBadgeHtml(p.author) +
          ' <span class="feed-type">' + escapeHtml(typeLabel) + "</span>" +
          (p.visibility === "public" ? ' <span class="badge badge-free">Public</span>' : "") +
          '</div><div class="feed-time">' + timeAgo(p.created_at) + edited + "</div></div></div>" +
          '<div class="feed-body">' + formatPostContent(p.content) +
          (safeLink ? '<div class="feed-link-row"><a class="post-link" href="' + escapeHtml(safeLink) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(p.link_url) + "</a></div>" : "") +
          "</div>" + img +
          '<div class="feed-actions">' +
          '<button type="button" class="fa-btn like-btn' + (myRx ? " active" : "") + '" data-id="' + p.id + '" title="Like">' +
          actionIcon("heart") + ' <span class="fa-count">' + (p.likes_count || 0) + "</span></button>" +
          '<button type="button" class="fa-btn comment-btn" data-id="' + p.id + '" title="Comment">' +
          actionIcon("comment") + ' <span class="fa-count">' + (p.comments_count || 0) + "</span></button>" +
          '<button type="button" class="fa-btn bookmark-btn' + (bookmarked ? " active" : "") + '" data-id="' + p.id + '" title="Save">' +
          actionIcon("bookmark") + " <span>" + (bookmarked ? "Saved" : "Save") + "</span></button>" +
          '<button type="button" class="fa-btn share-btn" data-id="' + p.id + '" title="Share">' +
          actionIcon("share") + " <span>Share</span></button>" +
          (!isAuthor ? '<button type="button" class="fa-btn report-post-btn" data-id="' + p.id + '" title="Report">Report</button>' : "") +
          (isAuthor ? '<button type="button" class="fa-btn edit-post-btn" data-id="' + p.id + '">Edit</button>' : "") +
          (isAuthor || canModerate ? '<button type="button" class="fa-btn del-post-btn" data-id="' + p.id + '">Remove</button>' : "") +
          "</div>" +
          '<div class="comments-box" id="comments-' + p.id + '" hidden></div></article>';
      }).join("");
      if (meta.append) list.insertAdjacentHTML("beforeend", html);
      else list.innerHTML = html;

      list.querySelectorAll(".feed-meta[data-author]").forEach(function (el) {
        el.style.cursor = "pointer";
        el.onclick = function () {
          var id = el.getAttribute("data-author");
          if (id) viewProfile(id);
        };
      });

      list.querySelectorAll(".like-btn").forEach(function (btn) {
        btn.onclick = async function () {
          var id = btn.dataset.id;
          var countEl = btn.querySelector(".fa-count");
          var n = parseInt(countEl ? countEl.textContent : "0", 10) || 0;
          var on = !btn.classList.contains("active");
          btn.classList.toggle("active", on);
          if (countEl) countEl.textContent = String(on ? n + 1 : Math.max(0, n - 1));
          try {
            await StudeCoDB.toggleLike(id, "like");
          } catch (e) {
            btn.classList.toggle("active", !on);
            if (countEl) countEl.textContent = String(n);
            toast(e.message, "error");
          }
        };
      });
      list.querySelectorAll(".comment-btn").forEach(function (btn) {
        btn.onclick = function () { toggleComments(btn.dataset.id); };
      });
      list.querySelectorAll(".bookmark-btn").forEach(function (btn) {
        btn.onclick = async function () {
          try {
            var on = await StudeCoDB.toggleBookmark(btn.dataset.id);
            btn.classList.toggle("active", on);
            var label = btn.querySelector("span:last-child");
            if (label) label.textContent = on ? "Saved" : "Save";
            toast(on ? "Saved" : "Removed from saved", "success");
          } catch (e) {
            toast(e.message || "Bookmarks require schema v6", "error");
          }
        };
      });
      list.querySelectorAll(".share-btn").forEach(function (btn) {
        btn.onclick = async function () {
          try {
            var res = await StudeCoDB.sharePost(btn.dataset.id);
            var shareUrl = (res && res.url) ? res.url : (((window.StudeCoConfig && (StudeCoConfig.SITE_URL || StudeCoConfig.OFFICIAL_WEBSITE)) || location.origin || "").replace(/\/$/, "") + "/post/" + encodeURIComponent(btn.dataset.id));
            if (navigator.clipboard && navigator.clipboard.writeText) {
              await navigator.clipboard.writeText(shareUrl);
              toast("Link copied", "success");
            } else {
              prompt("Copy link", shareUrl);
            }
          } catch (e) { toast(e.message, "error"); }
        };
      });
      list.querySelectorAll(".report-post-btn").forEach(function (btn) {
        btn.onclick = async function () {
          var reason = prompt("Why are you reporting this post? (spam, harassment, misinformation, other)");
          if (!reason || !String(reason).trim()) return;
          try {
            await StudeCoDB.submitReport({
              targetType: "post",
              targetId: btn.dataset.id,
              reason: String(reason).trim()
            });
            toast("Report submitted. Thank you.", "success");
          } catch (e) {
            toast(e.message || "Could not submit report", "error");
          }
        };
      });
      list.querySelectorAll(".del-post-btn").forEach(function (btn) {
        btn.onclick = async function () {
          if (!confirm("Remove this post?")) return;
          try {
            if (canModerate && groupId && StudeCoDB.adminDeletePost) {
              await StudeCoDB.adminDeletePost(btn.dataset.id, groupId);
            } else {
              await StudeCoDB.deletePost(btn.dataset.id);
            }
            toast("Post removed", "success");
            var item = list.querySelector('.feed-item[data-id="' + btn.dataset.id + '"]');
            if (item) item.remove();
          } catch (e) { toast(e.message, "error"); }
        };
      });
      list.querySelectorAll(".feed-body, .feed-open-post").forEach(function (el) {
        el.style.cursor = "pointer";
        el.onclick = function (e) {
          if (e.target.closest("a,button")) return;
          var item = el.closest(".feed-item");
          var id = item && item.getAttribute("data-id");
          if (id) {
            try { sessionStorage.setItem("studeco_pending_post_id", id); } catch (eS) {}
            location.href = "/post.html?id=" + encodeURIComponent(id);
          }
        };
      });
      list.querySelectorAll(".edit-post-btn").forEach(function (btn) {
        btn.onclick = async function () {
          var item = list.querySelector('.feed-item[data-id="' + btn.dataset.id + '"]');
          var body = item && item.querySelector(".feed-body");
          var current = body ? body.innerText : "";
          var next = await openEditModal({
            title: "Edit post",
            hint: "Refine your post for your campus. Keep it clear and respectful.",
            value: current,
            rows: 8,
            max: 5000
          });
          if (next == null) return;
          next = next.trim();
          if (!next) return toast("Post cannot be empty", "error");
          try {
            await StudeCoDB.updatePost(btn.dataset.id, next);
            if (body) body.innerHTML = formatPostContent(next);
            toast("Post updated", "success");
          } catch (e) { toast(e.message, "error"); }
        };
      });
    }

    async function toggleComments(postId) {
      var box = document.getElementById("comments-" + postId);
      if (!box) return;
      if (!box.hasAttribute("hidden") && box.style.display !== "none" && box.dataset.open === "1") {
        box.setAttribute("hidden", "");
        box.dataset.open = "0";
        box.style.display = "none";
        return;
      }
      box.removeAttribute("hidden");
      box.style.display = "block";
      box.dataset.open = "1";
      box.innerHTML = '<div class="comment-loading">Loading comments…</div>';
      try {
        var comments = await StudeCoDB.getComments(postId);
        renderCommentsPanel(box, postId, comments || []);
      } catch (e) {
        box.innerHTML = '<p class="comment-error">Could not load comments</p>';
      }
    }

    function renderCommentsPanel(box, postId, comments) {
      var all = comments || [];
      var byId = {};
      all.forEach(function (c) { byId[c.id] = c; });
      var roots = all.filter(function (c) { return !c.parent_id; });
      var byParent = {};
      all.forEach(function (c) {
        if (c.parent_id) {
          (byParent[c.parent_id] = byParent[c.parent_id] || []).push(c);
        }
      });
      var MAX_DEPTH = 5;
      function renderComment(c, depth) {
        var authorId = (c.author && c.author.id) || c.author_id || "";
        var authorName = (c.author && c.author.full_name) || "Student";
        var replies = byParent[c.id] || [];
        var parentAuthor = "";
        if (c.parent_id && byId[c.parent_id]) {
          var pa = byId[c.parent_id].author;
          parentAuthor = (pa && pa.full_name) || "comment";
        }
        var html = '<div class="comment' + (depth ? " comment-reply" : "") + '" data-cid="' + c.id + '" style="margin-left:' + (depth * 1.1) + 'rem">' +
          '<button type="button" class="comment-avatar-btn" data-uid="' + escapeHtml(authorId) + '" title="View profile">' +
          avatarHtml(c.author && c.author.avatar_url, authorName, "sm") +
          "</button>" +
          '<div class="comment-body">' +
          '<button type="button" class="comment-author-btn" data-uid="' + escapeHtml(authorId) + '">' +
          escapeHtml(authorName) + verifiedBadgeHtml(c.author) + "</button>" +
          (parentAuthor ? '<span class="comment-replying-to">↳ reply to ' + escapeHtml(parentAuthor) + "</span>" : "") +
          '<span class="comment-text">' + formatPostContent(c.content) + "</span>" +
          '<div class="comment-meta">' +
          (depth < MAX_DEPTH ? '<button type="button" class="reply-btn" data-parent="' + c.id + '" data-name="' + escapeHtml(authorName) + '">Reply</button>' : "") +
          '<span class="comment-time">' + timeAgo(c.created_at) + "</span>" +
          "</div></div></div>";
        replies.forEach(function (r) { html += renderComment(r, depth + 1); });
        return html;
      }
      var listHtml = roots.map(function (c) { return renderComment(c, 0); }).join("") ||
        '<p class="comment-empty">No comments yet — be the first</p>';
      box.innerHTML = '<div class="comments-list">' + listHtml + "</div>" +
        '<div class="comment-reply-banner" id="cmt-banner-' + postId + '" hidden></div>' +
        '<div class="comment-composer">' +
        '<input type="text" id="cmt-' + postId + '" placeholder="Write a comment…" autocomplete="off">' +
        '<input type="hidden" id="cmt-parent-' + postId + '" value="">' +
        '<button class="btn btn-sm btn-primary" type="button" data-submit-cmt="' + postId + '">Send</button></div>';

      box.querySelectorAll(".comment-avatar-btn, .comment-author-btn").forEach(function (btn) {
        btn.onclick = function () {
          var uid = btn.getAttribute("data-uid");
          if (uid) viewProfile(uid);
        };
      });
      box.querySelectorAll(".reply-btn").forEach(function (btn) {
        btn.onclick = function () {
          var parentId = btn.getAttribute("data-parent");
          var name = btn.getAttribute("data-name") || "comment";
          var hid = document.getElementById("cmt-parent-" + postId);
          var input = document.getElementById("cmt-" + postId);
          var banner = document.getElementById("cmt-banner-" + postId);
          if (hid) hid.value = parentId;
          if (input) { input.placeholder = "Reply to " + name + "…"; input.focus(); }
          if (banner) {
            banner.hidden = false;
            banner.innerHTML = 'Replying to <strong>' + escapeHtml(name) + '</strong> <button type="button" class="cmt-cancel-reply" data-pid="' + postId + '">Cancel</button>';
            var cancel = banner.querySelector(".cmt-cancel-reply");
            if (cancel) cancel.onclick = function () {
              if (hid) hid.value = "";
              if (input) input.placeholder = "Write a comment…";
              banner.hidden = true;
            };
          }
        };
      });
      var sendBtn = box.querySelector("[data-submit-cmt]");
      if (sendBtn) sendBtn.onclick = function () { submitComment(postId); };
      var input = document.getElementById("cmt-" + postId);
      if (input) {
        input.onkeydown = function (e) {
          if (e.key === "Enter") { e.preventDefault(); submitComment(postId); }
        };
      }
    }

    window.submitComment = async function (postId) {
      if (isFeatureEnabled("allow_comments") === false) {
        toast("Comments are temporarily disabled by the platform admin", "error");
        return;
      }
      var input = document.getElementById("cmt-" + postId);
      var parentEl = document.getElementById("cmt-parent-" + postId);
      var text = input && input.value ? input.value.trim() : "";
      if (!text) return;
      var parentId = parentEl && parentEl.value ? parentEl.value : null;
      var box = document.getElementById("comments-" + postId);
      try {
        await StudeCoDB.addComment(postId, text, parentId);
        input.value = "";
        if (parentEl) parentEl.value = "";
        input.placeholder = "Write a comment…";
        var banner = document.getElementById("cmt-banner-" + postId);
        if (banner) banner.hidden = true;
        // Refresh comments panel only — no full feed reload
        var comments = await StudeCoDB.getComments(postId);
        if (box) renderCommentsPanel(box, postId, comments || []);
        // Optimistic comment count bump
        var item = document.querySelector('.feed-item[data-id="' + postId + '"]');
        if (item) {
          var cBtn = item.querySelector(".comment-btn .fa-count");
          if (cBtn) cBtn.textContent = String((parseInt(cBtn.textContent, 10) || 0) + 1);
        }
      } catch (e) { toast(e.message, "error"); }
    };

    window.viewProfile = async function (userId) {
      if (!userId) return;
      pageTitle.textContent = "Profile";
      contentArea.innerHTML = '<button type="button" class="back-btn" id="profileBackBtn">← Back</button><div class="card"><div class="empty-state">Loading profile…</div></div>';
      document.getElementById("profileBackBtn")?.addEventListener("click", function () {
        if (window.history.length > 1 && document.referrer) history.back();
        else navigate(window.STUDECO_PAGE || "home", { forceInPage: true });
      });
      try {
        var p = await StudeCoDB.getPublicProfile(userId);
        if (!p) {
          contentArea.innerHTML = '<div class="card"><div class="empty-state"><p>This profile is private or not found</p></div></div>';
          return;
        }
        var fs = await StudeCoDB.getFriendshipStatus(userId);
        var isSelf = userId === user.id;
        var friendBtn = "";
        if (!isSelf) {
          if (!fs) friendBtn = '<button class="btn btn-primary btn-sm" id="btnFriend">Add friend</button>';
          else if (fs.status === "pending" && fs.requester_id === user.id) friendBtn = '<button class="btn btn-outline btn-sm" disabled>Request sent</button>';
          else if (fs.status === "pending") friendBtn = '<button class="btn btn-primary btn-sm" id="btnAcceptFr">Accept request</button>';
          else if (fs.status === "accepted") friendBtn = '<button class="btn btn-outline btn-sm" disabled>Friends</button>';
          else if (fs.status === "blocked") friendBtn = '<button class="btn btn-outline btn-sm" disabled>Blocked</button>';
        }
        var profileUrl = "https://studeco.space/profile/" + encodeURIComponent(userId);
        var profileAppUrl = "studeco://profile/" + encodeURIComponent(userId);
        contentArea.innerHTML =
          '<button type="button" class="back-btn" id="profileBackBtn2">← Back</button>' +
          '<div class="card" style="max-width:580px"><div style="display:flex;gap:1.25rem;align-items:center;flex-wrap:wrap">' +
          avatarHtml(p.avatar_url, p.full_name, "lg") +
          "<div><h2 style=\"font-size:1.35rem\">" + escapeHtml(p.full_name) + verifiedBadgeHtml(p) + "</h2>" +
          '<p style="color:var(--text-muted)">' + escapeHtml(p.programme || "") + "</p>" +
          '<p style="font-size:0.85rem;color:var(--text-muted)">' + escapeHtml(instLabel(p.institution)) + " · " + (p.education_level === "secondary" ? "Secondary" : "University") + "</p>" +
          (p ? '<p style="font-size:0.8rem;margin-top:0.25rem"><span class="online-dot' + (isPeerActive(p) ? " on" : "") + '"></span>' + formatPresenceLabel(p) + "</p>" : "") +
          "</div></div>" +
          (p.bio ? '<p style="margin-top:1rem">' + escapeHtml(p.bio) + "</p>" : "") +
          '<div class="profile-card-actions" style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:1.1rem">' + friendBtn +
          (!isSelf ? '<button class="btn btn-outline btn-sm" id="btnMsg">Send message</button><button class="btn btn-outline btn-sm" id="btnBlock">Block</button><button class="btn btn-outline btn-sm" id="btnReportUser">Report</button>' : "") +
          '<button class="btn btn-outline btn-sm" id="btnCopyPubProfile">Copy link</button>' +
          '<a class="btn btn-outline btn-sm" href="' + escapeHtml(profileAppUrl) + '">Open in app</a>' +
          "</div></div>";
        document.getElementById("profileBackBtn2")?.addEventListener("click", function () {
          if (window.history.length > 1 && document.referrer) history.back();
          else navigate(window.STUDECO_PAGE || "home", { forceInPage: true });
        });
        document.getElementById("btnCopyPubProfile")?.addEventListener("click", function () {
          copyTextToClipboard(profileUrl, "Profile link copied");
        });
        document.getElementById("btnFriend")?.addEventListener("click", async function () {
          try { await StudeCoDB.sendFriendRequest(userId); toast("Connection request sent", "success"); viewProfile(userId); }
          catch (e) { toast(e.message, "error"); }
        });
        document.getElementById("btnAcceptFr")?.addEventListener("click", async function () {
          try { await StudeCoDB.respondFriendRequest(fs.id, true); toast("You are now connected", "success"); viewProfile(userId); }
          catch (e) { toast(e.message, "error"); }
        });
        document.getElementById("btnMsg")?.addEventListener("click", async function () {
          try {
            toast("Opening chat…");
            var conv = await StudeCoDB.startDirectConversation(userId);
            var cid = conv && (conv.id || conv);
            if (!cid) throw new Error("Could not start conversation");
            location.href = "messages.html#conv:" + encodeURIComponent(cid);
          } catch (e) { toast(e.message, "error"); }
        });
        document.getElementById("btnBlock")?.addEventListener("click", async function () {
          if (!confirm("Block this user?")) return;
          try { await StudeCoDB.blockUser(userId); toast("User blocked", "success"); navigate("home"); }
          catch (e) { toast(e.message, "error"); }
        });
        document.getElementById("btnReportUser")?.addEventListener("click", async function () {
          var reason = prompt("Reason for reporting this profile:");
          if (!reason || !String(reason).trim()) return;
          try { await StudeCoDB.submitReport({ targetType: "user", targetId: userId, reason: String(reason).trim() }); toast("Report submitted", "success"); }
          catch (e) { toast(e.message, "error"); }
        });
      } catch (e) {
        contentArea.innerHTML = '<div class="card"><p>Failed to load profile</p></div>';
      }
    };

    // ========== COMMUNITIES ==========
    async function renderCommunities() {
      pageTitle.textContent = "Communities";
      window.__studecoRefreshCommunities = function () {
        if (!document.getElementById("groupForm") || document.getElementById("groupForm").style.display === "block") return;
        if (document.getElementById("groupsGrid")) renderCommunities();
      };
      contentArea.innerHTML =
        '<div class="page-hero-card"><h2>Study communities</h2><p>Discover public & institution groups for ' +
        (user.educationLevel === "secondary" ? "secondary school" : "university") +
        " students. Search, join, or create your own.</p></div>" +
        '<div id="groupInviteInbox" class="card" style="margin-bottom:1rem;display:none"></div>' +
        '<div class="card" style="margin-bottom:1.25rem">' +
        '<div class="group-search-bar">' +
        '<input id="groupSearch" type="search" placeholder="Search public communities by name…" autocomplete="off">' +
        '<button class="btn btn-outline btn-sm" type="button" id="btnSearchGroups">Search</button>' +
        '<button class="btn btn-primary btn-sm" id="btnNewGroup">+ Create community</button></div>' +
        '<div id="newGroupForm" class="friendly-form" style="display:none;margin-top:1rem;padding-top:1rem;border-top:1px solid var(--border)">' +
        '<div class="form-group"><label>Community name</label><input id="gName" placeholder="e.g. Anatomy Year 2"></div>' +
        '<div class="form-group"><label>Description</label><textarea id="gDesc" placeholder="What is this community about?"></textarea></div>' +
        '<div class="form-row"><div class="form-group"><label>Type</label><select id="gType"><option value="study">Study group</option><option value="subject">Subject</option><option value="programme">Programme</option><option value="project">Project</option><option value="social">Social / interest</option></select></div>' +
        '<div class="form-group"><label>Visibility</label><select id="gVis"><option value="public">Public (anyone can find)</option><option value="institution">My institution only</option></select></div></div>' +
        '<div class="form-row"><div class="form-group"><label>Join approval</label><select id="gApproval"><option value="false">Open join</option><option value="true">Require approval</option></select></div>' +
        '<div class="form-group"><label>Institution-level</label><select id="gInst"><option value="false">No</option><option value="true">Yes (extra moderation)</option></select></div></div>' +
        '<div class="form-group"><label>Community rules (optional)</label><textarea id="gRules" rows="2" placeholder="Be respectful. Stay on topic. No spam…"></textarea></div>' +
        '<button class="btn btn-primary btn-sm" id="submitGroup">Create community</button> <button class="btn btn-outline btn-sm" id="cancelGroup">Cancel</button></div></div>' +
        '<div class="group-type-filters" id="groupTypeFilters">' +
        '<button type="button" class="chip active" data-type="all">All</button>' +
        '<button type="button" class="chip" data-type="study">Study</button>' +
        '<button type="button" class="chip" data-type="subject">Subject</button>' +
        '<button type="button" class="chip" data-type="programme">Programme</button>' +
        '<button type="button" class="chip" data-type="project">Project</button>' +
        '<button type="button" class="chip" data-type="social">Social</button></div>' +
        '<h3 style="margin:0.5rem 0 0.75rem;font-size:1rem">Suggested for you</h3>' +
        '<div id="suggestedGroups" class="suggested-groups"><div class="empty-state" style="padding:0.5rem">Loading suggestions…</div></div>' +
        '<h3 style="margin:1.25rem 0 0.75rem;font-size:1rem">All communities</h3>' +
        '<div id="groupsList" class="features-grid"><div class="empty-state">Loading…</div></div>';

      document.getElementById("btnNewGroup").onclick = function () {
        if (isFeatureEnabled("allow_create_community") === false || isFeatureEnabled("communities") === false) {
          toast("Creating communities is temporarily disabled by the platform admin", "error");
          return;
        }
        document.getElementById("newGroupForm").style.display = "block";
      };
      document.getElementById("cancelGroup").onclick = function () { document.getElementById("newGroupForm").style.display = "none"; };

      // Pending group invitations inbox
      (async function loadGroupInvites() {
        var box = document.getElementById("groupInviteInbox");
        if (!box || !StudeCoDB.getMyGroupInvitations) return;
        try {
          var invs = await StudeCoDB.getMyGroupInvitations();
          if (!invs || !invs.length) { box.style.display = "none"; return; }
          box.style.display = "block";
          box.innerHTML = '<h3 style="margin:0 0 0.75rem;font-size:1.05rem">Group invitations (' + invs.length + ")</h3>" +
            invs.map(function (inv) {
              var g = inv.group || {};
              var inviter = inv.inviter || {};
              return '<div class="group-invite-row" data-iid="' + escapeHtml(inv.id) + '">' +
                (g.avatar_url ? '<img class="group-avatar-circle" style="width:40px;height:40px;margin:0" src="' + escapeHtml(g.avatar_url) + '" alt="">' : '<div class="feature-icon" style="width:40px;height:40px;font-size:1rem;margin:0">👥</div>') +
                '<div style="flex:1;min-width:0"><strong>' + escapeHtml(g.name || "Group") + "</strong>" +
                '<div style="font-size:0.8rem;color:var(--text-muted)">Invited by ' + escapeHtml(inviter.full_name || "a friend") + "</div></div>" +
                '<button type="button" class="btn btn-sm btn-primary inv-accept" data-id="' + escapeHtml(inv.id) + '">Accept</button>' +
                '<button type="button" class="btn btn-sm btn-outline inv-decline" data-id="' + escapeHtml(inv.id) + '">Decline</button></div>';
            }).join("");
          box.querySelectorAll(".inv-accept").forEach(function (btn) {
            btn.onclick = async function () {
              try {
                var res = await StudeCoDB.respondGroupInvitation(btn.dataset.id, true);
                toast("Joined group!", "success");
                if (res && res.groupId) openGroup(res.groupId);
                else renderCommunities();
              } catch (e) { toast(e.message, "error"); }
            };
          });
          box.querySelectorAll(".inv-decline").forEach(function (btn) {
            btn.onclick = async function () {
              try {
                await StudeCoDB.respondGroupInvitation(btn.dataset.id, false);
                toast("Invitation declined", "success");
                renderCommunities();
              } catch (e) { toast(e.message, "error"); }
            };
          });
        } catch (e) { box.style.display = "none"; }
      })();

      document.getElementById("submitGroup").onclick = async function () {
        var name = document.getElementById("gName").value.trim();
        if (!name) return toast("Name required", "error");
        try {
          await StudeCoDB.createGroup({
            name: name,
            description: document.getElementById("gDesc").value.trim(),
            groupType: document.getElementById("gType").value,
            requiresApproval: document.getElementById("gApproval").value === "true",
            isInstitutionLevel: document.getElementById("gInst").value === "true" || document.getElementById("gVis").value === "institution",
            visibility: document.getElementById("gVis").value,
          rules: (document.getElementById("gRules") && document.getElementById("gRules").value || "").trim()
          });
          toast("Group created!", "success");
          renderCommunities();
        } catch (e) { toast(e.message, "error"); }
      };
      function paintGroups(groups, myIds) {
        var list = document.getElementById("groupsList");
        if (!groups.length) {
          list.innerHTML = '<div class="empty-state"><div class="icon">👥</div><p>No groups match. Create the first one!</p></div>';
          return;
        }
        list.innerHTML = groups.map(function (g) {
          var member = myIds[g.id];
          var vis = g.visibility === "institution" || g.is_institution_level ? "Institution" : (g.is_private ? "Private" : "Public");
          var memberCount = (g.members && g.members[0] && (g.members[0].count || g.members[0].count === 0) ? g.members[0].count : (g.member_count || null));
          return '<div class="feature-card group-dir-card" style="cursor:pointer" onclick="openGroup(\'' + g.id + '\')">' +
            (g.avatar_url
              ? '<img class="group-card-avatar" src="' + escapeHtml(g.avatar_url) + '" alt="">'
              : '<div class="group-card-avatar group-card-avatar-fallback">' + escapeHtml((g.name || "G").charAt(0).toUpperCase()) + "</div>") +
            '<div class="group-card-body"><h3>' + escapeHtml(g.name) + "</h3>" +
            "<p>" + escapeHtml((g.description || "No description").slice(0, 140)) + ((g.description || "").length > 140 ? "…" : "") + "</p>" +
            '<p class="group-card-meta">' +
            '<span class="group-type-badge">' + escapeHtml(vis) + "</span> " +
            '<span class="group-type-badge muted">' + escapeHtml(g.group_type || "study") + "</span>" +
            (g.requires_approval || g.is_institution_level ? ' <span class="group-type-badge warn">Approval</span>' : "") +
            (memberCount != null ? " · " + memberCount + " members" : "") +
            "</p>" +
            (member
              ? '<span class="badge badge-new">Joined' + (member === "admin" ? " · Admin" : member === "moderator" ? " · Mod" : "") + "</span>"
              : '<button class="btn btn-sm btn-primary" onclick="event.stopPropagation();joinGroupAct(\'' + g.id + '\')">Join</button>') +
            "</div></div>";
        }).join("");
      }
      try {
        var groups = await StudeCoDB.getGroups({ educationLevel: user.educationLevel });
        var my = await StudeCoDB.myGroups();
        var myIds = {};
        my.forEach(function (g) { myIds[g.id] = g.myRole; });
        paintGroups(groups, myIds);

        var activeType = "all";
        document.querySelectorAll("#groupTypeFilters .chip").forEach(function (chip) {
          chip.onclick = function () {
            activeType = chip.getAttribute("data-type") || "all";
            document.querySelectorAll("#groupTypeFilters .chip").forEach(function (c) {
              c.classList.toggle("active", c === chip);
            });
            var filtered = activeType === "all" ? groups : (groups || []).filter(function (g) {
              return (g.group_type || "study") === activeType;
            });
            paintGroups(filtered, myIds);
          };
        });

        // Suggested: up to 10 groups user hasn't joined (trending / first open ones)
        var sug = document.getElementById("suggestedGroups");
        var candidates = (groups || []).filter(function (g) { return !myIds[g.id]; }).slice(0, 10);
        if (!candidates.length) {
          sug.innerHTML = '<p style="color:var(--text-muted);font-size:0.9rem">You are already in the main groups, or none exist yet.</p>';
        } else {
          sug.innerHTML = candidates.map(function (g) {
            return '<div class="suggested-group-card">' +
              "<strong>" + escapeHtml(g.name) + "</strong>" +
              '<div style="font-size:0.8rem;color:var(--text-muted);margin:0.35rem 0">' + escapeHtml((g.description || "").slice(0, 80)) + "</div>" +
              '<button class="btn btn-sm btn-primary" type="button" onclick="joinGroupAct(\'' + g.id + "')\">Join</button> " +
              '<button class="btn btn-sm btn-outline" type="button" onclick="openGroup(\'' + g.id + "')\">View</button></div>";
          }).join("");
        }
        function runSearch() {
          var q = (document.getElementById("groupSearch").value || "").trim().toLowerCase();
          if (!q) { paintGroups(groups, myIds); return; }
          var filtered = groups.filter(function (g) {
            return (g.name || "").toLowerCase().indexOf(q) >= 0 || (g.description || "").toLowerCase().indexOf(q) >= 0;
          });
          paintGroups(filtered, myIds);
        }
        document.getElementById("btnSearchGroups").onclick = runSearch;
        document.getElementById("groupSearch").onkeydown = function (e) {
          if (e.key === "Enter") runSearch();
        };
      } catch (e) {
        document.getElementById("groupsList").innerHTML = '<div class="empty-state"><p>Could not load groups</p></div>';
      }
    }

    window.joinGroupAct = async function (id) {
      try {
        var r = await StudeCoDB.joinGroup(id);
        toast(r.pending ? "Join request sent – awaiting approval" : "Joined group!", "success");
        renderCommunities();
      } catch (e) { toast(e.message, "error"); }
    };

    window.openGroup = async function (groupId) {
      pageTitle.textContent = "Group";
      contentArea.innerHTML = '<button type="button" class="back-btn" onclick="navigate(\'communities\', { forceInPage: true })">← Back to communities</button><div class="empty-state">Loading group…</div>';
      try {
        var g = await StudeCoDB.getGroup(groupId);
        if (!g) {
          contentArea.innerHTML = '<div class="card group-locked"><p>Group not found</p><button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'communities\')">Back</button></div>';
          return;
        }
        var members = await StudeCoDB.getGroupMembers(groupId);
        var membership = await StudeCoDB.isGroupMember(groupId);
        var isAdmin = membership && (membership.role === "admin" || membership.role === "moderator");
        var isMember = !!membership;

        var shareUrl = ((window.StudeCoConfig && (StudeCoConfig.SITE_URL || StudeCoConfig.OFFICIAL_WEBSITE)) || location.origin || "").replace(/\/$/, "") + "/group/" + encodeURIComponent(groupId);
        var groupAppUrl = "studeco://group/" + encodeURIComponent(groupId);
        var groupImg = safeUrl(g.cover_url || g.icon_url || g.avatar_url || "", "");
        contentArea.innerHTML =
          '<div class="group-hero">' +
          (groupImg ? '<img src="' + escapeHtml(groupImg) + '" alt="" class="group-hero-avatar">' : "") +
          '<h2 style="font-size:1.5rem;margin-bottom:0.35rem">' + escapeHtml(g.name) + "</h2>" +
          "<p style=\"opacity:0.9\">" + escapeHtml(g.description || "") + "</p>" +
          '<p style="font-size:0.85rem;margin-top:0.5rem;opacity:0.8">' + members.length + " members · " + escapeHtml(g.group_type || "community") +
          (g.requires_approval ? " · Approval required" : "") +
          (g.is_private ? " · Private" : "") +
          (g.visibility === "institution" || g.is_institution_level ? " · Institution" : " · Public") + "</p>" +
          (g.rules ? '<p style="font-size:0.85rem;margin-top:0.5rem;opacity:0.85">Rules: ' + escapeHtml(g.rules) + "</p>" : "") +
          '<div style="margin-top:1rem;display:flex;flex-wrap:wrap;gap:0.5rem">' +
          (isMember
            ? '<button class="btn btn-sm" type="button" style="background:rgba(255,255,255,0.2);color:white;border:none" onclick="leaveGroupAct(\'' + groupId + "')\">Leave</button>"
            : '<button class="btn btn-sm" type="button" style="background:white;color:var(--primary)" onclick="joinGroupAct(\'' + groupId + "')\">" + (g.requires_approval ? "Request to join" : "Join group") + "</button>") +
          ' <button class="btn btn-sm" type="button" style="background:rgba(255,255,255,0.2);color:white;border:none" id="btnShareGroup">Copy link</button>' +
          ' <a class="btn btn-sm" style="background:rgba(255,255,255,0.2);color:white;border:none;text-decoration:none" href="' + escapeHtml(groupAppUrl) + '">Open in app</a>' +
          ' <button class="btn btn-sm" type="button" style="background:rgba(255,255,255,0.2);color:white;border:none" onclick="navigate(\'communities\')">← Back</button></div></div>';
        setTimeout(function () {
          var sb = document.getElementById("btnShareGroup");
          if (sb) sb.onclick = function () {
            if (navigator.share) {
              navigator.share({ title: g.name, text: g.description || "Join this Stude-Co group", url: shareUrl }).catch(function () {});
            } else {
              copyTextToClipboard(shareUrl, "Group link copied");
            }
          };
        }, 0);

        if (!isMember) {
          contentArea.innerHTML +=
            '<div class="card group-locked" style="margin-top:1rem">' +
            '<h3 style="margin-bottom:0.5rem">Members only</h3>' +
            '<p style="color:var(--text-muted);margin-bottom:1rem">Join this community to see posts, resources, and discussions.</p>' +
            '<button class="btn btn-primary btn-sm" type="button" onclick="joinGroupAct(\'' + groupId + "')\">" +
            (g.requires_approval ? "Request membership" : "Join to enter") + "</button></div>";
          return;
        }

        var requests = isAdmin ? await StudeCoDB.getJoinRequests(groupId) : [];
        var posts = await StudeCoDB.getPosts({ groupId: groupId, limit: 20 });
        var resources = await StudeCoDB.getResources({ groupId: groupId });
        var flags = {};
        try { flags = await StudeCoDB.getFeatureFlags(); } catch (e) {}

        contentArea.innerHTML +=
          '<div class="group-tabs">' +
          '<button type="button" class="active" data-tab="posts">Posts</button>' +
          '<button type="button" data-tab="polls">Polls</button>' +
          '<button type="button" data-tab="resources">Resources</button>' +
          '<button type="button" data-tab="members">Members</button>' +
          '<button type="button" data-tab="invite">Invite</button>' +
          (isAdmin ? '<button type="button" data-tab="requests">Requests' + (requests.length ? " (" + requests.length + ")" : "") + "</button>" : "") +
          (isAdmin ? '<button type="button" data-tab="settings">Settings</button>' : "") +
          '</div><div id="groupTabContent"></div>';

        function showTab(tab) {
          document.querySelectorAll(".group-tabs button").forEach(function (b) {
            b.classList.toggle("active", b.dataset.tab === tab);
          });
          var box = document.getElementById("groupTabContent");
          if (tab === "posts") {
            var composer = '<div class="card" style="margin-bottom:1rem">' +
              '<textarea id="gPost" rows="2" placeholder="Share with the group…" style="width:100%;padding:0.75rem;border:1px solid var(--border);border-radius:8px"></textarea>' +
              '<div style="display:flex;gap:0.5rem;margin-top:0.5rem;flex-wrap:wrap;align-items:center">' +
              (flags.uploads_posts !== false ? '<label class="btn btn-outline btn-sm" style="cursor:pointer;margin:0">Photo<input type="file" id="gPostImg" accept="image/*" style="display:none"></label>' : "") +
              '<button type="button" class="btn btn-primary btn-sm" id="gPostBtn">Post</button></div></div>';
            var feedWrap = document.createElement("div");
            feedWrap.id = "groupFeedList";
            box.innerHTML = composer;
            box.appendChild(feedWrap);
            if (!posts || !posts.length) {
              feedWrap.innerHTML = '<div class="empty-state"><p>No posts in this group yet</p></div>';
            } else {
              renderFeedPosts(feedWrap, posts, { reactions: {}, bookmarks: {}, canModerate: isAdmin, groupId: groupId });
            }
            var gPostBtnEl = document.getElementById("gPostBtn");
            if (gPostBtnEl) gPostBtnEl.onclick = async function () {
              var gText = document.getElementById("gPost").value.trim();
              var fileEl = document.getElementById("gPostImg");
              var file = fileEl && fileEl.files && fileEl.files[0];
              if (!gText && !file) return toast("Write something", "error");
              try {
                var imageUrl = null;
                if (file) imageUrl = await StudeCoDB.uploadPostImage(file);
                await StudeCoDB.createPost({ content: gText || " ", visibility: "institution", groupId: groupId, imageUrl: imageUrl });
                toast("Posted", "success");
                openGroup(groupId);
              } catch (e) { toast(e.message, "error"); }
            };

          } else if (tab === "resources") {
            box.innerHTML = (isMember ? '<div class="card" style="margin-bottom:1rem"><input id="grTitle" placeholder="Resource title" style="width:100%;padding:0.6rem;margin-bottom:0.5rem;border:1px solid var(--border);border-radius:8px">' +
              '<input id="grLink" placeholder="Link (optional)" style="width:100%;padding:0.6rem;margin-bottom:0.5rem;border:1px solid var(--border);border-radius:8px">' +
              '<button type="button" class="btn btn-sm btn-primary" id="grAdd">Add resource</button></div>' : "") +
              (resources || []).map(function (r) {
                return '<div class="resource-card" style="margin-bottom:0.5rem"><strong>' + escapeHtml(r.title) + "</strong>" +
                  (r.file_url ? ' <a href="' + escapeHtml(r.file_url) + '" target="_blank" rel="noopener">Open</a>' : "") +
                  '<div style="font-size:0.85rem;color:var(--text-muted)">' + escapeHtml(r.description || "") + "</div></div>";
              }).join("") || '<div class="empty-state"><p>No resources yet</p></div>';
            document.getElementById("grAdd") && (document.getElementById("grAdd").onclick = async function () {
              var title = document.getElementById("grTitle").value.trim();
              if (!title) return toast("Title required", "error");
              try {
                await StudeCoDB.createResource({ title: title, description: document.getElementById("grLink").value.trim(), file_url: document.getElementById("grLink").value.trim() || null, groupId: groupId });
                toast("Resource added", "success");
                openGroup(groupId);
              } catch (e) { toast(e.message, "error"); }
            });
          } else if (tab === "polls") {
            box.innerHTML = '<div class="empty-state">Loading polls…</div>';
            (async function () {
              try {
                var polls = await StudeCoDB.getGroupPolls(groupId);
                var html = '<div class="card friendly-form" style="margin-bottom:1rem">' +
                  '<h3 style="margin:0 0 0.75rem;font-size:1rem">Create a poll</h3>' +
                  '<div class="form-group"><label>Question</label><input id="pollQ" placeholder="e.g. Best time for study session?"></div>' +
                  '<div class="form-group"><label>Options (one per line, min 2)</label><textarea id="pollOpts" rows="3" placeholder="Option A\nOption B\nOption C"></textarea></div>' +
                  '<button type="button" class="btn btn-primary btn-sm" id="pollCreate">Create poll</button></div>' +
                  '<div id="pollList"></div>';
                box.innerHTML = html;
                function renderPollCards(list) {
                  var el = document.getElementById("pollList");
                  if (!list.length) {
                    el.innerHTML = '<div class="empty-state"><p>No polls yet. Create the first one!</p></div>';
                    return;
                  }
                  el.innerHTML = list.map(function (p) {
                    var opts = p.options || [];
                    var total = p.totalVotes || 0;
                    var optsHtml = opts.map(function (o, i) {
                      var cnt = (p.voteCounts && p.voteCounts[i]) || 0;
                      var pct = total ? Math.round((cnt / total) * 100) : 0;
                      var voted = p.myVote === i;
                      return '<button type="button" class="poll-option' + (voted ? " voted" : "") + '" data-pid="' + p.id + '" data-idx="' + i + '">' +
                        '<span class="poll-option-label">' + escapeHtml(o) + (voted ? " ✓" : "") + "</span>" +
                        '<span class="poll-option-bar"><i style="width:' + pct + '%"></i></span>' +
                        '<span class="poll-option-pct">' + pct + "% · " + cnt + "</span></button>";
                    }).join("");
                    return '<div class="card poll-card" style="margin-bottom:0.75rem"><strong>' + escapeHtml(p.question) + "</strong>" +
                      '<div style="font-size:0.8rem;color:var(--text-muted);margin:0.35rem 0">' + total + " vote" + (total === 1 ? "" : "s") +
                      (p.creator && p.creator.full_name ? " · by " + escapeHtml(p.creator.full_name) : "") + "</div>" + optsHtml + "</div>";
                  }).join("");
                  el.querySelectorAll(".poll-option").forEach(function (btn) {
                    btn.onclick = async function () {
                      try {
                        await StudeCoDB.voteGroupPoll(btn.dataset.pid, btn.dataset.idx);
                        toast("Vote recorded", "success");
                        showTab("polls");
                      } catch (e) { toast(e.message, "error"); }
                    };
                  });
                }
                renderPollCards(polls);
                document.getElementById("pollCreate").onclick = async function () {
                  var q = document.getElementById("pollQ").value.trim();
                  var opts = document.getElementById("pollOpts").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
                  try {
                    await StudeCoDB.createGroupPoll(groupId, q, opts);
                    toast("Poll created", "success");
                    showTab("polls");
                  } catch (e) { toast(e.message, "error"); }
                };
              } catch (e) {
                box.innerHTML = '<div class="empty-state"><p>Could not load polls. Apply schema-v13 if tables are missing.</p></div>';
              }
            })();
          } else if (tab === "invite") {
            box.innerHTML = '<div class="card"><h3 style="margin:0 0 0.5rem">Invite friends</h3>' +
              '<p style="color:var(--text-muted);font-size:0.9rem;margin:0 0 1rem">Add friends from your list to this group.</p>' +
              '<div id="inviteFriendsList"><div class="empty-state">Loading friends…</div></div>' +
              '<button type="button" class="btn btn-primary btn-sm" id="btnSendInvites" style="margin-top:0.75rem" disabled>Send invitations</button></div>';
            (async function () {
              try {
                var friends = await StudeCoDB.getFriends();
                var memberIds = {};
                members.forEach(function (m) { if (m.user && m.user.id) memberIds[m.user.id] = true; });
                var list = document.getElementById("inviteFriendsList");
                var candidates = (friends || []).filter(function (f) {
                  var id = f.id || (f.friend && f.friend.id) || (f.user && f.user.id);
                  return id && !memberIds[id];
                });
                if (!candidates.length) {
                  list.innerHTML = '<p style="color:var(--text-muted);font-size:0.9rem">No friends available to invite (or they are already members).</p>';
                  return;
                }
                list.innerHTML = candidates.map(function (f) {
                  var person = f.friend || f.user || f;
                  var id = person.id || f.id;
                  var name = person.full_name || "Student";
                  return '<label class="invite-friend-row">' +
                    '<input type="checkbox" class="invite-check" value="' + escapeHtml(id) + '">' +
                    avatarHtml(person.avatar_url, name, "sm") +
                    "<span>" + escapeHtml(name) + "</span></label>";
                }).join("");
                var sendBtn = document.getElementById("btnSendInvites");
                sendBtn.disabled = false;
                sendBtn.onclick = async function () {
                  var ids = Array.prototype.map.call(list.querySelectorAll(".invite-check:checked"), function (c) { return c.value; });
                  if (!ids.length) return toast("Select at least one friend", "error");
                  try {
                    await StudeCoDB.inviteFriendsToGroup(groupId, ids);
                    toast("Invitations sent", "success");
                    showTab("invite");
                  } catch (e) { toast(e.message, "error"); }
                };
              } catch (e) {
                document.getElementById("inviteFriendsList").innerHTML = '<p style="color:var(--text-muted)">Could not load friends.</p>';
              }
            })();
          } else if (tab === "members") {
            box.innerHTML = members.map(function (m) {
              var uid = m.user?.id || "";
              return '<div style="display:flex;align-items:center;gap:0.75rem;padding:0.6rem 0;border-bottom:1px solid var(--border)">' +
                '<div style="cursor:pointer" onclick="viewProfile(\'' + uid + '\')">' + avatarHtml(m.user?.avatar_url, m.user?.full_name) + "</div>" +
                "<div style=\"flex:1;cursor:pointer\" onclick=\"viewProfile('" + uid + "')\"><strong>" + escapeHtml(m.user?.full_name || "Student") +
                '</strong> <span class="badge badge-free">' + escapeHtml(m.role || "member") + "</span>" +
                '<div style="font-size:0.8rem;color:var(--text-muted)">' + escapeHtml(m.user?.programme || "") + "</div></div>" +
                (isAdmin && uid && uid !== user.id ? '<div class="member-actions"><button type="button" class="btn btn-sm btn-outline" onclick="setMemberRoleAct(\'' + groupId + '\',\'' + uid + '\',\'moderator\')">Make mod</button> <button type="button" class="btn btn-sm btn-outline" onclick="removeMemberAct(\'' + groupId + '\',\'' + uid + '\')">Remove</button></div>' : "") +
                "</div>";
            }).join("") || '<div class="empty-state"><p>No members</p></div>';
          } else if (tab === "requests") {
            box.innerHTML = requests.length ? requests.map(function (r) {
              return '<div style="display:flex;align-items:center;gap:0.75rem;padding:0.75rem 0;border-bottom:1px solid var(--border)">' +
                avatarHtml(r.user?.avatar_url, r.user?.full_name) +
                "<div style=\"flex:1\"><strong>" + escapeHtml(r.user?.full_name || "") + "</strong></div>" +
                '<button type="button" class="btn btn-sm btn-primary" onclick="approveReq(\'' + r.id + "','" + groupId + "','" + r.user.id + "',true)\">Approve</button>" +
                '<button type="button" class="btn btn-sm btn-outline" onclick="approveReq(\'' + r.id + "','" + groupId + "','" + r.user.id + "',false)\">Reject</button></div>";
            }).join("") : '<div class="empty-state"><p>No pending requests</p></div>';
          } else if (tab === "settings" && isAdmin) {
            box.innerHTML = '<div class="card friendly-form"><h3 style="margin-bottom:0.75rem">Group settings</h3>' +
              '<div class="form-group"><label>Group photo (circular)</label>' +
              '<div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.5rem">' +
              (g.avatar_url ? '<img src="' + escapeHtml(g.avatar_url) + '" class="group-avatar-circle" alt="">' : '<div class="group-avatar-circle" style="display:flex;align-items:center;justify-content:center;background:var(--primary-light);color:var(--primary);font-weight:700">' + escapeHtml((g.name || "G").charAt(0)) + "</div>") +
              '<label class="btn btn-outline btn-sm" style="cursor:pointer;margin:0">Upload photo<input type="file" id="gsAvatar" accept="image/*" style="display:none"></label></div></div>' +
              '<div class="form-group"><label>Name</label><input id="gsName" value="' + escapeHtml(g.name || "") + '"></div>' +
              '<div class="form-group"><label>Description</label><textarea id="gsDesc" rows="2">' + escapeHtml(g.description || "") + "</textarea></div>" +
              '<div class="form-group"><label>Rules</label><textarea id="gsRules" rows="2">' + escapeHtml(g.rules || "") + "</textarea></div>" +
              '<label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.75rem"><input type="checkbox" id="gsApproval" ' + (g.requires_approval ? "checked" : "") + "> Require approval to join</label>" +
              '<label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:1rem"><input type="checkbox" id="gsPrivate" ' + (g.is_private ? "checked" : "") + "> Private community</label>" +
              '<button type="button" class="btn btn-primary btn-sm" id="gsSave">Save settings</button></div>';
            document.getElementById("gsAvatar").onchange = async function () {
              var file = this.files && this.files[0];
              if (!file) return;
              try {
                await StudeCoDB.uploadGroupAvatar(groupId, file);
                toast("Group photo updated", "success");
                openGroup(groupId);
              } catch (e) { toast(e.message, "error"); }
            };
            document.getElementById("gsSave").onclick = async function () {
              try {
                var c = StudeCoAuth.getClient();
                var { error } = await c.from("groups").update({
                  name: document.getElementById("gsName").value.trim(),
                  description: document.getElementById("gsDesc").value.trim(),
                  rules: document.getElementById("gsRules").value.trim(),
                  requires_approval: document.getElementById("gsApproval").checked,
                  is_private: document.getElementById("gsPrivate").checked
                }).eq("id", groupId);
                if (error) throw error;
                toast("Settings saved", "success");
                openGroup(groupId);
              } catch (e) { toast(e.message, "error"); }
            };
          }
        }
        document.querySelectorAll(".group-tabs button").forEach(function (b) {
          b.onclick = function () { showTab(b.dataset.tab); };
        });
        showTab("posts");
      } catch (e) {
        contentArea.innerHTML = '<div class="card"><p>Failed to load group</p><button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'communities\')">Back</button></div>';
      }
    };

    window.leaveGroupAct = async function (id) {
      try { await StudeCoDB.leaveGroup(id); toast("Left group", "success"); navigate("communities"); }
      catch (e) { toast(e.message, "error"); }
    };
    window.removeMemberAct = async function (gid, uid) {
      if (!confirm("Remove this member?")) return;
      try { await StudeCoDB.removeMember(gid, uid); toast("Member removed", "success"); openGroup(gid); }
      catch (e) { toast(e.message, "error"); }
    };
    window.setMemberRoleAct = async function (gid, uid, role) {
      try {
        await StudeCoDB.setMemberRole(gid, uid, role);
        toast(role === "moderator" ? "Promoted to moderator" : role === "admin" ? "Promoted to admin" : "Role updated", "success");
        openGroup(gid);
      } catch (e) { toast(e.message, "error"); }
    };
    window.approveReq = async function (rid, gid, uid, ok) {
      try { await StudeCoDB.approveJoinRequest(rid, gid, uid, ok); toast(ok ? "Approved" : "Rejected", "success"); openGroup(gid); }
      catch (e) { toast(e.message, "error"); }
    };

    // ========== MESSAGES ==========
    var activeConv = null;
    var messageChannel = null;

    function teardownMessageChannel() {
      if (messageChannel) {
        try {
          var c = StudeCoAuth.getClient();
          if (c) {
            if (messageChannel._typingCh) {
              try { c.removeChannel(messageChannel._typingCh); } catch (e2) {}
            }
            c.removeChannel(messageChannel);
          }
        } catch (e) {}
        messageChannel = null;
      }
      var tip = document.getElementById("typingIndicator");
      if (tip) { tip.hidden = true; tip.textContent = ""; }
    }

    var typingTimer = null;
    function broadcastTyping(conversationId) {
      var c = StudeCoAuth.getClient();
      if (!c || !conversationId) return;
      try {
        c.channel("typing:" + conversationId).send({
          type: "broadcast", event: "typing", payload: { user_id: user.id, name: user.fullName || "Someone" }
        });
      } catch (e) {}
    }
    function subscribeToMessages(conversationId) {
      teardownMessageChannel();
      var c = StudeCoAuth.getClient();
      if (!c || !conversationId) return;
      messageChannel = c.channel("msgs:" + conversationId)
        .on("postgres_changes", {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: "conversation_id=eq." + conversationId
        }, function (payload) {
          if (activeConv !== conversationId) return;
          var m = payload && payload.new;
          if (!m) return;
          // Avoid full reload/flash — append if not already present
          var box = document.getElementById("chatMessages");
          if (!box) return;
          if (box.querySelector('[data-mid="' + m.id + '"]')) return;
          // Drop optimistic "Sending…" rows for own messages
          if (m.sender_id === user.id) {
            box.querySelectorAll(".msg-row.mine .msg-time").forEach(function (t) {
              if (t.textContent === "Sending…") {
                var row = t.closest(".msg-row");
                if (row && !row.getAttribute("data-mid")) row.remove();
              }
            });
          }
          appendMessageBubble(box, m);
          box.scrollTop = box.scrollHeight;
          try { StudeCoDB.markConversationRead(conversationId); } catch (e) {}
          try { loadConversations(); } catch (e3) {}
          try { refreshMsgBadge(); } catch (e4) {}
        })
        .on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: "conversation_id=eq." + conversationId
        }, function (payload) {
          if (activeConv !== conversationId) return;
          var m = payload && payload.new;
          if (!m) return;
          var el = document.querySelector('#chatMessages [data-mid="' + m.id + '"] .msg-text');
          if (el) {
            el.innerHTML = escapeHtml(m.content || "") + (m.edited_at ? ' <span class="msg-edited">(edited)</span>' : "");
          }
          if (m.is_deleted) {
            var row = document.querySelector('#chatMessages [data-mid="' + m.id + '"]');
            if (row) row.remove();
          }
        })
        .subscribe();

      // Typing indicator (broadcast)
      try {
        var typingCh = c.channel("typing:" + conversationId);
        typingCh.on("broadcast", { event: "typing" }, function (payload) {
          if (activeConv !== conversationId) return;
          var data = (payload && payload.payload) || {};
          if (!data.user_id || data.user_id === user.id) return;
          var tip = document.getElementById("typingIndicator");
          if (!tip) return;
          tip.hidden = false;
          tip.textContent = (data.name || "Someone") + " is typing…";
          clearTimeout(window.__studecoTypingHide);
          window.__studecoTypingHide = setTimeout(function () {
            tip.hidden = true;
            tip.textContent = "";
          }, 2500);
        }).subscribe();
        messageChannel._typingCh = typingCh;
      } catch (e) {}
    }

    function appendMessageBubble(box, m) {
      if (!box || !m) return;
      var empty = box.querySelector(".msg-empty-hero, .msg-loading");
      if (empty) empty.remove();
      var mine = m.sender_id === user.id;
      var att = "";
      if (m.attachment_url) {
        if (m.attachment_type === "image") {
          att = '<div class="msg-att"><img src="' + escapeHtml(m.attachment_url) + '" alt="" loading="lazy"></div>';
        } else {
          att = '<div class="msg-att"><a href="' + escapeHtml(m.attachment_url) + '" target="_blank" rel="noopener">Attachment</a></div>';
        }
      }
      var row = document.createElement("div");
      row.className = "msg-row" + (mine ? " mine" : " theirs");
      row.setAttribute("data-mid", m.id);
      row.innerHTML =
        (!mine ? '<div class="msg-row-avatar">' + avatarHtml(m.sender && m.sender.avatar_url, m.sender && m.sender.full_name, "sm") + "</div>" : "") +
        '<div class="msg-bubble">' +
        (!mine ? '<div class="msg-sender">' + escapeHtml((m.sender && m.sender.full_name) || "") + "</div>" : "") +
        '<div class="msg-text">' + escapeHtml(m.content || "") +
        (m.edited_at ? ' <span class="msg-edited">(edited)</span>' : "") + "</div>" +
        att +
        '<div class="msg-time">' + timeAgo(m.created_at) + "</div></div>";
      box.appendChild(row);
    }
    async function renderMessages() {
      await loadFeatureFlags();
      pageTitle.textContent = "Messages";
      contentArea.innerHTML =
        '<div class="msg-shell">' +
        '<aside class="msg-sidebar">' +
        '<div class="msg-sidebar-head">' +
        '<h2>Chats</h2>' +
        '<p class="msg-sidebar-sub">Your campus conversations</p>' +
        '<input type="search" id="convSearch" class="msg-conv-search" placeholder="Search conversations…" autocomplete="off"></div>' +
        '<div id="convList" class="msg-conv-list"><div class="empty-state" style="padding:1.5rem">Loading…</div></div></aside>' +
        '<section class="msg-main">' +
        '<header id="chatHeader" class="msg-header"><div class="msg-header-empty">Select a conversation to start chatting</div></header>' +
        '<div id="typingIndicator" class="msg-typing" hidden></div>' +
        '<div id="chatMessages" class="msg-thread"><div class="msg-empty-hero"><div class="msg-empty-icon">💬</div><h3>Your messages</h3><p>Pick a chat on the left, or message someone from their profile.</p></div></div>' +
        '<div id="chatInputBar" class="msg-composer" hidden>' +
        '<label class="msg-attach" title="Attach file"><input type="file" id="msgFile" accept="image/*,.pdf,.doc,.docx,.txt"><span>+</span></label>' +
        '<input id="msgInput" type="text" placeholder="Write a message…" autocomplete="off">' +
        '<button class="btn btn-primary msg-send" id="sendMsg" type="button">Send</button></div>' +
        '</section></div>';
      loadConversations();
      applyUploadFlagsIn(contentArea);
      document.getElementById("sendMsg").onclick = sendCurrentMessage;
      var msgInput = document.getElementById("msgInput");
      if (msgInput) {
        msgInput.onkeydown = function (e) { if (e.key === "Enter") sendCurrentMessage(); };
        msgInput.oninput = function () {
          if (!activeConv) return;
          clearTimeout(typingTimer);
          typingTimer = setTimeout(function () { broadcastTyping(activeConv); }, 200);
        };
      }
      var convSearch = document.getElementById("convSearch");
      if (convSearch) {
        convSearch.oninput = function () {
          var q = (convSearch.value || "").toLowerCase().trim();
          document.querySelectorAll(".msg-conv-item").forEach(function (el) {
            var name = (el.querySelector(".msg-conv-name") || {}).textContent || "";
            var preview = (el.querySelector(".msg-conv-preview") || {}).textContent || "";
            var show = !q || name.toLowerCase().indexOf(q) >= 0 || preview.toLowerCase().indexOf(q) >= 0;
            el.style.display = show ? "" : "none";
          });
        };
      }
    }

    async function loadConversations() {
      var list = document.getElementById("convList");
      if (!list) return;
      try {
        var convs = await StudeCoDB.getMyConversations();
        if (!convs.length) {
          list.innerHTML = '<div class="empty-state" style="padding:1.5rem"><p>No conversations yet.<br>Message someone from their profile.</p></div>';
          return;
        }
        list.innerHTML = convs.map(function (c) {
          var name = (c.other && c.other.full_name) || c.title || "Chat";
          var online = isPeerActive(c.other);
          var preview = c.last_message || c.preview || "Tap to open";
          var active = activeConv === c.id ? " active" : "";
          var unread = c.unread_count || 0;
          var unreadCls = unread > 0 ? " has-unread" : "";
          var unreadBadge = unread > 0
            ? '<span class="conv-unread-badge">' + (unread > 9 ? "9+" : unread) + "</span>"
            : "";
          return '<button type="button" class="msg-conv-item' + active + unreadCls + '" data-cid="' + c.id + '">' +
            '<div class="msg-conv-avatar">' + avatarHtml(c.other && c.other.avatar_url, name) +
            (online ? '<span class="online-dot on"></span>' : "") + "</div>" +
            '<div class="msg-conv-meta"><div class="msg-conv-name-row"><span class="msg-conv-name">' + escapeHtml(name) + "</span>" + unreadBadge + "</div>" +
            '<div class="msg-conv-preview' + (unread > 0 ? " unread-preview" : "") + '">' + escapeHtml(String(preview).slice(0, 48)) + "</div></div></button>";
        }).join("");
        list.querySelectorAll(".msg-conv-item").forEach(function (btn) {
          btn.onclick = function () { openConversation(btn.getAttribute("data-cid")); };
        });
      } catch (e) {
        list.innerHTML = '<div class="empty-state"><p>Could not load conversations</p><p style="font-size:0.85rem;color:var(--text-muted)">Apply schema-v11 if tables are missing.</p></div>';
      }
    }

    window.openConversation = async function (id) {
      activeConv = id;
      subscribeToMessages(id);
      try { await StudeCoDB.markConversationRead(id); } catch (e) {}
      var mb = document.getElementById("msgCount");
      if (mb) { mb.style.display = "none"; mb.textContent = ""; }
      try { refreshMsgBadge(); } catch (e) {}
      document.querySelectorAll(".msg-conv-item").forEach(function (el) {
        el.classList.toggle("active", el.getAttribute("data-cid") === id);
      });
      var shell = document.querySelector(".msg-shell");
      if (shell) shell.classList.add("chat-open");
      var inputBar = document.getElementById("chatInputBar");
      if (inputBar) {
        inputBar.hidden = false;
        inputBar.style.display = "flex";
      }
      var box = document.getElementById("chatMessages");
      box.innerHTML = '<div class="msg-loading">Loading messages…</div>';
      try {
        await StudeCoDB.markConversationRead(id);
        var msgs = await StudeCoDB.getMessages(id);
        var convs = await StudeCoDB.getMyConversations();
        var conv = convs.find(function (c) { return c.id === id; });
        var otherName = (conv && conv.other && conv.other.full_name) || "Conversation";
        var otherId = conv && conv.other && conv.other.id;
        var online = conv && conv.other ? isPeerActive(conv.other) : false;
        var blocked = false;
        if (otherId && StudeCoDB.isBlockedEitherWay) {
          try { blocked = await StudeCoDB.isBlockedEitherWay(otherId); } catch (e) {}
        }
        document.getElementById("chatHeader").innerHTML =
          '<button type="button" class="btn btn-sm btn-outline msg-back" id="msgBackBtn" aria-label="Back to chats">←</button>' +
          '<div class="msg-header-user">' +
          avatarHtml(conv && conv.other && conv.other.avatar_url, otherName) +
          "<div><strong>" + escapeHtml(otherName) + "</strong>" +
          '<div class="msg-header-status">' + (blocked ? "Blocked" : formatPresenceLabel(conv && conv.other)) + "</div></div></div>" +
          (otherId
            ? (blocked
              ? '<button class="btn btn-sm btn-primary" type="button" onclick="unblockFromChat(\'' + otherId + "')\">Unblock</button>"
              : '<button class="btn btn-sm btn-outline" type="button" onclick="blockFromChat(\'' + otherId + "')\">Block</button>")
            : "");
        
        var backBtn = document.getElementById("msgBackBtn");
        if (backBtn) {
          backBtn.onclick = function () {
            var shell = document.querySelector(".msg-shell");
            if (shell) shell.classList.remove("chat-open");
            activeConv = null;
            teardownMessageChannel();
            document.getElementById("chatHeader").innerHTML = '<div class="msg-header-empty">Select a conversation to start chatting</div>';
            document.getElementById("chatMessages").innerHTML = '<div class="msg-empty-hero"><p>Select a chat from the list</p></div>';
            var bar = document.getElementById("chatInputBar");
            if (bar) { bar.hidden = true; bar.style.display = "none"; }
          };
        }
if (blocked) {
          if (inputBar) { inputBar.hidden = true; inputBar.style.display = "none"; }
          renderMessageThread(box, msgs || []);
          var note = document.createElement("div");
          note.className = "msg-blocked-banner";
          note.innerHTML = "<p>Communication is blocked. Tap <strong>Unblock</strong> to message again.</p>";
          box.appendChild(note);
        } else {
          if (inputBar) { inputBar.hidden = false; inputBar.style.display = "flex"; }
          renderMessageThread(box, msgs || []);
        }
        box.scrollTop = box.scrollHeight;
      } catch (e) {
        box.innerHTML = '<p class="msg-error">Failed to load messages</p>';
      }
    };

    function renderMessageThread(box, msgs) {
      if (!msgs.length) {
        box.innerHTML = '<div class="msg-empty-hero"><p>No messages yet. Say hello!</p></div>';
        return;
      }
      var html = "";
      var lastDay = "";
      msgs.forEach(function (m) {
        var d = new Date(m.created_at);
        var dayKey = d.toDateString();
        if (dayKey !== lastDay) {
          lastDay = dayKey;
          html += '<div class="msg-day-sep"><span>' + escapeHtml(dayKey) + "</span></div>";
        }
        var mine = m.sender_id === user.id;
        var att = "";
        if (m.attachment_url) {
          if (m.attachment_type === "image") {
            att = '<div class="msg-att"><img src="' + escapeHtml(m.attachment_url) + '" alt="" loading="lazy"></div>';
          } else {
            att = '<div class="msg-att"><a href="' + escapeHtml(m.attachment_url) + '" target="_blank" rel="noopener">Attachment</a></div>';
          }
        }
        html += '<div class="msg-row' + (mine ? " mine" : " theirs") + '" data-mid="' + m.id + '">' +
          (!mine ? '<div class="msg-row-avatar">' + avatarHtml(m.sender && m.sender.avatar_url, m.sender && m.sender.full_name, "sm") + "</div>" : "") +
          '<div class="msg-bubble">' +
          (!mine ? '<div class="msg-sender">' + escapeHtml((m.sender && m.sender.full_name) || "") + "</div>" : "") +
          '<div class="msg-text">' + escapeHtml(m.content || "") +
          (m.edited_at ? ' <span class="msg-edited">(edited)</span>' : "") + "</div>" +
          att +
          '<div class="msg-time">' + timeAgo(m.created_at) + "</div>" +
          (mine
            ? '<div class="msg-actions">' +
              '<button type="button" class="msg-edit" data-id="' + m.id + '" data-content="' + escapeHtml(m.content || "") + '">Edit</button>' +
              '<button type="button" class="msg-del" data-id="' + m.id + '">Delete</button></div>'
            : "") +
          "</div></div>";
      });
      box.innerHTML = html;
      box.querySelectorAll(".msg-edit").forEach(function (btn) {
        btn.onclick = async function () {
          var next = await openEditModal({
            title: "Edit message",
            hint: "Update your message. The other person will see it was edited.",
            value: btn.getAttribute("data-content") || "",
            rows: 4,
            max: 4000
          });
          if (next == null) return;
          next = next.trim();
          if (!next) return toast("Message cannot be empty", "error");
          try {
            await StudeCoDB.editMessage(btn.dataset.id, next);
            var el = box.querySelector('[data-mid="' + btn.dataset.id + '"] .msg-text');
            if (el) el.innerHTML = escapeHtml(next) + ' <span class="msg-edited">(edited)</span>';
            btn.setAttribute("data-content", next);
            toast("Message updated", "success");
          } catch (e) { toast(e.message, "error"); }
        };
      });
      box.querySelectorAll(".msg-del").forEach(function (btn) {
        btn.onclick = async function () {
          if (!confirm("Delete this message?")) return;
          try {
            await StudeCoDB.deleteMessage(btn.dataset.id);
            var row = box.querySelector('[data-mid="' + btn.dataset.id + '"]');
            if (row) row.remove();
          } catch (e) { toast(e.message, "error"); }
        };
      });
    }

    async function sendCurrentMessage() {
      if (!activeConv) return;
      var input = document.getElementById("msgInput");
      var btn = document.getElementById("sendMsg");
      var fileInput = document.getElementById("msgFile");
      var text = input ? input.value.trim() : "";
      var file = fileInput && fileInput.files && fileInput.files[0];
      if (!text && !file) return;
      if (input) input.value = "";
      if (btn) { btn.disabled = true; }
      // Optimistic bubble
      var box = document.getElementById("chatMessages");
      if (box && text) {
        var temp = document.createElement("div");
        temp.className = "msg-row mine";
        temp.innerHTML = '<div class="msg-bubble"><div class="msg-text">' + escapeHtml(text) + '</div><div class="msg-time">Sending…</div></div>';
        box.appendChild(temp);
        box.scrollTop = box.scrollHeight;
      }
      try {
        var attachment = null;
        if (file) {
          attachment = await StudeCoDB.uploadMessageAttachment(file);
          fileInput.value = "";
        }
        var sent = await StudeCoDB.sendMessage(activeConv, text, attachment);
        // Do NOT full-reload conversation (that caused flashing). Realtime INSERT appends the bubble.
        // Just clean optimistic "Sending…" rows; realtime will add the real message.
        if (box && sent && sent.id) {
          box.querySelectorAll(".msg-row.mine").forEach(function (row) {
            if (!row.getAttribute("data-mid")) {
              var t = row.querySelector(".msg-time");
              if (t && t.textContent === "Sending…") row.remove();
            }
          });
          if (!box.querySelector('[data-mid="' + sent.id + '"]')) {
            appendMessageBubble(box, sent);
            box.scrollTop = box.scrollHeight;
          }
        }
        // Refresh conversation list preview quietly (no thread wipe)
        try { loadConversations(); } catch (e2) {}
      } catch (e) {
        if (input) input.value = text;
        if (box) {
          box.querySelectorAll(".msg-row.mine").forEach(function (row) {
            if (!row.getAttribute("data-mid")) {
              var t = row.querySelector(".msg-time");
              if (t && t.textContent === "Sending…") {
                t.textContent = "Failed";
                t.className = "msg-time msg-failed";
                var retry = document.createElement("button");
                retry.type = "button";
                retry.className = "btn btn-sm btn-outline msg-retry";
                retry.textContent = "Retry";
                retry.onclick = function () {
                  row.remove();
                  if (input) input.value = text;
                  sendCurrentMessage();
                };
                row.querySelector(".msg-bubble").appendChild(retry);
              }
            }
          });
        }
        toast(e.message || "Message failed to send", "error");
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    window.unblockFromChat = async function (uid) {
      if (!uid) return;
      try {
        await StudeCoDB.unblockUser(uid);
        toast("User unblocked — you can message again", "success");
        if (activeConv) openConversation(activeConv);
        else navigate("messages");
      } catch (e) { toast(e.message, "error"); }
    };
    window.blockFromChat = async function (uid) {
      if (!uid || !confirm("Block this user? They will not be able to message you until you unblock.")) return;
      try {
        await StudeCoDB.blockUser(uid);
        toast("Blocked — messaging disabled until you unblock", "success");
        if (activeConv) openConversation(activeConv);
        else navigate("messages");
      } catch (e) { toast(e.message, "error"); }
    };

    function renderModuleDisabled(title, message) {
      pageTitle.textContent = title;
      contentArea.innerHTML =
        '<div class="card"><div class="empty-state"><h3>' + escapeHtml(title) + ' unavailable</h3><p style="color:var(--text-muted)">' +
        escapeHtml(message || "This module is temporarily disabled by the platform admin.") +
        '</p><a class="btn btn-primary btn-sm" href="dashboard">Back to Home</a></div></div>';
    }

    async function renderStudy() {
      await loadFeatureFlags();
      pageTitle.textContent = "Study Hub";
      if (isFeatureEnabled("resources") === false) {
        renderModuleDisabled("Study Hub", "Study Hub is temporarily disabled by the platform admin.");
        return;
      }
      var uidKey = (user && user.id) ? user.id : "guest";
      var cardsKey = "studeco_flashcards_" + uidKey;
      var notesKey = "studeco_quicknotes_" + uidKey;
      var timerInterval = null;
      var timerMode = "focus";
      var timerSeconds = 25 * 60;
      var timerRunning = false;

      function loadFlashcards() {
        try {
          var arr = JSON.parse(localStorage.getItem(cardsKey) || "[]");
          return Array.isArray(arr) ? arr : [];
        } catch (e) { return []; }
      }
      function saveFlashcards(arr) {
        try { localStorage.setItem(cardsKey, JSON.stringify(arr)); } catch (e) {}
      }

      contentArea.innerHTML =
        '<div class="page-hero-card"><h2>Study Hub</h2><p>Resources, flashcards, focus timer and revision notes in one workspace.</p></div>' +
        '<div class="segmented-tabs" id="studyTabs" role="tablist">' +
        '<button type="button" class="seg-tab active" data-stab="resources">Resources</button>' +
        '<button type="button" class="seg-tab" data-stab="flashcards">Flashcards</button>' +
        '<button type="button" class="seg-tab" data-stab="focus">Focus timer</button>' +
        '<button type="button" class="seg-tab" data-stab="notes">Quick notes</button>' +
        '</div>' +
        '<div id="studyTabResources">' +
        '<div class="card" style="margin-bottom:1.25rem"><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem">' +
        "<div><h2 style=\"font-size:1.1rem;margin:0\">Browse resources</h2></div>" +
        '<button class="btn btn-primary btn-sm" id="btnNewResource" type="button">+ Add resource</button></div>' +
        '<div class="group-search-bar" style="margin-top:1rem">' +
        '<input id="rSearch" placeholder="Search by title or description…">' +
        '<input id="rFilterSubject" placeholder="Subject" style="max-width:160px">' +
        '<button class="btn btn-outline btn-sm" type="button" id="rSearchBtn">Filter</button></div>' +
        '<div id="resourceForm" class="friendly-form" style="display:none;margin-top:1rem;padding-top:1rem;border-top:1px solid var(--border)">' +
        '<div class="form-row"><div class="form-group"><label>Title</label><input id="rTitle" placeholder="e.g. Anatomy revision notes"></div>' +
        '<div class="form-group"><label>Subject</label><input id="rSubject" placeholder="e.g. Anatomy"></div></div>' +
        '<div class="form-row"><div class="form-group"><label>Type</label><select id="rType"><option value="notes">Lecture notes</option><option value="past_paper">Past paper</option><option value="guide">Study guide</option><option value="slides">Slides</option><option value="other">Other</option></select></div>' +
        '<div class="form-group"><label>Visibility</label><select id="rVis"><option value="institution">Institution</option><option value="public">Public</option><option value="programme">Programme only</option></select></div></div>' +
        '<div class="form-group"><label>Description</label><textarea id="rDesc" rows="3" placeholder="What does this resource cover?"></textarea></div>' +
        '<div class="form-group"><label>Link (optional)</label><input id="rLink" placeholder="https://…"></div>' +
        '<div class="form-group"><label>File (PDF/image/doc, max 15MB)</label><input type="file" id="rFile" accept=".pdf,image/*,.doc,.docx,.ppt,.pptx,.txt"></div>' +
        '<button class="btn btn-primary btn-sm" type="button" id="submitResource">Publish resource</button> <button class="btn btn-outline btn-sm" type="button" id="cancelResource">Cancel</button></div></div>' +
        '<div class="group-type-filters" id="resourceTypeFilters" style="margin-bottom:0.9rem">' +
        '<button type="button" class="chip active" data-rtype="all">All</button>' +
        '<button type="button" class="chip" data-rtype="notes">Notes</button>' +
        '<button type="button" class="chip" data-rtype="past_paper">Past papers</button>' +
        '<button type="button" class="chip" data-rtype="guide">Guides</button>' +
        '<button type="button" class="chip" data-rtype="slides">Slides</button>' +
        '<button type="button" class="chip" data-rtype="other">Other</button></div>' +
        '<div id="resourcesList" class="resource-grid"><div class="empty-state">Loading…</div></div>' +
        '</div>' +
        '<div id="studyTabFlashcards" style="display:none">' +
        '<div class="card" style="margin-bottom:1rem">' +
        '<div class="form-row"><div class="form-group"><label>Deck</label><input id="fcDeck" placeholder="e.g. Calculus II"></div>' +
        '<div class="form-group"><label>Front (question / prompt)</label><input id="fcFront" placeholder="Define the chain rule"></div></div>' +
        '<div class="form-group"><label>Back (answer)</label><textarea id="fcBack" rows="2" placeholder="If y = f(g(x)), then dy/dx = f\'(g(x)) · g\'(x)"></textarea></div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.5rem">' +
        '<button type="button" class="btn btn-primary btn-sm" id="fcAddBtn">Add flashcard</button>' +
        '<span id="fcSummary" class="mono-stat"></span></div></div>' +
        '<div id="fcGrid" class="flashcard-grid"></div>' +
        '</div>' +
        '<div id="studyTabFocus" style="display:none">' +
        '<div class="card focus-timer-card">' +
        '<div class="focus-modes">' +
        '<button type="button" class="chip active" data-fmode="focus" data-mins="25">Focus · 25m</button>' +
        '<button type="button" class="chip" data-fmode="short" data-mins="5">Short break · 5m</button>' +
        '<button type="button" class="chip" data-fmode="long" data-mins="15">Long break · 15m</button>' +
        '</div>' +
        '<div id="focusClock" class="focus-clock">25:00</div>' +
        '<p id="focusLabel" class="focus-sub">Deep work session</p>' +
        '<div class="focus-controls">' +
        '<button type="button" class="btn btn-primary" id="focusToggleBtn">Start</button>' +
        '<button type="button" class="btn btn-outline" id="focusResetBtn">Reset</button>' +
        '</div></div></div>' +
        '<div id="studyTabNotes" style="display:none">' +
        '<div class="card">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;flex-wrap:wrap;gap:0.5rem">' +
        '<h3 style="margin:0">Quick revision notes</h3>' +
        '<span id="quickNotesStatus" style="font-size:0.82rem;color:var(--text-muted)">Saved on this device</span></div>' +
        '<textarea id="quickNotesArea" rows="12" style="width:100%;padding:0.85rem;border:1px solid var(--border);border-radius:10px;font-family:inherit;line-height:1.6" placeholder="Capture formulas, lecture takeaways, and exam checkpoints…"></textarea>' +
        '</div></div>';

      document.querySelectorAll("#studyTabs .seg-tab").forEach(function (tab) {
        tab.onclick = function () {
          var target = tab.getAttribute("data-stab");
          document.querySelectorAll("#studyTabs .seg-tab").forEach(function (t) {
            t.classList.toggle("active", t === tab);
          });
          document.getElementById("studyTabResources").style.display = target === "resources" ? "block" : "none";
          document.getElementById("studyTabFlashcards").style.display = target === "flashcards" ? "block" : "none";
          document.getElementById("studyTabFocus").style.display = target === "focus" ? "block" : "none";
          document.getElementById("studyTabNotes").style.display = target === "notes" ? "block" : "none";
        };
      });

      // Flashcards logic
      function renderFlashcards() {
        var grid = document.getElementById("fcGrid");
        var sum = document.getElementById("fcSummary");
        if (!grid) return;
        var cards = loadFlashcards();
        var mastered = cards.filter(function (c) { return c.mastered; }).length;
        if (sum) sum.textContent = cards.length + " cards · " + mastered + " mastered";
        if (!cards.length) {
          grid.innerHTML = '<div class="empty-state"><p>No flashcards yet. Add your first Q/A card above.</p></div>';
          return;
        }
        grid.innerHTML = cards.map(function (c, i) {
          return '<article class="flashcard-item' + (c.flipped ? " is-flipped" : "") + (c.mastered ? " is-mastered" : "") + '" data-idx="' + i + '">' +
            '<div class="fc-meta"><span>' + escapeHtml(c.deck || "General") + '</span><span>' + (c.mastered ? "Mastered" : "In review") + '</span></div>' +
            '<div class="fc-face">' + escapeHtml(c.flipped ? c.back : c.front) + '</div>' +
            '<div class="fc-actions">' +
            '<button type="button" class="btn btn-sm btn-outline fc-flip" data-idx="' + i + '">' + (c.flipped ? "Show front" : "Flip card") + '</button>' +
            '<button type="button" class="btn btn-sm btn-outline fc-master" data-idx="' + i + '">' + (c.mastered ? "Unmark" : "Mastered") + '</button>' +
            '<button type="button" class="btn btn-sm btn-outline fc-del" data-idx="' + i + '">Delete</button>' +
            '</div></article>';
        }).join("");
        grid.querySelectorAll(".fc-flip").forEach(function (b) {
          b.onclick = function () {
            var arr = loadFlashcards();
            var idx = parseInt(b.dataset.idx, 10);
            if (arr[idx]) { arr[idx].flipped = !arr[idx].flipped; saveFlashcards(arr); renderFlashcards(); }
          };
        });
        grid.querySelectorAll(".fc-master").forEach(function (b) {
          b.onclick = function () {
            var arr = loadFlashcards();
            var idx = parseInt(b.dataset.idx, 10);
            if (arr[idx]) { arr[idx].mastered = !arr[idx].mastered; saveFlashcards(arr); renderFlashcards(); }
          };
        });
        grid.querySelectorAll(".fc-del").forEach(function (b) {
          b.onclick = function () {
            var arr = loadFlashcards();
            arr.splice(parseInt(b.dataset.idx, 10), 1);
            saveFlashcards(arr);
            renderFlashcards();
          };
        });
      }
      document.getElementById("fcAddBtn").onclick = function () {
        var front = document.getElementById("fcFront").value.trim();
        var back = document.getElementById("fcBack").value.trim();
        var deck = document.getElementById("fcDeck").value.trim() || "General";
        if (!front || !back) return toast("Enter both front and back text", "error");
        var arr = loadFlashcards();
        arr.unshift({ id: "fc_" + Date.now(), deck: deck, front: front, back: back, mastered: false, flipped: false });
        saveFlashcards(arr);
        document.getElementById("fcFront").value = "";
        document.getElementById("fcBack").value = "";
        toast("Flashcard saved", "success");
        renderFlashcards();
      };
      renderFlashcards();

      // Focus timer logic
      function paintTimer() {
        var clock = document.getElementById("focusClock");
        var lbl = document.getElementById("focusLabel");
        var toggle = document.getElementById("focusToggleBtn");
        if (!clock) return;
        var m = Math.floor(timerSeconds / 60);
        var s = timerSeconds % 60;
        clock.textContent = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
        if (lbl) lbl.textContent = timerMode === "focus" ? "Deep work session" : timerMode === "short" ? "Short reset break" : "Long restorative break";
        if (toggle) toggle.textContent = timerRunning ? "Pause" : "Start";
      }
      document.querySelectorAll("#studyTabFocus [data-fmode]").forEach(function (btn) {
        btn.onclick = function () {
          clearInterval(timerInterval); timerRunning = false;
          timerMode = btn.getAttribute("data-fmode");
          timerSeconds = parseInt(btn.getAttribute("data-mins"), 10) * 60;
          document.querySelectorAll("#studyTabFocus [data-fmode]").forEach(function (b) { b.classList.toggle("active", b === btn); });
          paintTimer();
        };
      });
      document.getElementById("focusToggleBtn").onclick = function () {
        if (timerRunning) {
          clearInterval(timerInterval);
          timerRunning = false;
          paintTimer();
          return;
        }
        timerRunning = true;
        paintTimer();
        timerInterval = setInterval(function () {
          if (!document.getElementById("focusClock")) { clearInterval(timerInterval); return; }
          if (timerSeconds > 0) {
            timerSeconds -= 1;
            paintTimer();
          } else {
            clearInterval(timerInterval);
            timerRunning = false;
            paintTimer();
            toast("Session complete. Take a quick stretch.", "success");
          }
        }, 1000);
      };
      document.getElementById("focusResetBtn").onclick = function () {
        clearInterval(timerInterval); timerRunning = false;
        timerSeconds = (timerMode === "short" ? 5 : timerMode === "long" ? 15 : 25) * 60;
        paintTimer();
      };

      // Quick notes logic
      var notesArea = document.getElementById("quickNotesArea");
      var notesStatus = document.getElementById("quickNotesStatus");
      try { notesArea.value = localStorage.getItem(notesKey) || ""; } catch (e) {}
      var notesTimer = null;
      notesArea.oninput = function () {
        if (notesStatus) notesStatus.textContent = "Saving…";
        clearTimeout(notesTimer);
        notesTimer = setTimeout(function () {
          try { localStorage.setItem(notesKey, notesArea.value); } catch (e) {}
          if (notesStatus) notesStatus.textContent = "Saved locally";
        }, 250);
      };

      // Resources logic
      document.getElementById("btnNewResource").onclick = function () {
        if (isFeatureEnabled("uploads_resources") === false) {
          toast("Study Hub uploads are temporarily disabled by the platform admin", "error");
          return;
        }
        document.getElementById("resourceForm").style.display = "block";
      };
      document.getElementById("cancelResource").onclick = function () { document.getElementById("resourceForm").style.display = "none"; };
      document.getElementById("rSearchBtn").onclick = function () { loadResourcesList(); };
      document.getElementById("rSearch").onkeydown = function (e) { if (e.key === "Enter") loadResourcesList(); };
      var activeRType = "all";
      document.querySelectorAll("#resourceTypeFilters .chip").forEach(function (chip) {
        chip.onclick = function () {
          activeRType = chip.getAttribute("data-rtype") || "all";
          document.querySelectorAll("#resourceTypeFilters .chip").forEach(function (c) {
            c.classList.toggle("active", c === chip);
          });
          loadResourcesList();
        };
      });

      document.getElementById("submitResource").onclick = async function () {
        var title = document.getElementById("rTitle").value.trim();
        if (!title) return toast("Title required", "error");
        var btn = document.getElementById("submitResource");
        btn.disabled = true; btn.classList.add("is-loading");
        try {
          var fileUrl = document.getElementById("rLink").value.trim() || null;
          if (fileUrl && safeUrl(fileUrl, "") === "") throw new Error("Enter a valid http(s) link");
          var fileType = null, fileSize = null, mime = null;
          var file = document.getElementById("rFile").files && document.getElementById("rFile").files[0];
          if (file) {
            var up = await StudeCoDB.uploadResourceFile(file);
            fileUrl = up.url; fileType = up.mime; fileSize = up.size; mime = up.mime;
          }
          await StudeCoDB.createResource({
            title: title,
            subject: document.getElementById("rSubject").value.trim(),
            description: document.getElementById("rDesc").value.trim(),
            file_url: fileUrl,
            file_type: fileType,
            mime_type: mime,
            file_size: fileSize,
            resource_type: document.getElementById("rType").value,
            visibility: document.getElementById("rVis").value
          });
          toast("Resource published", "success");
          renderStudy();
        } catch (e) { toast(e.message, "error"); }
        finally { btn.disabled = false; btn.classList.remove("is-loading"); }
      };
      applyUploadFlagsIn(contentArea);
      window.__studecoRefreshStudy = loadResourcesList;
      loadResourcesList();

      async function loadResourcesList() {
        var list = document.getElementById("resourcesList");
        if (!list) return;
        list.innerHTML = '<div class="empty-state">Loading…</div>';
        try {
          var resources = await StudeCoDB.getResources({
            search: document.getElementById("rSearch").value.trim() || null,
            subject: document.getElementById("rFilterSubject").value.trim() || null,
            resourceType: activeRType !== "all" ? activeRType : null
          });
          if (!resources.length) {
            list.innerHTML = '<div class="empty-state"><p>No resources match this filter yet.</p></div>';
            return;
          }
          list.innerHTML = resources.map(function (r) {
            var safeLink = r.file_url ? safeUrl(r.file_url, "") : "";
            var link = safeLink
              ? '<a class="btn btn-sm btn-outline" href="' + escapeHtml(safeLink) + '" target="_blank" rel="noopener">Open / Download</a>'
              : "";
            var isOwner = r.uploader_id === user.id || r.uploader?.id === user.id;
            var metaParts = [r.subject, r.resource_type ? String(r.resource_type).replace(/_/g, " ") : "", "By " + (r.uploader?.full_name || "Student"), timeAgo(r.created_at)].filter(Boolean);
            return '<div class="resource-card"><div class="resource-body">' +
              "<strong>" + escapeHtml(r.title) + "</strong>" +
              '<p class="meta-line">' + metaParts.map(escapeHtml).join(" · ") + "</p>" +
              '<p style="font-size:0.9rem;color:var(--text-muted);margin:0.4rem 0 0">' + escapeHtml(r.description || "") + "</p>" +
              '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.75rem">' + link +
              '<button type="button" class="btn btn-sm btn-outline res-bm" data-id="' + r.id + '">Save</button>' +
              '<button type="button" class="btn btn-sm btn-outline res-report" data-id="' + r.id + '">Report</button>' +
              (isOwner ? '<button type="button" class="btn btn-sm btn-outline res-del" data-id="' + r.id + '">Delete</button>' : "") +
              "</div></div></div>";
          }).join("");
          list.querySelectorAll(".res-bm").forEach(function (b) {
            b.onclick = async function () {
              try {
                var on = await StudeCoDB.toggleResourceBookmark(b.dataset.id);
                toast(on ? "Saved" : "Removed from saved", "success");
                b.textContent = on ? "Saved" : "Save";
              } catch (e) { toast(e.message || "Could not update bookmark", "error"); }
            };
          });
          list.querySelectorAll(".res-report").forEach(function (b) {
            b.onclick = async function () {
              var reason = prompt("Reason for report");
              if (!reason) return;
              try {
                await StudeCoDB.submitReport({ targetType: "resource", targetId: b.dataset.id, reason: reason });
                toast("Report submitted", "success");
              } catch (e) { toast(e.message, "error"); }
            };
          });
          list.querySelectorAll(".res-del").forEach(function (b) {
            b.onclick = async function () {
              if (!confirm("Delete this resource?")) return;
              try { await StudeCoDB.deleteResource(b.dataset.id); toast("Deleted", "success"); loadResourcesList(); }
              catch (e) { toast(e.message, "error"); }
            };
          });
        } catch (e) {
          list.innerHTML = '<div class="empty-state"><p>Could not load resources</p></div>';
        }
      }
    }

    async function renderMarketplace() {
      await loadFeatureFlags();
      pageTitle.textContent = "Marketplace";
      if (isFeatureEnabled("marketplace") === false) {
        renderModuleDisabled("Marketplace", "Marketplace is temporarily disabled by the platform admin.");
        return;
      }
      contentArea.innerHTML =
        '<div class="page-hero-card"><h2>Campus marketplace</h2><p>Buy, sell, rent or share books and equipment with ' +
        (user.educationLevel === "secondary" ? "secondary" : "university") +
        " peers. Safe, local, student-only listings.</p></div>" +
        '<div class="card" style="margin-bottom:1.25rem"><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem">' +
        "<div><h2 style=\"font-size:1.1rem;margin:0\">Listings</h2></div>" +
        '<button class="btn btn-primary btn-sm" id="btnNewListing" type="button">+ New listing</button></div>' +
        '<div class="group-search-bar" style="margin-top:0.9rem">' +
        '<input id="lSearch" placeholder="Search textbooks, electronics, lab coats…">' +
        '<select id="lCatFilter" style="max-width:170px"><option value="all">All categories</option><option value="books">Books</option><option value="electronics">Electronics</option><option value="clothing">Clothing</option><option value="stationery">Stationery</option><option value="housing">Housing</option><option value="other">Other</option></select>' +
        '<button class="btn btn-outline btn-sm" type="button" id="lSearchBtn">Search</button></div>' +
        '<div id="listingForm" class="friendly-form" style="display:none;margin-top:1rem;padding-top:1rem;border-top:1px solid var(--border)">' +
        '<div class="form-row"><div class="form-group"><label>Title</label><input id="lTitle" placeholder="e.g. Lab coat size M"></div>' +
        '<div class="form-group"><label>Price (MWK)</label><input id="lPrice" type="number" min="0" value="0"></div></div>' +
        '<div class="form-group"><label>Description</label><textarea id="lDesc" rows="3" placeholder="Condition, pickup location, extras…"></textarea></div>' +
        '<div class="form-row"><div class="form-group"><label>Category</label><select id="lCategory"><option value="books">Books</option><option value="electronics">Electronics</option><option value="clothing">Clothing</option><option value="stationery">Stationery</option><option value="housing">Housing</option><option value="other" selected>Other</option></select></div>' +
        '<div class="form-group"><label>Type</label><select id="lType"><option value="sale">For sale</option><option value="rent">For rent</option><option value="loan">Loan</option><option value="free">Free</option></select></div></div>' +
        '<div class="form-row"><div class="form-group"><label>Condition</label><select id="lCond"><option value="new">New</option><option value="good" selected>Good</option><option value="fair">Fair</option></select></div>' +
        '<div class="form-group"><label>Visibility</label><select id="lVis"><option value="institution">Institution</option><option value="public">Public</option><option value="programme">Programme</option></select></div></div>' +
        '<div class="form-group"><label>Photo (optional)</label><input type="file" id="lImage" accept="image/*"></div>' +
        '<button class="btn btn-primary btn-sm" id="submitListing" type="button">Publish listing</button> <button class="btn btn-outline btn-sm" id="cancelListing" type="button">Cancel</button></div></div>' +
        '<div class="group-type-filters" id="listingFilters">' +
        '<button type="button" class="chip active" data-lstatus="available">Available</button>' +
        '<button type="button" class="chip" data-lstatus="all">All</button>' +
        '<button type="button" class="chip" data-lstatus="sold">Sold</button>' +
        '<button type="button" class="chip" data-ltype="sale">Sale</button>' +
        '<button type="button" class="chip" data-ltype="rent">Rent</button>' +
        '<button type="button" class="chip" data-ltype="free">Free</button></div>' +
        '<p class="tool-safety-note">Meet in public campus areas. Never share bank OTPs. Report suspicious listings.</p>' +
        '<div id="listingsGrid" class="features-grid"><div class="empty-state">Loading…</div></div>';

      var listingFilter = { status: "available", type: null };

      document.getElementById("btnNewListing").onclick = function () {
        if (isFeatureEnabled("allow_create_listing") === false) {
          toast("Creating listings is temporarily disabled by the platform admin", "error");
          return;
        }
        document.getElementById("listingForm").style.display = "block";
      };
      document.getElementById("cancelListing").onclick = function () { document.getElementById("listingForm").style.display = "none"; };
      document.getElementById("submitListing").onclick = async function () {
        var title = document.getElementById("lTitle").value.trim();
        if (!title) return toast("Title required", "error");
        var btn = document.getElementById("submitListing");
        btn.disabled = true; btn.classList.add("is-loading");
        try {
          var imageUrl = null;
          var file = document.getElementById("lImage").files && document.getElementById("lImage").files[0];
          if (file && StudeCoDB.uploadListingImage) {
            imageUrl = await StudeCoDB.uploadListingImage(file);
          }
          await StudeCoDB.createListing({
            title: title,
            description: document.getElementById("lDesc").value.trim(),
            category: document.getElementById("lCategory").value,
            price: parseFloat(document.getElementById("lPrice").value) || 0,
            listing_type: document.getElementById("lType").value,
            condition: document.getElementById("lCond").value,
            visibility: document.getElementById("lVis").value,
            image_url: imageUrl
          });
          toast("Listing published!", "success");
          renderMarketplace();
        } catch (e) { toast(e.message, "error"); }
        finally { btn.disabled = false; btn.classList.remove("is-loading"); }
      };

      async function fetchAndPaintListings() {
        var grid = document.getElementById("listingsGrid");
        if (!grid) return;
        grid.innerHTML = '<div class="empty-state">Loading…</div>';
        try {
          var searchVal = (document.getElementById("lSearch") && document.getElementById("lSearch").value.trim()) || null;
          var catVal = (document.getElementById("lCatFilter") && document.getElementById("lCatFilter").value) || "all";
          var items = await StudeCoDB.getListings({
            status: listingFilter.status,
            category: catVal !== "all" ? catVal : null,
            search: searchVal
          });
          items = (items || []).filter(function (item) {
            if (listingFilter.type && (item.listing_type || item.type) !== listingFilter.type) return false;
            return true;
          });
          if (!items.length) {
            grid.innerHTML = '<div class="empty-state"><p>No listings match these filters</p></div>';
            return;
          }
          grid.innerHTML = items.map(function (item) {
            var sold = (item.status === "sold");
            var safeImg = item.image_url ? safeUrl(item.image_url, "") : "";
            var metaParts = [item.category, item.condition, item.listing_type, item.visibility].filter(Boolean);
            return '<div class="listing-card' + (sold ? " is-sold" : "") + '">' +
              (safeImg ? '<img class="listing-card-img" src="' + escapeHtml(safeImg) + '" alt="' + escapeHtml(item.title) + '" loading="lazy">' : '') +
              '<div class="listing-card-body">' +
              "<h3 style=\"font-size:1.05rem;margin-bottom:0.3rem\">" + escapeHtml(item.title) + "</h3>" +
              '<div class="listing-price">' + (sold ? "Sold" : (item.listing_type === "free" ? "Free" : (Number(item.price).toLocaleString() + " MWK"))) + "</div>" +
              '<p style="font-size:0.9rem;color:var(--text-muted);margin:0.45rem 0">' + escapeHtml(item.description || "") + "</p>" +
              '<p class="meta-line">' + metaParts.map(escapeHtml).join(" · ") + "</p>" +
              '<div style="display:flex;align-items:center;gap:0.5rem;margin-top:0.75rem">' + avatarHtml(item.seller && item.seller.avatar_url, item.seller && item.seller.full_name, "sm") +
              '<span style="font-size:0.85rem">' + escapeHtml((item.seller && item.seller.full_name) || "Seller") + "</span></div>" +
              '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.75rem">' +
              (sold ? "" : (item.seller_id === user.id
                ? '<button class="btn btn-sm btn-outline" style="flex:1" onclick="markSold(\'' + item.id + '\')">Mark sold</button>'
                : '<button class="btn btn-sm btn-primary listing-contact" style="flex:1" data-seller="' + escapeHtml(item.seller_id || "") + '" data-title="' + escapeHtml(item.title || "") + '">Contact seller</button>')) +
              (item.seller_id !== user.id
                ? '<button type="button" class="btn btn-sm btn-outline listing-report" data-id="' + item.id + '">Report</button>'
                : "") +
              "</div></div></div>";
          }).join("");
          grid.querySelectorAll(".listing-contact").forEach(function (btn) {
            btn.onclick = function () {
              contactSeller(btn.getAttribute("data-seller"), btn.getAttribute("data-title") || "your listing");
            };
          });
          grid.querySelectorAll(".listing-report").forEach(function (btn) {
            btn.onclick = async function () {
              var reason = prompt("Why are you reporting this listing?");
              if (!reason || !String(reason).trim()) return;
              try {
                await StudeCoDB.submitReport({ targetType: "listing", targetId: btn.dataset.id, reason: String(reason).trim() });
                toast("Report submitted. Thank you.", "success");
              } catch (e) { toast(e.message || "Could not submit report", "error"); }
            };
          });
        } catch (e) {
          grid.innerHTML = '<div class="empty-state"><p>Could not load listings</p></div>';
        }
      }
      document.getElementById("lSearchBtn").onclick = fetchAndPaintListings;
      document.getElementById("lCatFilter").onchange = fetchAndPaintListings;
      document.getElementById("lSearch").onkeydown = function (e) { if (e.key === "Enter") fetchAndPaintListings(); };
      document.querySelectorAll("#listingFilters .chip").forEach(function (chip) {
        chip.onclick = function () {
          var st = chip.getAttribute("data-lstatus");
          var tp = chip.getAttribute("data-ltype");
          if (st) { listingFilter.status = st; listingFilter.type = null; }
          if (tp) { listingFilter.type = tp; listingFilter.status = "all"; }
          document.querySelectorAll("#listingFilters .chip").forEach(function (c) {
            var active = false;
            if (st && c.getAttribute("data-lstatus") === st) active = true;
            if (tp && c.getAttribute("data-ltype") === tp) active = true;
            c.classList.toggle("active", active);
          });
          fetchAndPaintListings();
        };
      });
      window.__studecoRefreshMarketplace = fetchAndPaintListings;
      fetchAndPaintListings();
    }
    window.markSold = async function (id) {
      try { await StudeCoDB.updateListingStatus(id, "sold"); toast("Updated", "success"); renderMarketplace(); }
      catch (e) { toast(e.message, "error"); }
    };
    window.contactSeller = async function (sellerId, itemTitle) {
      try {
        var conv = await StudeCoDB.startDirectConversation(sellerId);
        var cid = conv && (conv.id || conv);
        if (cid) {
          try { await StudeCoDB.sendMessage(cid, "Hi! I'm interested in your listing: " + itemTitle); } catch (e0) {}
          toast("Opening chat…", "success");
          location.href = "messages#conv:" + cid;
        }
      } catch (e) { toast(e.message, "error"); }
    };

    // ========== OPPORTUNITIES ==========
    async function renderOpportunities() {
      await loadFeatureFlags();
      if (isFeatureEnabled("opportunities") === false) {
        renderModuleDisabled("Opportunities", "Opportunities is temporarily disabled by the platform admin.");
        return;
      }
      var canPostOpp = isFeatureEnabled("opportunity_user_posts") !== false && isFeatureEnabled("opportunities") !== false;
      var savedOnly = false;
      pageTitle.textContent = "Opportunities";
      contentArea.innerHTML =
        '<div class="page-hero-card"><h2>Opportunities</h2><p>Scholarships, internships, events and research — matched to your campus.</p></div>' +
        '<div class="card" style="margin-bottom:1.25rem">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem">' +
        '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;align-items:center;flex:1;min-width:240px">' +
        '<input id="oppSearch" placeholder="Search title or keyword…" style="flex:1;min-width:160px;max-width:260px">' +
        '<select id="oppCat"><option value="">All categories</option><option value="scholarship">Scholarships</option><option value="internship">Internships</option><option value="job">Jobs</option><option value="competition">Competitions</option><option value="event">Events</option><option value="research">Research</option></select>' +
        '<button class="btn btn-outline btn-sm" type="button" id="oppSavedToggle">Saved only</button>' +
        '<button class="btn btn-outline btn-sm" type="button" id="oppFilter">Filter</button></div>' +
        '<button class="btn btn-primary btn-sm" type="button" id="btnNewOpp">+ Post opportunity</button></div>' +
        '<div id="oppForm" class="friendly-form" style="display:none;margin-top:1rem;padding-top:1rem;border-top:1px solid var(--border)">' +
        '<div class="form-row"><div class="form-group"><label>Title</label><input id="oppTitle" placeholder="e.g. National Bank internship 2026"></div>' +
        '<div class="form-group"><label>Category</label><select id="oppNewCat"><option value="scholarship">Scholarship</option><option value="internship">Internship</option><option value="job">Job</option><option value="competition">Competition</option><option value="event">Event</option><option value="research">Research</option><option value="other">Other</option></select></div></div>' +
        '<div class="form-group"><label>Description</label><textarea id="oppDesc" rows="3" placeholder="Eligibility, benefits, how to apply…"></textarea></div>' +
        '<div class="form-row"><div class="form-group"><label>Link</label><input id="oppLink" placeholder="https://…"></div>' +
        '<div class="form-group"><label>Deadline</label><input id="oppDeadline" type="date"></div></div>' +
        '<button class="btn btn-primary btn-sm" type="button" id="submitOpp">Publish</button> <button class="btn btn-outline btn-sm" type="button" id="cancelOpp">Cancel</button></div></div>' +
        '<div id="oppList" class="features-grid"><div class="empty-state">Loading…</div></div>';

      document.getElementById("oppFilter").onclick = loadOpps;
      document.getElementById("oppCat").onchange = loadOpps;
      document.getElementById("oppSearch").onkeydown = function (e) { if (e.key === "Enter") loadOpps(); };
      document.getElementById("oppSavedToggle").onclick = function () {
        savedOnly = !savedOnly;
        this.classList.toggle("active", savedOnly);
        this.textContent = savedOnly ? "Showing saved" : "Saved only";
        loadOpps();
      };
      var btnNewOpp = document.getElementById("btnNewOpp");
      if (btnNewOpp) {
        if (!canPostOpp) btnNewOpp.style.display = "none";
        else btnNewOpp.onclick = function () { document.getElementById("oppForm").style.display = "block"; };
      }
      document.getElementById("cancelOpp").onclick = function () { document.getElementById("oppForm").style.display = "none"; };
      document.getElementById("submitOpp").onclick = async function () {
        var title = document.getElementById("oppTitle").value.trim();
        if (!title) return toast("Title required", "error");
        var rawLink = document.getElementById("oppLink").value.trim();
        if (rawLink && safeUrl(rawLink, "") === "") return toast("Enter a valid http(s) link", "error");
        try {
          await StudeCoDB.createOpportunity({
            title: title,
            description: document.getElementById("oppDesc").value.trim(),
            category: document.getElementById("oppNewCat").value,
            link_url: rawLink || null,
            deadline: document.getElementById("oppDeadline").value || null
          });
          toast("Opportunity published", "success");
          document.getElementById("oppForm").style.display = "none";
          loadOpps();
        } catch (e) { toast(e.message, "error"); }
      };
      window.__studecoRefreshOpportunities = loadOpps;
      loadOpps();

      async function loadOpps() {
        var list = document.getElementById("oppList");
        if (!list) return;
        list.innerHTML = '<div class="empty-state">Loading…</div>';
        try {
          var cat = document.getElementById("oppCat").value || null;
          var q = (document.getElementById("oppSearch").value || "").trim().toLowerCase();
          var opps = await StudeCoDB.getOpportunities({ category: cat });
          var saved = {};
          try { saved = await StudeCoDB.getSavedOpportunityIds(); } catch (e) {}
          opps = (opps || []).filter(function (o) {
            if (savedOnly && !saved[o.id]) return false;
            if (q && ((o.title || "") + " " + (o.description || "")).toLowerCase().indexOf(q) < 0) return false;
            return true;
          });
          if (!opps.length) {
            list.innerHTML = '<div class="empty-state"><p>' + (savedOnly ? "No saved opportunities yet." : "No opportunities match your filters.") + "</p></div>";
            return;
          }
          list.innerHTML = opps.map(function (o) {
            var isSaved = !!saved[o.id];
            var link = safeUrl(o.link || o.link_url || "", "");
            var deadlineHtml = "";
            if (o.deadline) {
              var cls = "";
              var note = "Deadline: " + o.deadline;
              try {
                var days = Math.ceil((new Date(o.deadline) - new Date()) / 86400000);
                if (days < 0) { cls = " expired"; note = "Closed · " + o.deadline; }
                else if (days <= 7) { cls = " soon"; note = "Closing in " + days + " day" + (days === 1 ? "" : "s") + " · " + o.deadline; }
              } catch (eD) {}
              deadlineHtml = '<p class="opp-deadline' + cls + '">' + escapeHtml(note) + "</p>";
            }
            return '<div class="feature-card">' +
              '<span class="meta-kicker">' + escapeHtml(String(o.category || "opportunity").replace(/_/g, " ")) + "</span>" +
              "<h3>" + escapeHtml(o.title) + "</h3><p>" + escapeHtml(o.description || "") + "</p>" +
              deadlineHtml +
              '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.75rem;align-items:center">' +
              (link ? '<a class="btn btn-sm btn-primary" href="' + escapeHtml(link) + '" target="_blank" rel="noopener">Apply / Info</a>' : "") +
              '<button type="button" class="btn btn-sm btn-outline opp-save" data-id="' + o.id + '">' + (isSaved ? "Saved" : "Save") + "</button>" +
              "</div></div>";
          }).join("");
          list.querySelectorAll(".opp-save").forEach(function (b) {
            b.onclick = async function () {
              try {
                var on = await StudeCoDB.toggleSaveOpportunity(b.dataset.id);
                toast(on ? "Saved" : "Removed", "success");
                loadOpps();
              } catch (e) { toast(e.message || "Could not update saved state", "error"); }
            };
          });
        } catch (e) {
          list.innerHTML = '<div class="empty-state"><p>Could not load</p></div>';
        }
      }
    }

    // ========== PLANNER ==========
    async function renderPlanner() {
      await loadFeatureFlags();
      pageTitle.textContent = "Planner";
      if (isFeatureEnabled("planner") === false) {
        renderModuleDisabled("Planner", "Planner is temporarily disabled by the platform admin.");
        return;
      }
      var uidKey = (user && user.id) ? user.id : "guest";
      var ttKey = "studeco_timetable_" + uidKey;
      var examKey = "studeco_exams_" + uidKey;
      function readLocal(key) {
        try { var v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; }
        catch (e) { return []; }
      }
      function writeLocal(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
      }

      contentArea.innerHTML =
        '<div class="planner-shell">' +
        '<div class="planner-hero"><div><h2>Your planner</h2><p>Tasks synced live with Android, plus your weekly timetable and exam countdowns.</p></div></div>' +
        '<div class="segmented-tabs" id="plannerTabs" role="tablist">' +
        '<button type="button" class="seg-tab active" data-ptab="tasks">Tasks</button>' +
        '<button type="button" class="seg-tab" data-ptab="timetable">Timetable</button>' +
        '<button type="button" class="seg-tab" data-ptab="exams">Exam countdowns</button>' +
        '</div>' +
        '<div id="plannerTabTasks">' +
        '<div id="plannerStats" class="planner-stats"></div>' +
        '<div class="planner-compose card">' +
        '<input id="taskTitle" placeholder="What do you need to get done?" class="planner-title-input">' +
        '<div class="planner-compose-row">' +
        '<input id="taskDue" type="date">' +
        '<select id="taskPri"><option value="medium" selected>Medium priority</option><option value="high">High priority</option><option value="low">Low priority</option></select>' +
        '<select id="taskCategory"><option value="general">General</option><option value="assignment">Assignment</option><option value="exam">Exam</option><option value="revision">Revision</option><option value="personal">Personal</option></select>' +
        '<button class="btn btn-primary" id="addTask" type="button">Add task</button></div>' +
        '<input id="taskNotes" placeholder="Optional notes" class="planner-notes-input" style="margin-top:0.5rem;width:100%"></div>' +
        '<div class="planner-cols">' +
        '<section class="planner-col"><h3>Today</h3><div id="tasksToday" class="planner-list"></div></section>' +
        '<section class="planner-col"><h3>Upcoming</h3><div id="tasksUpcoming" class="planner-list"></div></section>' +
        '<section class="planner-col"><h3>Done</h3><div id="tasksDone" class="planner-list"></div></section>' +
        '</div></div>' +
        '<div id="plannerTabTimetable" style="display:none">' +
        '<div class="card" style="margin-bottom:1rem">' +
        '<div class="form-row"><div class="form-group"><label>Day</label><select id="ttDay"><option value="Monday">Monday</option><option value="Tuesday">Tuesday</option><option value="Wednesday">Wednesday</option><option value="Thursday">Thursday</option><option value="Friday">Friday</option><option value="Saturday">Saturday</option><option value="Sunday">Sunday</option></select></div>' +
        '<div class="form-group"><label>Course / Subject</label><input id="ttCourse" placeholder="e.g. Data Structures"></div></div>' +
        '<div class="form-row"><div class="form-group"><label>Start</label><input id="ttStart" type="time" value="08:00"></div>' +
        '<div class="form-group"><label>End</label><input id="ttEnd" type="time" value="10:00"></div>' +
        '<div class="form-group"><label>Room (optional)</label><input id="ttRoom" placeholder="e.g. LT 2"></div></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="ttAddBtn">Add class</button></div>' +
        '<div id="ttList" class="timetable-grid"></div></div>' +
        '<div id="plannerTabExams" style="display:none">' +
        '<div class="card" style="margin-bottom:1rem">' +
        '<div class="form-row"><div class="form-group"><label>Exam title</label><input id="exTitle" placeholder="e.g. Organic Chemistry Final"></div>' +
        '<div class="form-group"><label>Exam date</label><input id="exDate" type="date"></div></div>' +
        '<div class="form-group"><label>Venue / notes (optional)</label><input id="exVenue" placeholder="e.g. Main Hall"></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="exAddBtn">Add countdown</button></div>' +
        '<div id="exList" class="exam-grid"></div></div>' +
        '</div>';

      document.querySelectorAll("#plannerTabs .seg-tab").forEach(function (tab) {
        tab.onclick = function () {
          var t = tab.getAttribute("data-ptab");
          document.querySelectorAll("#plannerTabs .seg-tab").forEach(function (b) { b.classList.toggle("active", b === tab); });
          document.getElementById("plannerTabTasks").style.display = t === "tasks" ? "block" : "none";
          document.getElementById("plannerTabTimetable").style.display = t === "timetable" ? "block" : "none";
          document.getElementById("plannerTabExams").style.display = t === "exams" ? "block" : "none";
        };
      });

      function renderTimetable() {
        var box = document.getElementById("ttList");
        if (!box) return;
        var entries = readLocal(ttKey);
        if (!entries.length) { box.innerHTML = '<div class="empty-state"><p>No classes added yet.</p></div>'; return; }
        var daysOrder = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
        box.innerHTML = daysOrder.map(function (day) {
          var dayItems = entries.filter(function (e) { return e.day === day; }).sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
          if (!dayItems.length) return "";
          return '<div class="tt-day-card"><h4>' + day + '</h4>' + dayItems.map(function (e) {
            return '<div class="tt-slot"><span class="tt-time">' + escapeHtml(e.start) + '–' + escapeHtml(e.end) + '</span>' +
              '<div class="tt-info"><strong>' + escapeHtml(e.course) + '</strong>' + (e.room ? '<span>' + escapeHtml(e.room) + '</span>' : '') + '</div>' +
              '<button type="button" class="task-del tt-del" data-id="' + escapeHtml(e.id) + '" title="Remove">✕</button></div>';
          }).join("") + '</div>';
        }).join("");
        box.querySelectorAll(".tt-del").forEach(function (b) {
          b.onclick = function () {
            writeLocal(ttKey, readLocal(ttKey).filter(function (e) { return e.id !== b.dataset.id; }));
            renderTimetable();
          };
        });
      }
      document.getElementById("ttAddBtn").onclick = function () {
        var course = document.getElementById("ttCourse").value.trim();
        if (!course) return toast("Enter a course name", "error");
        var arr = readLocal(ttKey);
        arr.push({
          id: "tt_" + Date.now(),
          day: document.getElementById("ttDay").value,
          course: course,
          start: document.getElementById("ttStart").value || "08:00",
          end: document.getElementById("ttEnd").value || "10:00",
          room: document.getElementById("ttRoom").value.trim()
        });
        writeLocal(ttKey, arr);
        document.getElementById("ttCourse").value = "";
        document.getElementById("ttRoom").value = "";
        renderTimetable();
      };
      renderTimetable();

      function renderExams() {
        var box = document.getElementById("exList");
        if (!box) return;
        var items = readLocal(examKey).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
        if (!items.length) { box.innerHTML = '<div class="empty-state"><p>Add your upcoming exam dates to see live countdowns.</p></div>'; return; }
        box.innerHTML = items.map(function (ex) {
          var days = Math.ceil((new Date(ex.date) - new Date()) / 86400000);
          var label = days < 0 ? "Completed" : days === 0 ? "Today" : days + (days === 1 ? " day left" : " days left");
          return '<article class="exam-card' + (days >= 0 && days <= 7 ? " is-soon" : "") + '">' +
            '<div class="exam-count">' + escapeHtml(label) + '</div>' +
            '<strong>' + escapeHtml(ex.title) + '</strong>' +
            '<p class="meta-line">' + escapeHtml(ex.date) + (ex.venue ? (" · " + escapeHtml(ex.venue)) : "") + '</p>' +
            '<button type="button" class="btn btn-sm btn-outline ex-del" data-id="' + escapeHtml(ex.id) + '" style="margin-top:0.5rem">Remove</button></article>';
        }).join("");
        box.querySelectorAll(".ex-del").forEach(function (b) {
          b.onclick = function () {
            writeLocal(examKey, readLocal(examKey).filter(function (e) { return e.id !== b.dataset.id; }));
            renderExams();
          };
        });
      }
      document.getElementById("exAddBtn").onclick = function () {
        var title = document.getElementById("exTitle").value.trim();
        var date = document.getElementById("exDate").value;
        if (!title || !date) return toast("Enter both exam title and date", "error");
        var arr = readLocal(examKey);
        arr.push({ id: "ex_" + Date.now(), title: title, date: date, venue: document.getElementById("exVenue").value.trim() });
        writeLocal(examKey, arr);
        document.getElementById("exTitle").value = "";
        document.getElementById("exVenue").value = "";
        renderExams();
      };
      renderExams();

      document.getElementById("addTask").onclick = async function () {
        var title = document.getElementById("taskTitle").value.trim();
        if (!title) return toast("Enter a task", "error");
        try {
          await StudeCoDB.createTask(
            title,
            document.getElementById("taskDue").value || null,
            document.getElementById("taskPri").value,
            (document.getElementById("taskNotes") && document.getElementById("taskNotes").value) || "",
            (document.getElementById("taskCategory") && document.getElementById("taskCategory").value) || "general"
          );
          if (document.getElementById("taskNotes")) document.getElementById("taskNotes").value = "";
          toast("Task added", "success");
          document.getElementById("taskTitle").value = "";
          loadTasks();
        } catch (e) { toast(e.message, "error"); }
      };
      document.getElementById("taskTitle").onkeydown = function (e) {
        if (e.key === "Enter") document.getElementById("addTask").click();
      };
      window.__studecoRefreshPlanner = loadTasks;
      loadTasks();
    }
    async function loadTasks() {
      var todayEl = document.getElementById("tasksToday");
      var upEl = document.getElementById("tasksUpcoming");
      var doneEl = document.getElementById("tasksDone");
      if (!todayEl) return;
      todayEl.innerHTML = upEl.innerHTML = doneEl.innerHTML = '<div class="planner-loading">Loading…</div>';
      try {
        var tasks = await StudeCoDB.getTasks();
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        var todayStr = today.toISOString().slice(0, 10);
        var groups = { today: [], upcoming: [], done: [] };
        (tasks || []).forEach(function (t) {
          if (t.completed) groups.done.push(t);
          else if (t.due_date && t.due_date <= todayStr) groups.today.push(t);
          else if (!t.due_date) groups.today.push(t);
          else groups.upcoming.push(t);
        });
        function card(t) {
          var pri = (t.priority === "normal" || !t.priority) ? "medium" : t.priority;
          return '<article class="task-card pri-' + escapeHtml(pri) + (t.completed ? " is-done" : "") + '">' +
            '<label class="task-check"><input type="checkbox" ' + (t.completed ? "checked" : "") + ' data-toggle="' + t.id + '"><span></span></label>' +
            '<div class="task-body"><div class="task-title">' + escapeHtml(t.title) + "</div>" +
            '<div class="task-meta">' +
            (t.due_date ? '<span class="task-due">Due ' + escapeHtml(t.due_date) + "</span>" : '<span class="task-due">No due date</span>') +
            (t.category && t.category !== "general" ? '<span class="meta-dot">· ' + escapeHtml(t.category) + "</span>" : "") +
            '<span class="meta-dot pri-label-' + escapeHtml(pri) + '">· ' + escapeHtml(pri.charAt(0).toUpperCase() + pri.slice(1)) + '</span>' +
            '</div></div>' +
            '<button type="button" class="task-del" data-del="' + t.id + '" title="Delete">✕</button></article>';
        }
        function fill(el, arr, empty) {
          if (!arr.length) el.innerHTML = '<div class="planner-empty">' + empty + "</div>";
          else el.innerHTML = arr.map(card).join("");
        }
        var stats = document.getElementById("plannerStats");
        if (stats) {
          var total = (tasks || []).length;
          var doneN = groups.done.length;
          var openN = total - doneN;
          var highN = (tasks || []).filter(function (t) { return !t.completed && t.priority === "high"; }).length;
          stats.innerHTML =
            '<div class="planner-stat"><strong>' + openN + "</strong><span>Open</span></div>" +
            '<div class="planner-stat"><strong>' + doneN + "</strong><span>Done</span></div>" +
            '<div class="planner-stat"><strong>' + highN + "</strong><span>High priority</span></div>" +
            '<div class="planner-stat"><strong>' + total + "</strong><span>Total</span></div>";
        }
        fill(todayEl, groups.today, "Nothing due today — add a task");
        fill(upEl, groups.upcoming, "No upcoming deadlines");
        fill(doneEl, groups.done, "Completed tasks appear here");
        contentArea.querySelectorAll("[data-toggle]").forEach(function (cb) {
          cb.onchange = function () { toggleTask(cb.getAttribute("data-toggle"), cb.checked); };
        });
        contentArea.querySelectorAll("[data-del]").forEach(function (btn) {
          btn.onclick = function () { deleteTask(btn.getAttribute("data-del")); };
        });
      } catch (e) {
        todayEl.innerHTML = '<div class="planner-empty">Could not load tasks.</div>';
        upEl.innerHTML = doneEl.innerHTML = "";
      }
    }
    window.toggleTask = async function (id, completed) {
      try { await StudeCoDB.toggleTask(id, completed); loadTasks(); } catch (e) { toast(e.message, "error"); }
    };
    window.deleteTask = async function (id) {
      try { await StudeCoDB.deleteTask(id); toast("Deleted", "success"); loadTasks(); } catch (e) { toast(e.message, "error"); }
    };

    // ========== AI ==========


    /** Attractive gate when a shared post is opened while signed out */
    function showGuestPostGate(opts) {
      opts = opts || {};
      var existing = document.getElementById("guestPostGate");
      if (existing) existing.remove();
      var ret = encodeURIComponent(location.pathname + location.search + location.hash);
      var overlay = document.createElement("div");
      overlay.id = "guestPostGate";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-label", "Sign in to continue");
      overlay.innerHTML =
        '<div class="gpg-backdrop"></div>' +
        '<div class="gpg-card">' +
          '<div class="gpg-badge">Shared on Stude-Co</div>' +
          '<h2>Join to open this post</h2>' +
          '<p class="gpg-lead">This campus post is part of the Stude-Co student network. Create a free account, open the app, or go back.</p>' +
          '<ul class="gpg-perks">' +
            '<li>Study notes, past papers &amp; AI Tutor</li>' +
            '<li>Campus communities &amp; messaging</li>' +
            '<li>Same account on web and Android</li>' +
          '</ul>' +
          '<div class="gpg-actions">' +
            '<a class="btn btn-primary gpg-btn" href="signup?next=' + ret + '">Create free account</a>' +
            '<a class="btn btn-outline gpg-btn" href="login?next=' + ret + '">Log in</a>' +
            '<a class="btn btn-outline gpg-btn" href="download">Download the app</a>' +
            '<button type="button" class="btn btn-outline gpg-btn gpg-back" id="gpgBack">Go back</button>' +
          '</div>' +
          '<p class="gpg-foot">Built by Celma Tech · Malawi</p>' +
        '</div>';
      // styles once
      if (!document.getElementById("guestPostGateStyles")) {
        var st = document.createElement("style");
        st.id = "guestPostGateStyles";
        st.textContent =
          "#guestPostGate{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:1.25rem;}" +
          "#guestPostGate .gpg-backdrop{position:absolute;inset:0;background:rgba(15,23,42,.55);backdrop-filter:blur(6px);}" +
          "#guestPostGate .gpg-card{position:relative;z-index:1;width:100%;max-width:420px;background:var(--card,#fff);border:1px solid var(--border,#e5e7eb);border-radius:20px;padding:1.75rem 1.5rem 1.35rem;box-shadow:0 24px 60px rgba(15,23,42,.28);text-align:center;}" +
          "#guestPostGate .gpg-badge{display:inline-block;font-size:.72rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#1a56db;background:#e1effe;padding:.3rem .7rem;border-radius:999px;margin-bottom:.85rem;}" +
          "#guestPostGate h2{margin:0 0 .5rem;font-size:1.35rem;letter-spacing:-.03em;}" +
          "#guestPostGate .gpg-lead{margin:0 0 1rem;color:var(--text-muted,#6b7280);font-size:.95rem;line-height:1.5;}" +
          "#guestPostGate .gpg-perks{list-style:none;padding:0;margin:0 0 1.25rem;text-align:left;}" +
          "#guestPostGate .gpg-perks li{position:relative;padding:.35rem 0 .35rem 1.35rem;font-size:.9rem;color:var(--text,#1f2a37);}" +
          "#guestPostGate .gpg-perks li:before{content:'✓';position:absolute;left:0;color:#0e9f6e;font-weight:800;}" +
          "#guestPostGate .gpg-actions{display:flex;flex-direction:column;gap:.55rem;}" +
          "#guestPostGate .gpg-btn{width:100%;justify-content:center;}" +
          "#guestPostGate .gpg-foot{margin:.9rem 0 0;font-size:.78rem;color:var(--text-muted,#6b7280);}";
        document.head.appendChild(st);
      }
      document.body.appendChild(overlay);
      var back = document.getElementById("gpgBack");
      if (back) {
        back.onclick = function () {
          if (window.history.length > 1) history.back();
          else location.href = "/";
        };
      }
      return overlay;
    }

    /** Resolve shared post id from app/web deep links.
     * Supports:
     *   /post/{uuid}          (Android share format)
     *   /p/{uuid}
     *   post.html?id={uuid}
     *   post.html?post={uuid}
     *   #post:{uuid}
     */
    function resolvePostIdFromLocation() {
      function cleanId(raw) {
        if (!raw) return null;
        var id = String(raw).trim().split("?")[0].split("#")[0].split("&")[0];
        // UUID or generic id (8+ chars, allow letters/digits/dash/underscore)
        if (/^[0-9a-zA-Z_-]{8,}$/.test(id)) return id;
        return null;
      }
      try {
        var q = new URLSearchParams(location.search || "");
        var fromQ = cleanId(q.get("id") || q.get("post") || q.get("post_id") || q.get("p"));
        if (fromQ) return fromQ;
      } catch (e0) {}
      try {
        var path = (location.pathname || "").replace(/\/+$/, "");
        // /post/{id}, /p/{id}, optional repo base /repo/post/{id}
        var m = path.match(/\/(?:post|p)\/([0-9a-zA-Z_-]{8,})(?:\/|$)/i);
        if (m && m[1]) return cleanId(m[1]);
        var parts = path.split("/").filter(Boolean);
        for (var i = 0; i < parts.length - 1; i++) {
          if (parts[i] === "post" || parts[i] === "p") {
            var cand = cleanId(parts[i + 1]);
            if (cand) return cand;
          }
        }
        // post.html leftover segment after rewrite failure
        if (parts.length && /post\.html$/i.test(parts[parts.length - 1]) === false) {
          /* no-op */
        }
      } catch (e) {}
      try {
        var h = (location.hash || "").replace(/^#/, "");
        if (h.indexOf("post:") >= 0) {
          var hid = cleanId(h.split("post:")[1]);
          if (hid) return hid;
        }
        if (h.indexOf("post=") >= 0) {
          var hid2 = cleanId(h.split("post=")[1]);
          if (hid2) return hid2;
        }
      } catch (e3) {}
      try {
        var stored = sessionStorage.getItem("studeco_pending_post_id");
        if (stored) {
          sessionStorage.removeItem("studeco_pending_post_id");
          var sid = cleanId(stored);
          if (sid) return sid;
        }
      } catch (e4) {}
      // Last resort: any long token after post= in full href
      try {
        var full = String(location.href || "");
        var m2 = full.match(/[?&#/](?:post|id|post_id)=([0-9a-zA-Z_-]{8,})/i);
        if (m2) return cleanId(m2[1]);
        var m3 = full.match(/\/(?:post|p)\/([0-9a-zA-Z_-]{8,})/i);
        if (m3) return cleanId(m3[1]);
      } catch (e5) {}
      return null;
    }

    async function renderPostDetail() {
      pageTitle.textContent = "Post";
      var postId = resolvePostIdFromLocation();
      var shareUrl = postId ? ("https://studeco.space/post/" + encodeURIComponent(postId)) : "";
      var appUrl = postId ? ("studeco://post/" + encodeURIComponent(postId)) : "";
      contentArea.innerHTML =
        '<div class="post-detail-wrap">' +
        '<div style="margin-bottom:0.75rem;display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap">' +
        '<a href="dashboard" class="btn btn-sm btn-outline">← Back to feed</a>' +
        (postId ? ('<div style="display:flex;gap:0.45rem;flex-wrap:wrap">' +
          '<button type="button" class="btn btn-sm btn-outline" id="btnCopyPostLink">Copy link</button>' +
          '<a class="btn btn-sm btn-primary" href="' + escapeHtml(appUrl) + '">Open in app</a>' +
          '</div>') : '') +
        '</div>' +
        '<div id="postDetailCard" class="card"><div class="empty-state"><p>Loading post…</p></div></div>' +
        '<div id="postDetailComments" class="card" style="margin-top:1rem;display:none"></div></div>';
      document.getElementById("btnCopyPostLink")?.addEventListener("click", function () {
        copyTextToClipboard(shareUrl, "Post link copied");
      });

      if (!postId) {
        document.getElementById("postDetailCard").innerHTML =
          '<div class="empty-state"><h3>Post not found</h3><p>This link is missing a post id. Shared links look like <code>/post/&lt;id&gt;</code>.</p><a class="btn btn-primary btn-sm" href="dashboard">Go to Home</a></div>';
        return;
      }

      try {
        var p = await StudeCoDB.getPostById(postId);
        if (!p) {
          if (!user || user.isGuest || !user.id) {
            try { showGuestPostGate({ postId: postId }); } catch (eG2) {}
          }
          var ret = encodeURIComponent(location.pathname + location.search + location.hash);
          document.getElementById("postDetailCard").innerHTML =
            '<div class="empty-state"><h3>Post unavailable</h3><p>This post may be private, deleted, or restricted. Sign in with the same Stude-Co account used in the app.</p>' +
            '<p style="margin-top:1rem"><a class="btn btn-primary btn-sm" href="login?next=' + ret + '">Log in to view</a> ' +
            '<a class="btn btn-outline btn-sm" href="signup?next=' + ret + '">Sign up free</a> ' +
            '<a class="btn btn-outline btn-sm" href="download">Get the app</a></p></div>';
          return;
        }
        document.title = ((p.author && p.author.full_name) ? (p.author.full_name + " · ") : "") + "Post – Stude-Co";
        // Guests must sign up / log in / download — show advanced gate
        if (!user || user.isGuest || !user.id) {
          try { showGuestPostGate({ postId: postId }); } catch (eG) {}
        }

        var reactions = {};
        var bookmarks = {};
        try {
          var rx = await StudeCoDB.getMyReactionMap([p.id]);
          if (rx) reactions = rx;
          var bm = await StudeCoDB.getBookmarkMap([p.id]);
          if (bm) bookmarks = bm;
        } catch (e) {}
        var list = document.createElement("div");
        list.id = "feedList";
        list.className = "feed-list";
        document.getElementById("postDetailCard").innerHTML = "";
        document.getElementById("postDetailCard").appendChild(list);
        renderFeedPosts(list, [p], { reactions: reactions, bookmarks: bookmarks });
        // Open comments by default on detail page
        setTimeout(function () { toggleComments(p.id); }, 200);
      } catch (e) {
        document.getElementById("postDetailCard").innerHTML =
          '<div class="empty-state"><h3>Could not load post</h3><p>' + escapeHtml(e.message || "Error") + '</p></div>';
      }
    }

    async function renderAI() {
      await loadFeatureFlags();
      pageTitle.textContent = "AI Tutor";
      if (isFeatureEnabled("aiTutor") === false) {
        renderModuleDisabled("AI Tutor", "AI Tutor is temporarily disabled by the platform admin.");
        return;
      }
      var historyKey = "studeco_ai_history_" + (user && user.id ? user.id : "anon");
      var messages = [];
      try { messages = JSON.parse(localStorage.getItem(historyKey) || "[]"); } catch (e) { messages = []; }
      if (!Array.isArray(messages)) messages = [];
      var defaultSubject = (user && user.programme) ? String(user.programme).slice(0, 80) : ((user && user.educationLevel === "secondary") ? "Secondary studies" : "General");
      var activeMode = "tutor";

      contentArea.innerHTML =
        '<div class="ai-shell">' +
        '<aside class="ai-sidebar">' +
        '<div class="ai-sidebar-head"><h2>AI Tutor</h2><p id="aiQuotaText">Checking daily quota…</p></div>' +
        '<div class="form-group" style="margin-bottom:0.65rem"><label for="aiSubject">Subject</label><input id="aiSubject" value="' + escapeHtml(defaultSubject) + '" placeholder="e.g. Calculus, Biology"></div>' +
        '<div class="form-group" style="margin-bottom:0.75rem"><label for="aiMode">Mode</label><select id="aiMode"><option value="tutor">Tutor explanation</option><option value="quiz">Quiz &amp; practice</option><option value="summary">Concise summary</option></select></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="aiNewChat" style="width:100%;margin-bottom:0.75rem">+ New conversation</button>' +
        '<div class="ai-tools-label">Study tools</div>' +
        '<div class="ai-tools">' +
        '<button type="button" class="ai-tool" data-mode="tutor" data-prompt="Explain this concept in simple steps for a student: ">Explain a concept</button>' +
        '<button type="button" class="ai-tool" data-mode="summary" data-prompt="Summarize the following study material into key points and a short revision checklist: ">Summarize material</button>' +
        '<button type="button" class="ai-tool" data-mode="quiz" data-prompt="Generate 5 revision questions with brief answers on: ">Revision questions</button>' +
        '<button type="button" class="ai-tool" data-mode="quiz" data-prompt="Create 5 multiple-choice questions with correct answers marked on: ">Multiple-choice quiz</button>' +
        '<button type="button" class="ai-tool" data-mode="summary" data-prompt="Create flashcards (Q/A pairs) for: ">Flashcards</button>' +
        '<button type="button" class="ai-tool" data-mode="tutor" data-prompt="Build a 7-day study plan for: ">Study plan</button>' +
        '<button type="button" class="ai-tool" data-mode="tutor" data-prompt="Explain this calculation step by step: ">Explain calculation</button>' +
        '</div>' +
        '<p class="ai-disclaimer">AI can make mistakes. Verify important answers with your notes, lecturers, or official sources.</p>' +
        '</aside>' +
        '<section class="ai-main">' +
        '<div id="aiMessages" class="ai-messages"></div>' +
        '<div id="aiFollowUps" class="ai-followups" hidden></div>' +
        '<div id="aiStatus" class="ai-status" hidden></div>' +
        '<div class="ai-composer">' +
        '<textarea id="aiInput" rows="2" placeholder="Ask a study question…" maxlength="4000"></textarea>' +
        '<button type="button" class="btn btn-primary" id="aiSend">Send</button>' +
        '</div></section></div>';

      function saveHistory() {
        try { localStorage.setItem(historyKey, JSON.stringify(messages.slice(-40))); } catch (e) {}
      }

      async function refreshQuota() {
        var el = document.getElementById("aiQuotaText");
        if (!el || !StudeCoDB.getAiQuota) return;
        var q = await StudeCoDB.getAiQuota();
        if (!q) {
          el.textContent = "Academic help · verify important answers";
          return;
        }
        var rem = typeof q.remaining === "number" ? q.remaining : (typeof q.remainingQuota === "number" ? q.remainingQuota : null);
        var lim = typeof q.limit === "number" ? q.limit : (typeof q.dailyLimit === "number" ? q.dailyLimit : null);
        if (rem != null && lim != null) el.textContent = rem + " of " + lim + " prompts left today";
        else if (rem != null) el.textContent = rem + " prompts left today";
        else el.textContent = "Academic help · verify important answers";
      }
      refreshQuota();

      function renderFollowUps(items) {
        var wrap = document.getElementById("aiFollowUps");
        if (!wrap) return;
        if (!Array.isArray(items) || !items.length) {
          wrap.hidden = true;
          wrap.innerHTML = "";
          return;
        }
        wrap.hidden = false;
        wrap.innerHTML = items.slice(0, 4).map(function (q) {
          return '<button type="button" class="chip ai-followup-chip" data-q="' + escapeHtml(q) + '">' + escapeHtml(q) + '</button>';
        }).join("");
        wrap.querySelectorAll(".ai-followup-chip").forEach(function (b) {
          b.onclick = function () { sendAI(b.getAttribute("data-q") || ""); };
        });
      }

      function renderAiMessages() {
        var box = document.getElementById("aiMessages");
        if (!box) return;
        if (!messages.length) {
          box.innerHTML = '<div class="ai-empty"><h3>Ask the Stude-Co AI Tutor</h3><p>Pick a mode and study tool on the left, or ask any question about your course.</p></div>';
          return;
        }
        box.innerHTML = messages.map(function (m, idx) {
          var mine = m.role === "user";
          return '<div class="ai-msg ' + (mine ? "mine" : "bot") + '" data-idx="' + idx + '">' +
            '<div class="ai-msg-bubble ai-rich">' + (m.role === "assistant" ? formatAiContent(m.content || "") : formatPostContent(m.content || "")) + "</div>" +
            '<div class="ai-msg-actions">' +
            (!mine ? '<button type="button" class="ai-copy" data-idx="' + idx + '">Copy</button>' : "") +
            (!mine && idx === messages.length - 1 ? '<button type="button" class="ai-regen" data-idx="' + idx + '">Regenerate</button>' : "") +
            "</div></div>";
        }).join("");
        box.querySelectorAll(".ai-copy").forEach(function (btn) {
          btn.onclick = function () {
            var m = messages[parseInt(btn.dataset.idx, 10)];
            if (m) copyTextToClipboard(m.content || "", "Copied");
          };
        });
        box.querySelectorAll(".ai-regen").forEach(function (btn) {
          btn.onclick = function () {
            if (messages.length && messages[messages.length - 1].role === "assistant") messages.pop();
            var lastUser = null;
            for (var i = messages.length - 1; i >= 0; i--) {
              if (messages[i].role === "user") { lastUser = messages[i].content; break; }
            }
            if (lastUser) sendAI(lastUser, true);
            else toast("Nothing to regenerate", "info");
          };
        });
        box.scrollTop = box.scrollHeight;
      }

      async function getAccessToken() {
        try {
          var c = StudeCoAuth.getClient();
          if (!c) return null;
          var { data } = await c.auth.getSession();
          return data && data.session && data.session.access_token;
        } catch (e) { return null; }
      }

      function apiBase() {
        var base = (cfg.API_BASE_URL || "").replace(/\/$/, "");
        if (!base || base.indexOf("YOUR_BACKEND") >= 0) return "";
        return base;
      }

      async function sendAI(text, isRegen) {
        text = (text || "").trim();
        if (!text) return;
        var status = document.getElementById("aiStatus");
        var sendBtn = document.getElementById("aiSend");
        var input = document.getElementById("aiInput");
        var subjectEl = document.getElementById("aiSubject");
        var modeEl = document.getElementById("aiMode");
        if (modeEl) activeMode = modeEl.value || "tutor";
        var subject = (subjectEl && subjectEl.value.trim()) ? subjectEl.value.trim().slice(0, 80) : defaultSubject;

        if (!isRegen) {
          messages.push({ role: "user", content: text, at: Date.now() });
          if (input) input.value = "";
          renderAiMessages();
        }
        renderFollowUps([]);
        saveHistory();
        if (status) { status.hidden = false; status.textContent = "Thinking…"; }
        if (sendBtn) sendBtn.disabled = true;

        var token = await getAccessToken();
        var base = apiBase();
        if (!base) {
          if (status) status.hidden = true;
          if (sendBtn) sendBtn.disabled = false;
          messages.push({ role: "assistant", content: "AI Tutor backend is not configured yet. Please check your connection or try again later.", at: Date.now() });
          renderAiMessages();
          saveHistory();
          return;
        }

        var historyPayload = messages.slice(-8).filter(function (m) {
          return m && (m.role === "user" || m.role === "assistant") && m.content;
        }).map(function (m) {
          return { role: m.role, content: String(m.content).slice(0, 2000) };
        });
        if (historyPayload.length && historyPayload[historyPayload.length - 1].role === "user") {
          historyPayload = historyPayload.slice(0, -1);
        }
        if (!window.__studecoAiConvId) {
          window.__studecoAiConvId = "conv_" + (user && user.id ? user.id.slice(0, 8) : "web") + "_" + Date.now();
        }

        try {
          var endpoint = (cfg.AI_ENDPOINT && String(cfg.AI_ENDPOINT).indexOf("http") === 0)
            ? String(cfg.AI_ENDPOINT).replace(/\/$/, "")
            : (base + "/ai/chat");
          var resp = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + (token || "")
            },
            body: JSON.stringify({
              message: text,
              subject: subject,
              mode: activeMode,
              conversationId: window.__studecoAiConvId,
              history: historyPayload
            })
          });
          var data = {};
          try { data = await resp.json(); } catch (e) {}
          if (!resp.ok) {
            var err = data.error || data.message || ("Request failed (" + resp.status + ")");
            if (data.code === "AI_DISABLED") err = data.error || "AI Tutor is paused by the administrator.";
            if (data.code === "AI_QUOTA_EXCEEDED" || data.code === "AI_QUOTA") err = data.error || "You have used all AI Tutor prompts for today.";
            if (data.code === "AI_BUDGET_PAUSED") err = data.error || "AI Tutor has reached this month's campus limit.";
            if (data.code === "RATE_LIMIT") err = "Too many requests — wait a moment and try again.";
            if (resp.status === 401) err = "Session expired. Please log in again.";
            throw new Error(err);
          }
          var reply = data.reply || data.answer || data.message || "No response generated.";
          messages.push({ role: "assistant", content: reply, at: Date.now() });
          if (Array.isArray(data.suggestedFollowUps)) renderFollowUps(data.suggestedFollowUps);
          var remaining = (typeof data.remainingQuota === "number") ? data.remainingQuota
            : (typeof data.remaining === "number" ? data.remaining : null);
          if (remaining != null) {
            var qEl = document.getElementById("aiQuotaText");
            if (qEl) qEl.textContent = remaining + " prompts left today";
          }
          if (status) status.hidden = true;
          renderAiMessages();
          saveHistory();
        } catch (e) {
          if (status) status.hidden = true;
          toast(e.message || "AI request failed", "error");
          messages.push({ role: "assistant", content: "Sorry — I could not complete that request. " + (e.message || ""), at: Date.now() });
          renderAiMessages();
          saveHistory();
        } finally {
          if (sendBtn) sendBtn.disabled = false;
        }
      }

      document.getElementById("aiSend").onclick = function () { sendAI(document.getElementById("aiInput").value); };
      document.getElementById("aiInput").onkeydown = function (e) {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendAI(this.value); }
      };
      document.getElementById("aiNewChat").onclick = function () {
        if (messages.length && !confirm("Clear this conversation?")) return;
        messages = [];
        window.__studecoAiConvId = null;
        renderFollowUps([]);
        saveHistory();
        renderAiMessages();
      };
      document.querySelectorAll(".ai-tool").forEach(function (btn) {
        btn.onclick = function () {
          var mode = btn.getAttribute("data-mode");
          if (mode && document.getElementById("aiMode")) document.getElementById("aiMode").value = mode;
          var input = document.getElementById("aiInput");
          input.value = btn.getAttribute("data-prompt") || "";
          input.focus();
        };
      });
      renderAiMessages();
    }

    // ========== PROFILE + SETTINGS ==========
    async function renderProfile() {
      await loadFeatureFlags();
      pageTitle.textContent = "Profile & Settings";
      var u = StudeCoAuth.getCurrentUser();
      var profileShareUrl = "https://studeco.space/profile/" + encodeURIComponent(u.id || "");
      contentArea.innerHTML =
        '<div class="card" style="max-width:620px;margin-bottom:1.25rem">' +
        '<div style="display:flex;align-items:center;gap:1rem;margin-bottom:1.5rem;flex-wrap:wrap">' + avatarHtml(u.avatar_url, u.fullName, "lg") +
        '<div style="flex:1;min-width:190px"><h2 style="font-size:1.3rem">' + escapeHtml(u.fullName || "Student") + verifiedBadgeHtml(u) + "</h2>" +
        '<p style="color:var(--text-muted)">' + escapeHtml(u.email || "") +
        (u.email_verified || u.is_verified ? ' <span class="verified-text">· Verified</span>' : "") + "</p>" +
        '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.5rem">' +
        '<label class="btn btn-outline btn-sm" style="cursor:pointer;margin:0">Change photo<input type="file" id="avatarInput" accept="image/*" style="display:none"></label>' +
        '<button type="button" class="btn btn-outline btn-sm" id="btnCopyProfileLink">Copy profile link</button>' +
        '</div></div></div>' +
        '<div class="form-row"><div class="form-group"><label>Full name</label><input id="pName" value="' + escapeHtml(u.fullName || "") + '"></div>' +
        '<div class="form-group"><label>Programme / Class</label><input id="pProg" value="' + escapeHtml(u.programme || "") + '"></div></div>' +
        '<div class="form-row"><div class="form-group"><label>Age</label><input id="pAge" type="number" min="10" max="100" value="' + (u.age || "") + '"></div>' +
        '<div class="form-group"><label>Country</label><select id="pCountry"><option value="Malawi">Malawi</option><option value="Zambia">Zambia</option><option value="Tanzania">Tanzania</option><option value="Kenya">Kenya</option><option value="Other">Other</option></select></div></div>' +
        '<div class="form-group"><label>Bio</label><textarea id="pBio" rows="3" style="width:100%;padding:0.6rem;border:1px solid var(--border);border-radius:8px">' + escapeHtml(u.bio || "") + "</textarea></div>" +
        '<div class="form-row"><div class="form-group"><label>Institution</label><input value="' + escapeHtml(instLabel(u.institution)) + '" readonly></div>' +
        '<div class="form-group"><label>Education level</label><input value="' + (u.educationLevel === "secondary" ? "Secondary school" : "University") + '" readonly></div></div>' +
        '<div class="form-group"><label style="display:flex;align-items:center;gap:0.5rem"><input type="checkbox" id="pPublic" ' + (u.is_public !== false && !u.is_profile_private ? "checked" : "") + '> Public profile (others can view and search you — synced with the Android app).</label></div>' +
        '<button class="btn btn-primary" id="saveProfile" type="button">Save changes</button></div>' +
        '<div class="card" style="max-width:620px;margin-bottom:1.25rem"><h3 style="margin-bottom:0.75rem">Account settings</h3>' +
        '<p style="font-size:0.9rem;color:var(--text-muted);margin-bottom:1rem">Your feed and communities are filtered by your education level (' + (u.educationLevel === "secondary" ? "secondary school" : "university") + ").</p>" +
        '<div class="form-group" style="display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap">' +
        '<div><label style="margin:0">Appearance</label><p style="font-size:0.85rem;color:var(--text-muted);margin:0.25rem 0 0">Switch between light and dark theme</p></div>' +
        '<button type="button" class="btn btn-outline btn-sm" id="profileThemeBtn">' +
        (document.documentElement.getAttribute("data-theme") === "dark" ? "Switch to light" : "Switch to dark") +
        "</button></div>" +
        '<p style="font-size:0.9rem;margin-top:0.75rem"><strong>Plan:</strong> ' + escapeHtml((u.plan || "free").toUpperCase()) + "</p>" +
        '<div class="profile-logout-wrap">' +
        '<button type="button" class="btn btn-outline" id="profileLogoutBtn" style="width:100%;margin-top:1rem;border-color:var(--danger);color:var(--danger)">Log out</button>' +
        '</div></div>' +
        '<div class="card" style="max-width:620px;margin-bottom:1.25rem"><h3 style="margin-bottom:0.75rem">Saved posts</h3><div id="savedPostsBox"><p style="color:var(--text-muted);font-size:0.9rem">Loading…</p></div></div>' +
        '<div class="card" style="max-width:620px;margin-bottom:1.25rem"><h3 style="margin-bottom:0.75rem">Connections &amp; blocked users</h3><div id="friendRequests"><p style="color:var(--text-muted);font-size:0.9rem">Loading…</p></div><div id="friendsList" style="margin-top:1rem"></div><div id="blockedUsersList" style="margin-top:1rem"></div></div>' +
        '<div class="card" style="max-width:620px"><h3 style="margin-bottom:0.75rem">Institution verification</h3>' +
        '<p style="font-size:0.9rem;color:var(--text-muted);margin-bottom:0.75rem">Request a change to your institution or education level. Requests appear here and on the admin dashboard.</p>' +
        '<div class="form-row"><div class="form-group"><label>New education level</label><select id="reqLevel"><option value="university">University</option><option value="secondary">Secondary</option></select></div>' +
        '<div class="form-group"><label>Requested institution</label><input id="reqInst" placeholder="e.g. UNIMA or full school name"></div></div>' +
        '<div class="form-group"><label>Reason (optional)</label><input id="reqReason" placeholder="Transferred campus or typo in original name"></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="btnReqInst">Submit change request</button>' +
        '<div id="changeRequestsHistory" style="margin-top:1rem"></div>' +
        '<hr style="margin:1.25rem 0;border:none;border-top:1px solid var(--border)">' +
        '<h3 style="margin-bottom:0.5rem">Message platform admin</h3>' +
        '<div class="form-group"><label>Subject</label><input id="admSubj" placeholder="School not listed / verification"></div>' +
        '<div class="form-group"><label>Message</label><textarea id="admBody" rows="3" style="width:100%;padding:0.6rem;border:1px solid var(--border);border-radius:8px" placeholder="Explain your school and campus…"></textarea></div>' +
        '<button type="button" class="btn btn-outline btn-sm" id="btnAdmMsg">Send to admin</button></div>';

      var normCountry = String(u.country || "Malawi");
      if (normCountry.toUpperCase() === "MW") normCountry = "Malawi";
      if (normCountry.toUpperCase() === "ZM") normCountry = "Zambia";
      if (normCountry.toUpperCase() === "TZ") normCountry = "Tanzania";
      if (normCountry.toUpperCase() === "KE") normCountry = "Kenya";
      if (normCountry.toUpperCase() === "OTHER") normCountry = "Other";
      var countrySel = document.getElementById("pCountry");
      if (countrySel) countrySel.value = normCountry;
      if (document.getElementById("reqLevel")) document.getElementById("reqLevel").value = u.educationLevel === "secondary" ? "secondary" : "university";

      applyUploadFlagsIn(contentArea);
      document.getElementById("btnCopyProfileLink")?.addEventListener("click", function () {
        copyTextToClipboard(profileShareUrl, "Profile link copied");
      });
      document.getElementById("profileThemeBtn")?.addEventListener("click", function () {
        var cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
        var next = cur === "dark" ? "light" : "dark";
        applyTheme(next);
        var b = document.getElementById("profileThemeBtn");
        if (b) b.textContent = next === "dark" ? "Switch to light" : "Switch to dark";
        toast(next === "dark" ? "Dark theme on" : "Light theme on", "success");
      });
      document.getElementById("profileLogoutBtn")?.addEventListener("click", function () {
        if (!confirm("Log out of Stude-Co?")) return;
        StudeCoAuth.signOut();
      });
      document.getElementById("avatarInput").onchange = async function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        if (!file.type || file.type.indexOf("image/") !== 0) return toast("Please choose an image file", "error");
        if (file.size > 2 * 1024 * 1024) return toast("Image must be under 2 MB", "error");
        try {
          toast("Uploading photo…");
          var url = await StudeCoAuth.uploadAvatar(file);
          toast("Photo updated!", "success");
          refreshUserChip();
          var av = contentArea.querySelector(".avatar-lg, .avatar");
          if (av && url) av.innerHTML = '<img src="' + escapeHtml(safeUrl(url, "")) + '" alt="">';
          else renderProfile();
        } catch (err) {
          toast((err && err.message) || "Upload failed.", "error");
        }
      };
      document.getElementById("saveProfile").onclick = async function () {
        try {
          var res = await StudeCoAuth.updateProfile({
            fullName: document.getElementById("pName").value.trim(),
            programme: document.getElementById("pProg").value.trim(),
            bio: document.getElementById("pBio").value.trim(),
            age: document.getElementById("pAge").value,
            country: document.getElementById("pCountry").value,
            is_public: document.getElementById("pPublic").checked
          });
          if (res.success) { toast("Profile updated", "success"); refreshUserChip(); }
          else toast(res.message, "error");
        } catch (e) { toast(e.message, "error"); }
      };
      document.getElementById("btnReqInst").onclick = async function () {
        var inst = document.getElementById("reqInst").value.trim();
        var lvl = document.getElementById("reqLevel").value;
        var reason = document.getElementById("reqReason").value.trim();
        if (!inst && lvl === u.educationLevel) return toast("Enter a new institution or education level", "error");
        try {
          await StudeCoDB.requestProfileChange({
            request_type: inst ? "institution_change" : "education_level_change",
            requested_institution: inst || null,
            requested_education_level: lvl || null,
            reason: reason
          });
          document.getElementById("reqInst").value = "";
          document.getElementById("reqReason").value = "";
          toast("Request submitted for admin review", "success");
          loadProfileMeta();
        } catch (e) { toast(e.message, "error"); }
      };
      document.getElementById("btnAdmMsg").onclick = async function () {
        try {
          await StudeCoDB.sendAdminMessage({
            subject: document.getElementById("admSubj").value.trim() || "Support",
            body: document.getElementById("admBody").value.trim(),
            category: "institution"
          });
          toast("Message sent to admin", "success");
          document.getElementById("admBody").value = "";
        } catch (e) { toast(e.message || "Could not send message", "error"); }
      };

      async function loadProfileMeta() {
        try {
          var results = await Promise.all([
            StudeCoDB.getFriendRequests().catch(function () { return []; }),
            StudeCoDB.getFriends().catch(function () { return []; }),
            StudeCoDB.getBlockedUsers ? StudeCoDB.getBlockedUsers().catch(function () { return []; }) : Promise.resolve([]),
            StudeCoDB.getMyChangeRequests ? StudeCoDB.getMyChangeRequests().catch(function () { return []; }) : Promise.resolve([]),
            StudeCoDB.getMyBookmarks ? StudeCoDB.getMyBookmarks().catch(function () { return []; }) : Promise.resolve([])
          ]);
          var reqs = results[0], friends = results[1], blocked = results[2], changeReqs = results[3], savedPosts = results[4];

          var reqBox = document.getElementById("friendRequests");
          var frBox = document.getElementById("friendsList");
          var blkBox = document.getElementById("blockedUsersList");
          var chgBox = document.getElementById("changeRequestsHistory");
          var spBox = document.getElementById("savedPostsBox");

          if (reqBox) {
            if (reqs && reqs.length) {
              reqBox.innerHTML = '<p style="font-weight:600;margin-bottom:0.5rem">Connection requests</p>' + reqs.map(function (r) {
                var name = r.requester?.full_name || "Student";
                return '<div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem">' +
                  avatarHtml(r.requester?.avatar_url, name, "sm") +
                  '<span style="flex:1">' + escapeHtml(name) + "</span>" +
                  '<button type="button" class="btn btn-sm btn-primary" data-accept="' + r.id + '">Accept</button>' +
                  '<button type="button" class="btn btn-sm btn-outline" data-reject="' + r.id + '">Decline</button></div>';
              }).join("");
              reqBox.querySelectorAll("[data-accept]").forEach(function (b) {
                b.onclick = async function () {
                  try { await StudeCoDB.respondFriendRequest(b.getAttribute("data-accept"), true); toast("Accepted", "success"); loadProfileMeta(); }
                  catch (e) { toast(e.message, "error"); }
                };
              });
              reqBox.querySelectorAll("[data-reject]").forEach(function (b) {
                b.onclick = async function () {
                  try { await StudeCoDB.respondFriendRequest(b.getAttribute("data-reject"), false); toast("Declined", "success"); loadProfileMeta(); }
                  catch (e) { toast(e.message, "error"); }
                };
              });
            } else {
              reqBox.innerHTML = '<p style="color:var(--text-muted);font-size:0.9rem">No pending connection requests</p>';
            }
          }
          if (frBox) {
            if (friends && friends.length) {
              frBox.innerHTML = '<p style="font-weight:600;margin-bottom:0.5rem">Connections (' + friends.length + ')</p>' +
                friends.map(function (f) {
                  var person = f.other || f.friend || f;
                  var id = person.id || f.addressee_id || f.requester_id;
                  var name = person.full_name || person.fullName || "Student";
                  return '<div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.45rem;cursor:pointer" onclick="viewProfile(\'' + escapeHtml(id) + '\')">' +
                    avatarHtml(person.avatar_url, name, "sm") +
                    '<span>' + escapeHtml(name) + '</span></div>';
                }).join("");
            } else {
              frBox.innerHTML = '<p style="color:var(--text-muted);font-size:0.9rem">No connections yet. Search students from Home.</p>';
            }
          }
          if (blkBox) {
            if (blocked && blocked.length) {
              blkBox.innerHTML = '<p style="font-weight:600;margin-bottom:0.5rem">Blocked users (' + blocked.length + ')</p>' +
                blocked.map(function (b) {
                  var p = b.profile || {};
                  return '<div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.45rem">' +
                    avatarHtml(p.avatar_url, p.full_name, "sm") +
                    '<span style="flex:1">' + escapeHtml(p.full_name || "Student") + '</span>' +
                    '<button type="button" class="btn btn-sm btn-outline" data-unblock="' + escapeHtml(b.id) + '">Unblock</button></div>';
                }).join("");
              blkBox.querySelectorAll("[data-unblock]").forEach(function (btn) {
                btn.onclick = async function () {
                  try { await StudeCoDB.unblockUser(btn.getAttribute("data-unblock")); toast("User unblocked", "success"); loadProfileMeta(); }
                  catch (e) { toast(e.message, "error"); }
                };
              });
            } else {
              blkBox.innerHTML = "";
            }
          }
          if (chgBox) {
            if (changeReqs && changeReqs.length) {
              chgBox.innerHTML = '<p style="font-weight:600;margin-bottom:0.45rem">Recent requests</p>' +
                changeReqs.slice(0, 6).map(function (r) {
                  var target = r.requested_institution || r.requested_education_level || r.new_value || "";
                  var label = r.request_type ? String(r.request_type).replace(/_/g, " ") : (r.field || "change");
                  return '<div class="meta-row"><span>' + escapeHtml(label) + ": <strong>" + escapeHtml(target) + '</strong></span><span class="status-text-' + escapeHtml(r.status || "pending") + '">' + escapeHtml(r.status || "pending") + '</span></div>';
                }).join("");
            } else {
              chgBox.innerHTML = "";
            }
          }
          if (spBox) {
            if (savedPosts && savedPosts.length) {
              spBox.innerHTML = savedPosts.slice(0, 8).map(function (bm) {
                var p = bm.post || bm;
                var pid = p.id || bm.post_id;
                if (!pid) return "";
                return '<a class="saved-post-link" href="/post.html?id=' + encodeURIComponent(pid) + '">' +
                  '<strong>' + escapeHtml((p.author && p.author.full_name) || "Post") + '</strong>' +
                  '<span>' + escapeHtml(String(p.content || "").slice(0, 110)) + '</span></a>';
              }).join("");
            } else {
              spBox.innerHTML = '<p style="color:var(--text-muted);font-size:0.9rem">Posts you bookmark appear here.</p>';
            }
          }
        } catch (e) {}
      }
      window.__studecoRefreshProfileMeta = loadProfileMeta;
      loadProfileMeta();
    }

    // ========== NAV (multi-page) ==========
    var pageMap = {
      home: "dashboard",
      communities: "communities",
      messages: "messages",
      study: "study",
      marketplace: "marketplace",
      opportunities: "opportunities",
      planner: "planner",
      ai: "ai",
      profile: "profile"
    };
    var sections = {
      home: renderHome, post: renderPostDetail, communities: renderCommunities, messages: renderMessages,
      study: renderStudy, marketplace: renderMarketplace, opportunities: renderOpportunities,
      planner: renderPlanner, ai: renderAI, profile: renderProfile
    };

    window.navigate = function (section, opts) {
      opts = opts || {};
      var target = pageMap[section] || "dashboard";
      var current = (window.STUDECO_PAGE || "home");
      // Cross-page navigation uses real URLs
      if (section !== current && !opts.forceInPage) {
        if (section === "messages" && opts.convId) {
          location.href = target + "#conv:" + opts.convId;
          return;
        }
        if (section === "communities" && opts.groupId) {
          location.href = target + "#group:" + opts.groupId;
          return;
        }
        location.href = target + (opts.hash ? ("#" + opts.hash) : "");
        return;
      }
      if (section !== "messages") teardownMessageChannel();
      var fn = sections[section] || sections.home;
      // Render (async functions return a Promise – still show shell immediately)
      try {
        var maybePromise = fn();
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.finally(function () { markContentReady(); });
        } else {
          markContentReady();
        }
      } catch (renderErr) {
        console.error(renderErr);
        contentArea.innerHTML =
          '<div class="card"><div class="empty-state"><p>Something went wrong loading this page.</p>' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="location.reload()">Retry</button></div></div>';
        markContentReady();
      }
      document.querySelectorAll(".nav-item, .bottom-nav a").forEach(function (el) {
        el.classList.toggle("active", el.dataset.section === section);
      });
      if (sidebar) sidebar.classList.remove("open");
      if (overlay) overlay.classList.remove("show");
      if (contentArea) contentArea.focus({ preventScroll: true });
    };

    // Hide nav items when modules are disabled via app_config
    function applyNavFeatureVisibility() {
      var map = {
        marketplace: "marketplace",
        study: "resources",
        opportunities: "opportunities",
        planner: "planner",
        ai: "aiTutor",
        communities: "communities",
        messages: "messaging"
      };
      document.querySelectorAll(".nav-item, .bottom-nav a").forEach(function (el) {
        var sec = el.dataset.section;
        var flag = map[sec];
        if (!flag) return;
        var on = isFeatureEnabled(flag) !== false;
        el.style.display = on ? "" : "none";
        if (!on) el.setAttribute("aria-hidden", "true");
        else el.removeAttribute("aria-hidden");
      });
    }
    applyNavFeatureVisibility();
    // Refresh nav when flags reload
    var _origLoadFlags = loadFeatureFlags;
    loadFeatureFlags = async function () {
      var f = await _origLoadFlags();
      try { applyNavFeatureVisibility(); } catch (e) {}
      return f;
    };

    // Nav links are real hrefs — only intercept same-page
    document.querySelectorAll(".nav-item, .bottom-nav a").forEach(function (el) {
      el.addEventListener("click", function (e) {
        var sec = el.dataset.section;
        if (sec && sec === (window.STUDECO_PAGE || "home")) {
          e.preventDefault();
          navigate(sec, { forceInPage: true });
        }
      });
    });
    document.getElementById("menuBtn")?.addEventListener("click", function () {
      sidebar.classList.add("open"); overlay.classList.add("show");
    });
    overlay?.addEventListener("click", function () {
      sidebar.classList.remove("open"); overlay.classList.remove("show");
    });
    document.getElementById("logoutBtn")?.addEventListener("click", function () { StudeCoAuth.signOut(); });

    var page = window.STUDECO_PAGE || "home";
    if (!sections[page]) page = "home";
    navigate(page, { forceInPage: true });

    // Group deep links: #group:{id}, ?group={id}, /group/{id} (via 404 rewrite)
    (function openGroupFromDeepLink() {
      var gid = null;
      try {
        if (location.hash && location.hash.indexOf("group:") >= 0) {
          gid = location.hash.replace(/^#/, "").split("group:")[1].split("&")[0].split("?")[0];
        }
      } catch (e) {}
      if (!gid) {
        try { gid = new URLSearchParams(location.search).get("group"); } catch (e2) {}
      }
      if (!gid) {
        try {
          var path = (location.pathname || "").replace(/\/+$/, "");
          var m = path.match(/\/group\/([0-9a-fA-F-]{8,})(?:\/|$)/);
          if (m) gid = m[1];
        } catch (e3) {}
      }
      if (gid) {
        setTimeout(function () { try { openGroup(gid); } catch (e4) {} }, 200);
      }
    })();
    // Chat deep links: #conv:{id}, ?chat={id}, /chat/{id}
    if (page === "messages") {
      var chatDeepId = null;
      if (location.hash.startsWith("#conv:")) {
        chatDeepId = location.hash.replace("#conv:", "").split("&")[0].split("?")[0];
      }
      if (!chatDeepId) {
        try { chatDeepId = new URLSearchParams(location.search).get("chat"); } catch (eC) {}
      }
      if (!chatDeepId) {
        try {
          var cm = (location.pathname || "").match(/\/chat\/([a-zA-Z0-9-]{4,})(?:\/|$)/);
          if (cm) chatDeepId = cm[1];
        } catch (eC2) {}
      }
      if (chatDeepId) {
        setTimeout(function () { if (window.openConversation) openConversation(chatDeepId); }, 350);
      }
    }
    // Shared post deep link overlay ONLY on dashboard home (prevents double-modal on post.html)
    if (page === "home") {
      var postParam = null;
      try { postParam = new URLSearchParams(location.search).get("post"); } catch (e) {}
      if (!postParam && location.hash.indexOf("post:") >= 0) {
        postParam = location.hash.replace(/^#/, "").split("post:")[1].split("&")[0];
      }
      if (postParam) {
        setTimeout(async function () {
          try {
            var post = await StudeCoDB.getPostById(postParam);
            if (post) {
              showSharedPostPreview(post);
              return;
            }
          } catch (e) {}
          var el = document.querySelector('.feed-item[data-id="' + postParam + '"]');
          if (el) {
            el.classList.add("feed-item-highlight");
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          } else {
            toast("This shared post is private, deleted, or not in your filters", "info");
          }
        }, 400);
      }
    }

    function showSharedPostPreview(p) {
      var existing = document.getElementById("sharedPostOverlay");
      if (existing) existing.remove();
      var overlay = document.createElement("div");
      overlay.id = "sharedPostOverlay";
      overlay.className = "shared-post-overlay";
      var author = p.author || {};
      var place = p.group_id ? "Group post" : (p.visibility === "public" ? "Public feed" : "Institution feed");
      var shareUrl = "https://studeco.space/post/" + encodeURIComponent(p.id);
      var appUrl = "studeco://post/" + encodeURIComponent(p.id);
      overlay.innerHTML =
        '<div class="shared-post-preview" role="dialog" aria-label="Shared post">' +
        '<div class="spp-head">' +
        avatarHtml(author.avatar_url, author.full_name) +
        "<div><strong>" + escapeHtml(author.full_name || "Student") + "</strong>" +
        '<div style="font-size:0.8rem;color:var(--text-muted)">' + escapeHtml(place) + " · " + timeAgo(p.created_at) + "</div></div>" +
        '<button type="button" class="btn btn-sm btn-outline spp-close" style="margin-left:auto">Close</button></div>' +
        (p.image_url ? '<img class="spp-img" src="' + escapeHtml(safeUrl(p.image_url, "")) + '" alt="">' : "") +
        '<div class="spp-body">' + formatPostContent(p.content || "") + "</div>" +
        '<div class="spp-meta">' +
        (p.likes_count || 0) + " likes · " + (p.comments_count || 0) + " comments · Shared on Stude-Co" +
        '<div style="margin-top:0.75rem;display:flex;gap:0.5rem;flex-wrap:wrap">' +
        '<button type="button" class="btn btn-primary btn-sm spp-goto">View full post</button>' +
        '<button type="button" class="btn btn-outline btn-sm spp-copy">Copy link</button>' +
        '<a class="btn btn-outline btn-sm" href="' + escapeHtml(appUrl) + '">Open in app</a>' +
        '</div></div></div>';
      document.body.appendChild(overlay);
      overlay.querySelector(".spp-close").onclick = function () { overlay.remove(); };
      overlay.querySelector(".spp-copy").onclick = function () { copyTextToClipboard(shareUrl, "Post link copied"); };
      overlay.onclick = function (e) { if (e.target === overlay) overlay.remove(); };
      overlay.querySelector(".spp-goto").onclick = function () {
        overlay.remove();
        location.href = "/post.html?id=" + encodeURIComponent(p.id);
      };
    }
    // Public profile deep links: /profile/{id}, /user/{id}, ?user={id}, #profile:{id}
    (function openProfileFromDeepLink() {
      var targetUid = null;
      if (location.hash.startsWith("#profile:")) {
        targetUid = location.hash.replace("#profile:", "").split("&")[0].split("?")[0];
      }
      if (!targetUid) {
        try {
          var qUser = new URLSearchParams(location.search).get("user");
          if (qUser) targetUid = qUser;
        } catch (eU1) {}
      }
      if (!targetUid) {
        try {
          var pm = (location.pathname || "").match(/\/(?:profile|user)\/([a-zA-Z0-9-]{4,})(?:\/|$)/);
          if (pm && pm[1] !== "profile.html") targetUid = pm[1];
        } catch (eU2) {}
      }
      if (targetUid && (!user || targetUid !== user.id)) {
        setTimeout(function () { if (window.viewProfile) viewProfile(targetUid); }, 280);
      }
    })();
  }

  window.addEventListener("offline", function () {
    toast("You are offline. Some actions may fail.", "error");
  });
  window.addEventListener("online", function () {
    toast("Back online", "success");
  });
  boot();
})();

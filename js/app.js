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
      el.setAttribute("role", type === "error" ? "alert" : "status");
      el.style.cssText =
        "position:fixed;bottom:24px;left:50%;transform:translateX(-50%);padding:12px 20px;border-radius:10px;color:#fff;font-weight:500;font-size:0.9rem;z-index:10050;box-shadow:0 8px 24px rgba(15,23,42,.24);transition:opacity .25s ease;max-width:min(92vw,520px);text-align:center;pointer-events:none;line-height:1.4";
      document.body.appendChild(el);
    }
    el.setAttribute("role", type === "error" ? "alert" : "status");
    el.style.background = type === "error" ? "#dc2626" : type === "success" ? "#059669" : "#1a56db";
    el.textContent = msg;
    el.style.opacity = "1";
    clearTimeout(el._t);
    el._t = setTimeout(function () {
      el.style.opacity = "0";
    }, type === "error" ? 4800 : 3000);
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

    function isVideoMediaUrl(url) {
      if (window.StudeCoDB && typeof StudeCoDB.isVideoMediaUrl === "function") {
        return StudeCoDB.isVideoMediaUrl(url);
      }
      if (!url) return false;
      var clean = String(url).split("?")[0].split("#")[0].toLowerCase();
      return /\.(mp4|mov|webm|mkv|m4v|3gp)$/.test(clean) || clean.indexOf("/post-videos/") >= 0;
    }

    function formatFileSizeSafe(bytes) {
      var n = Number(bytes) || 0;
      if (n < 1024) return n + " B";
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
      return (n / (1024 * 1024)).toFixed(1) + " MB";
    }

    function urlHostLabel(raw) {
      try {
        var u = new URL(String(raw || ""));
        return u.hostname.replace(/^www\./i, "");
      } catch (e) {
        return String(raw || "").replace(/^https?:\/\/(www\.)?/i, "").split("/")[0];
      }
    }

    function linkCardHtml(rawUrl) {
      var safeLink = safeUrl(rawUrl, "");
      if (!safeLink || safeLink === "#") return "";
      var host = urlHostLabel(safeLink) || "External link";
      var shortDisplay = String(rawUrl || safeLink).replace(/^https?:\/\//i, "");
      if (shortDisplay.length > 74) shortDisplay = shortDisplay.slice(0, 71) + "…";
      return '<a class="feed-link-card" href="' + escapeHtml(safeLink) + '" target="_blank" rel="noopener noreferrer">' +
        '<span class="feed-link-card-icon" aria-hidden="true">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>' +
        '</span>' +
        '<span class="feed-link-card-copy">' +
        '<span class="feed-link-card-host">' + escapeHtml(host) + '</span>' +
        '<span class="feed-link-card-url">' + escapeHtml(shortDisplay) + '</span>' +
        '</span>' +
        '<span class="feed-link-card-ext" aria-hidden="true">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>' +
        '</span></a>';
    }

    function openMediaLightbox(src, isVideo) {
      var safeSrc = safeUrl(src, "");
      if (!safeSrc || safeSrc === "#") return;
      var old = document.getElementById("studecoMediaLightbox");
      if (old) old.remove();
      var overlayEl = document.createElement("div");
      overlayEl.id = "studecoMediaLightbox";
      overlayEl.className = "media-lightbox";
      overlayEl.setAttribute("role", "dialog");
      overlayEl.setAttribute("aria-modal", "true");
      overlayEl.innerHTML =
        '<div class="media-lightbox-bar">' +
        '<a class="media-lightbox-link" href="' + escapeHtml(safeSrc) + '" target="_blank" rel="noopener noreferrer">Open original</a>' +
        '<button type="button" class="media-lightbox-close" aria-label="Close preview">&times;</button>' +
        '</div>' +
        '<div class="media-lightbox-stage">' +
        (isVideo
          ? '<video src="' + escapeHtml(safeSrc) + '" controls autoplay playsinline></video>'
          : '<img src="' + escapeHtml(safeSrc) + '" alt="Post media preview">') +
        '</div>';
      function closeBox() {
        document.removeEventListener("keydown", onKey);
        overlayEl.remove();
      }
      function onKey(ev) {
        if (ev.key === "Escape") closeBox();
      }
      overlayEl.querySelector(".media-lightbox-close").onclick = closeBox;
      overlayEl.addEventListener("click", function (ev) {
        if (ev.target === overlayEl || ev.target.classList.contains("media-lightbox-stage")) closeBox();
      });
      document.addEventListener("keydown", onKey);
      document.body.appendChild(overlayEl);
    }

    function formatPostContent(s) {
      if (!s) return "";
      var raw = String(s);
      // Match full URLs, www. links, common bare domains, or emails while avoiding false positives.
      var tokenRe = /(https?:\/\/[^\s<>'"]+)|(www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>'"]*)?)|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})|((?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|ac\.mw|mw|io|space|app|dev|ai|co|uk|za|ke|tz|zm|me|info|tv|gg|ly|be|gl|page)\b(?:\/[^\s<>'"]*)?)/gi;
      var out = "";
      var last = 0;
      var match;
      function decoratePlain(chunk) {
        return escapeHtml(chunk)
          .replace(/(^|[^&/\w])#([\w]+)/g, '$1<span class="hashtag" data-tag="$2">#$2</span>')
          .replace(/\n/g, "<br>");
      }
      while ((match = tokenRe.exec(raw)) !== null) {
        var idx = match.index;
        var prevChar = idx > 0 ? raw.charAt(idx - 1) : "";
        // Skip bare domain/www matches glued inside words or emails (e.g. foo@bar.com or /path/a.com)
        if (!match[1] && !match[3] && prevChar && /[a-z0-9_/@.]/i.test(prevChar)) {
          continue;
        }
        var token = match[0];
        var trailing = "";
        while (token.length > 0 && /[.,!?;:'"]$/.test(token)) {
          trailing = token.slice(-1) + trailing;
          token = token.slice(0, -1);
        }
        // Strip unmatched trailing ) or ]
        while (token.length > 0 && ((token.slice(-1) === ")" && (token.split("(").length <= token.split(")").length)) || (token.slice(-1) === "]" && (token.split("[").length <= token.split("]").length)))) {
          trailing = token.slice(-1) + trailing;
          token = token.slice(0, -1);
        }
        out += decoratePlain(raw.slice(last, idx));
        var href = "";
        if (match[3]) {
          href = "mailto:" + token;
        } else if (match[1]) {
          href = safeUrl(token, "");
        } else {
          href = safeUrl("https://" + token, "");
        }
        if (href && href !== "#") {
          var isEmail = !!match[3];
          out += '<a class="post-link" href="' + escapeHtml(href) + '"' +
            (isEmail ? "" : ' target="_blank" rel="noopener noreferrer"') +
            ">" + escapeHtml(token) + "</a>" + decoratePlain(trailing);
        } else {
          out += decoratePlain(token + trailing);
        }
        last = idx + match[0].length;
      }
      out += decoratePlain(raw.slice(last));
      return out;
    }

    function composerIcon(name) {
      var paths = {
        image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
        video: '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
        link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
        close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
        globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
        campus: '<path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/>',
        book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
        file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
        slides: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
        note: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
        users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
        lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
        calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
        external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
        download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
        eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
        copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
        plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
        search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
        shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
        bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
        arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
        upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>'
      };
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || "") + '</svg>';
    }

    function postTypeMeta(rawType) {
      var t = String(rawType || "discussion").toLowerCase();
      if (t === "question") return { key: "question", label: "Question", prompt: "Ask a clear question and add context or what you have tried so classmates can help…" };
      if (t === "resource") return { key: "resource", label: "Resource", prompt: "Describe the study notes, past paper, video walkthrough, or link you are sharing…" };
      if (t === "update") return { key: "update", label: "Campus update", prompt: "Share an announcement, timetable change, event, or campus highlight…" };
      return { key: "discussion", label: "Discussion", prompt: "Start a thoughtful discussion, share a tip, or paste a helpful link…" };
    }

    function postRawStore() {
      if (!window.__STUDECO_POST_RAW) window.__STUDECO_POST_RAW = {};
      return window.__STUDECO_POST_RAW;
    }

    function setProgressBar(wrapEl, pct, label) {
      if (!wrapEl) return;
      if (pct === null || pct === undefined) {
        wrapEl.style.display = "none";
        return;
      }
      wrapEl.style.display = "block";
      var fill = wrapEl.querySelector(".upload-progress-fill");
      var txt = wrapEl.querySelector(".upload-progress-label");
      var clamped = Math.max(0, Math.min(100, Math.round(pct)));
      if (fill) fill.style.width = clamped + "%";
      if (txt) txt.textContent = label || ("Uploading… " + clamped + "%");
    }

    function setInlineError(el, msg) {
      if (!el) return;
      if (!msg) {
        el.style.display = "none";
        el.textContent = "";
      } else {
        el.style.display = "block";
        el.textContent = msg;
      }
    }

    function normalizeLinkInput(raw) {
      var s = String(raw || "").trim();
      if (!s) return "";
      if (window.StudeCoDB && typeof StudeCoDB.normalizeExternalUrl === "function") {
        return StudeCoDB.normalizeExternalUrl(s) || "";
      }
      if (/^(javascript|vbscript|data):/i.test(s)) throw new Error("Only http:// or https:// links are allowed");
      var candidate = /^https?:\/\//i.test(s) ? s : ("https://" + s);
      var parsed = new URL(candidate);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("Only http:// or https:// links are allowed");
      return parsed.href;
    }

    function openScModal(opts) {
      opts = opts || {};
      var prevActive = document.activeElement;
      var prevOverflow = document.body.style.overflow;
      var overlay = document.createElement("div");
      overlay.className = "sc-modal-overlay";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      if (opts.title) overlay.setAttribute("aria-label", opts.title);
      var sizeCls = opts.size === "lg" ? " is-lg" : (opts.size === "sm" ? " is-sm" : "");
      overlay.innerHTML =
        '<div class="sc-modal-dialog' + sizeCls + '">' +
        (opts.hideHeader ? "" :
          '<div class="sc-modal-head">' +
          '<div class="sc-modal-titles"><h3>' + escapeHtml(opts.title || "") + '</h3>' +
          (opts.subtitle ? '<p>' + escapeHtml(opts.subtitle) + '</p>' : '') + '</div>' +
          '<button type="button" class="pc-close sc-modal-close" aria-label="Close">' + composerIcon("close") + '</button></div>') +
        '<div class="sc-modal-body">' + (opts.bodyHtml || "") + '</div></div>';
      document.body.appendChild(overlay);
      document.body.style.overflow = "hidden";
      var closed = false;
      function onKey(ev) {
        if (ev.key === "Escape") close();
      }
      function close() {
        if (closed) return;
        closed = true;
        document.removeEventListener("keydown", onKey);
        document.body.style.overflow = prevOverflow;
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        if (typeof opts.onClose === "function") opts.onClose();
        if (prevActive && typeof prevActive.focus === "function") {
          try { prevActive.focus(); } catch (e) {}
        }
      }
      document.addEventListener("keydown", onKey);
      overlay.addEventListener("click", function (ev) {
        if (ev.target === overlay) close();
      });
      var closeBtn = overlay.querySelector(".sc-modal-close");
      if (closeBtn) closeBtn.onclick = close;
      return { overlay: overlay, dialog: overlay.querySelector(".sc-modal-dialog"), body: overlay.querySelector(".sc-modal-body"), close: close };
    }

    function openPdfPreviewModal(url, title) {
      var safe = safeUrl(url, "");
      if (!safe || safe === "#") return;
      openScModal({
        title: title || "Document preview",
        subtitle: urlHostLabel(safe),
        size: "lg",
        bodyHtml:
          '<div class="pdf-preview-bar">' +
          '<a class="btn btn-primary btn-sm" href="' + escapeHtml(safe) + '" target="_blank" rel="noopener noreferrer">' + composerIcon("external") + ' <span>Open in new tab</span></a>' +
          '<a class="btn btn-outline btn-sm" href="' + escapeHtml(safe) + '" download rel="noopener noreferrer">' + composerIcon("download") + ' <span>Download</span></a>' +
          '</div>' +
          '<div class="pdf-preview-frame-wrap">' +
          '<iframe src="' + escapeHtml(safe) + '" title="' + escapeHtml(title || "PDF preview") + '" loading="lazy"></iframe>' +
          '</div>' +
          '<p class="pdf-preview-note">If your browser blocks inline PDF previews, use "Open in new tab" above.</p>'
      });
    }

    function groupAvatarTone(name) {
      var tones = ["indigo", "teal", "amber", "slate", "emerald", "sky"];
      var s = String(name || "G");
      var h = 0;
      for (var i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) >>> 0;
      return tones[h % tones.length];
    }

    function groupMonogramHtml(g, sizeCls) {
      var cls = sizeCls || "group-card-avatar";
      var img = safeUrl((g && (g.avatar_url || g.cover_url || g.icon_url)) || "", "");
      if (img && img !== "#") {
        return '<img class="' + cls + '" src="' + escapeHtml(img) + '" alt="' + escapeHtml((g && g.name) || "Group") + '" loading="lazy">';
      }
      var words = String((g && g.name) || "G").trim().split(/\s+/).filter(Boolean);
      var mono = words.length >= 2 ? (words[0].charAt(0) + words[1].charAt(0)) : String(words[0] || "G").slice(0, 2);
      return '<div class="' + cls + ' group-card-avatar-fallback tone-' + groupAvatarTone(g && g.name) + '" aria-hidden="true">' + escapeHtml(mono.toUpperCase()) + '</div>';
    }

    function formatCalendarDate(raw) {
      if (!raw) return "";
      var s = String(raw).trim();
      var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      var dt = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
      if (isNaN(dt.getTime())) return s;
      try {
        return dt.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
      } catch (e) {
        return m ? (m[3] + "/" + m[2] + "/" + m[1]) : s;
      }
    }

    function opportunityDeadlineMeta(raw) {
      if (!raw) return { status: "rolling", label: "Rolling deadline", dateText: "", days: null, pct: 0 };
      var s = String(raw).trim();
      var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      var target = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
      if (isNaN(target.getTime())) return { status: "open", label: s, dateText: s, days: null, pct: 0 };
      var now = new Date();
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var days = Math.round((target.getTime() - today.getTime()) / 86400000);
      var dateText = formatCalendarDate(raw);
      if (days < 0) return { status: "expired", label: "Closed", dateText: dateText, days: days, pct: 100 };
      if (days === 0) return { status: "soon", label: "Closes today", dateText: dateText, days: 0, pct: 98 };
      if (days <= 7) return { status: "soon", label: "Closing in " + days + " day" + (days === 1 ? "" : "s"), dateText: dateText, days: days, pct: Math.max(70, Math.round(((30 - days) / 30) * 100)) };
      if (days <= 30) return { status: "open", label: days + " days left", dateText: dateText, days: days, pct: Math.max(12, Math.round(((30 - days) / 30) * 100)) };
      return { status: "open", label: "Open", dateText: dateText, days: days, pct: 8 };
    }

    function resourceFileMeta(r) {
      var url = String((r && r.file_url) || "");
      var mime = String((r && (r.mime_type || r.file_type)) || "").toLowerCase();
      var cleanUrl = url.split("?")[0].split("#")[0].toLowerCase();
      var rtype = String((r && r.resource_type) || "notes").toLowerCase();
      var extMatch = cleanUrl.match(/\.([a-z0-9]{2,5})$/);
      var ext = extMatch ? extMatch[1].toUpperCase() : "";
      var isVideo = isVideoMediaUrl(url) || mime.indexOf("video/") === 0;
      var isImage = !isVideo && (mime.indexOf("image/") === 0 || /\.(png|jpe?g|webp|gif|heic|heif)$/.test(cleanUrl));
      var isPdf = mime.indexOf("pdf") >= 0 || /\.pdf$/.test(cleanUrl);
      var isSlides = rtype === "slides" || /\.(ppt|pptx)$/.test(cleanUrl) || mime.indexOf("presentation") >= 0;
      var isSheet = /\.(xls|xlsx|csv)$/.test(cleanUrl) || mime.indexOf("sheet") >= 0 || mime.indexOf("csv") >= 0;
      var isDoc = /\.(doc|docx|txt|rtf)$/.test(cleanUrl) || mime.indexOf("word") >= 0 || mime.indexOf("text/") === 0;
      var kind = "link", label = "Link", icon = "link";
      if (isVideo) { kind = "video"; label = ext || "Video"; icon = "video"; }
      else if (isImage) { kind = "image"; label = ext || "Image"; icon = "image"; }
      else if (isPdf) { kind = "pdf"; label = "PDF"; icon = "file"; }
      else if (isSlides) { kind = "slides"; label = ext || "Slides"; icon = "slides"; }
      else if (isSheet) { kind = "sheet"; label = ext || "Sheet"; icon = "file"; }
      else if (isDoc) { kind = "doc"; label = ext || "Doc"; icon = "note"; }
      else if (rtype === "past_paper") { kind = "paper"; label = "Paper"; icon = "book"; }
      else if (rtype === "guide") { kind = "guide"; label = "Guide"; icon = "book"; }
      else if (!url) { kind = "note"; label = "Note"; icon = "note"; }
      return { kind: kind, label: label, ext: ext, icon: icon, isImage: isImage, isVideo: isVideo, isPdf: isPdf, hasFile: !!url };
    }

    function resourceCardHtml(r, opts) {
      opts = opts || {};
      var safeLink = r.file_url ? safeUrl(r.file_url, "") : "";
      var hasLink = safeLink && safeLink !== "#";
      var fm = resourceFileMeta(r);
      var isOwner = user && (r.uploader_id === user.id || (r.uploader && r.uploader.id === user.id));
      var isSaved = !!(opts.savedMap && opts.savedMap[r.id]);
      var typeText = r.resource_type ? String(r.resource_type).replace(/_/g, " ") : "Resource";
      var metaParts = [r.subject, typeText];
      if (r.file_size && Number(r.file_size) > 0) metaParts.push(formatFileSizeSafe(Number(r.file_size)));
      metaParts = metaParts.filter(Boolean);
      var byLine = ["By " + ((r.uploader && r.uploader.full_name) || "Student"), timeAgo(r.created_at)].filter(Boolean).join(" · ");
      var desc = String(r.description || "").trim();
      var previewBtn = "";
      if (hasLink && (fm.isImage || fm.isVideo || fm.isPdf)) {
        previewBtn = '<button type="button" class="btn btn-sm btn-outline res-preview" data-src="' + escapeHtml(safeLink) + '" data-kind="' + fm.kind + '" data-title="' + escapeHtml(r.title || "Resource") + '">' + composerIcon("eye") + ' <span>Preview</span></button>';
      }
      var hostHint = hasLink ? '<span class="res-host">' + escapeHtml(urlHostLabel(safeLink)) + '</span>' : "";
      return '<article class="resource-card res-kind-' + fm.kind + '" data-rid="' + escapeHtml(r.id) + '">' +
        '<div class="res-card-top">' +
        '<div class="res-file-tile is-' + fm.kind + '" aria-hidden="true">' + composerIcon(fm.icon) + '<span>' + escapeHtml(fm.label) + '</span></div>' +
        '<div class="res-card-head">' +
        '<div class="res-kicker">' + metaParts.map(escapeHtml).join(" · ") + '</div>' +
        '<h3 class="res-title">' + escapeHtml(r.title || "Untitled resource") + '</h3>' +
        '<div class="res-byline">' + escapeHtml(byLine) + (hostHint ? " · " + hostHint : "") + '</div>' +
        '</div></div>' +
        (desc ? '<p class="res-desc">' + formatPostContent(desc) + '</p>' : '') +
        '<div class="res-actions">' +
        '<div class="res-actions-main">' +
        (hasLink ? '<a class="btn btn-sm btn-primary" href="' + escapeHtml(safeLink) + '" target="_blank" rel="noopener noreferrer">' + composerIcon(fm.hasFile && !fm.isPdf && !fm.isImage && !fm.isVideo ? "download" : "external") + ' <span>Open</span></a>' : "") +
        previewBtn +
        (opts.allowSave !== false ? '<button type="button" class="btn btn-sm btn-outline res-bm' + (isSaved ? " is-saved" : "") + '" data-id="' + escapeHtml(r.id) + '">' + composerIcon("bookmark") + ' <span>' + (isSaved ? "Saved" : "Save") + '</span></button>' : "") +
        '</div>' +
        '<div class="res-actions-more">' +
        (hasLink ? '<button type="button" class="fa-btn res-copy" data-url="' + escapeHtml(safeLink) + '" title="Copy link">Copy link</button>' : "") +
        (opts.allowReport !== false ? '<button type="button" class="fa-btn res-report" data-id="' + escapeHtml(r.id) + '">Report</button>' : "") +
        (isOwner && opts.allowDelete !== false ? '<button type="button" class="fa-btn del-post-btn res-del" data-id="' + escapeHtml(r.id) + '">Delete</button>' : "") +
        '</div></div></article>';
    }

    function bindResourceCardActions(root, opts) {
      if (!root) return;
      opts = opts || {};
      root.querySelectorAll(".res-preview").forEach(function (b) {
        b.onclick = function () {
          var src = b.getAttribute("data-src");
          var kind = b.getAttribute("data-kind");
          var title = b.getAttribute("data-title") || "Resource preview";
          if (!src) return;
          if (kind === "video") openMediaLightbox(src, true);
          else if (kind === "image") openMediaLightbox(src, false);
          else if (kind === "pdf") openPdfPreviewModal(src, title);
        };
      });
      root.querySelectorAll(".res-copy").forEach(function (b) {
        b.onclick = function () {
          copyTextToClipboard(b.getAttribute("data-url") || "", "Resource link copied");
        };
      });
      root.querySelectorAll(".res-bm").forEach(function (b) {
        b.onclick = async function () {
          try {
            var on = await StudeCoDB.toggleResourceBookmark(b.dataset.id);
            b.classList.toggle("is-saved", on);
            var span = b.querySelector("span");
            if (span) span.textContent = on ? "Saved" : "Save";
            if (opts.savedMap) {
              if (on) opts.savedMap[b.dataset.id] = true;
              else delete opts.savedMap[b.dataset.id];
            }
            if (typeof opts.onBookmarkChange === "function") opts.onBookmarkChange(b.dataset.id, on);
            toast(on ? "Saved to your Study Hub" : "Removed from saved", "success");
          } catch (e) { toast(e.message || "Could not update bookmark", "error"); }
        };
      });
      root.querySelectorAll(".res-report").forEach(function (b) {
        b.onclick = async function () {
          var reason = prompt("Reason for reporting this resource");
          if (!reason) return;
          try {
            await StudeCoDB.submitReport({ targetType: "resource", targetId: b.dataset.id, reason: reason });
            toast("Report submitted", "success");
          } catch (e) { toast(e.message, "error"); }
        };
      });
      root.querySelectorAll(".res-del").forEach(function (b) {
        b.onclick = async function () {
          if (!confirm("Delete this resource?")) return;
          try {
            await StudeCoDB.deleteResource(b.dataset.id);
            toast("Resource deleted", "success");
            if (typeof opts.onDeleted === "function") opts.onDeleted(b.dataset.id);
          } catch (e) { toast(e.message, "error"); }
        };
      });
    }

    function openPostComposerModal(opts) {
      opts = opts || {};
      var gid = opts.groupId || null;
      var groupName = opts.groupName || "";
      var allowUploads = opts.allowUploads !== false;
      var draftKey = gid ? ("studeco_group_draft_" + gid) : "studeco_post_draft";
      var pendingFile = null;
      var pendingObjUrl = null;
      var modal = openScModal({
        title: gid ? ("New post in " + (groupName || "group")) : "Create post",
        subtitle: gid ? "Visible to members of this community" : ("Posting to " + (user.educationLevel === "secondary" ? "Secondary track" : "University track")),
        size: "md",
        bodyHtml:
          '<div class="pc-modal-inner">' +
          '<div class="pc-type-row" id="mPostTypeTabs" role="tablist" aria-label="Post type">' +
          '<button type="button" class="pc-type-btn active" data-ptype="discussion">Discussion</button>' +
          '<button type="button" class="pc-type-btn" data-ptype="question">Question</button>' +
          '<button type="button" class="pc-type-btn" data-ptype="resource">Resource</button>' +
          '<button type="button" class="pc-type-btn" data-ptype="update">Update</button>' +
          '<input type="hidden" id="mPostType" value="' + escapeHtml(opts.initialType || "discussion") + '"></div>' +
          '<div class="pc-dropzone" id="mPostDropzone">' +
          '<textarea id="mPostContent" rows="5" maxlength="5000" placeholder="' + escapeHtml(postTypeMeta(opts.initialType || "discussion").prompt) + '"></textarea>' +
          '<div id="mPostMediaPreview" class="pc-media-preview" style="display:none"></div>' +
          '<div id="mPostLinkWrap" class="pc-link-wrap" style="display:none">' +
          '<div class="pc-link-input-row">' + composerIcon("link") +
          '<input id="mPostLink" type="url" inputmode="url" placeholder="https://example.com/resource-or-article" autocomplete="off">' +
          '<button type="button" class="pc-link-clear" id="mClearPostLink" title="Remove link" aria-label="Remove link">' + composerIcon("close") + '</button></div>' +
          '<div id="mPostLinkHint" class="pc-link-hint"></div>' +
          '<div id="mPostLinkPreview"></div></div>' +
          '<div id="mPostUploadError" class="inline-upload-error" role="alert" style="display:none"></div>' +
          '<div id="mPostUploadProgress" class="upload-progress-wrap" style="display:none">' +
          '<div class="upload-progress-label">Preparing upload…</div>' +
          '<div class="upload-progress-track"><div class="upload-progress-fill" style="width:0%"></div></div></div></div>' +
          '<div class="composer-meta"><span id="mPostCharCount">0 / 5000</span><span class="composer-hint">Drop or paste a photo/video · Ctrl+Enter to publish</span></div>' +
          '<div class="pc-toolbar">' +
          '<div class="pc-tools">' +
          (allowUploads ? '<label class="pc-tool-btn" title="Add photo (max 10 MB)">' + composerIcon("image") + '<span>Photo</span><input type="file" id="mPostImage" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/*" style="display:none"></label>' : "") +
          (allowUploads ? '<label class="pc-tool-btn" title="Add video (max 50 MB)">' + composerIcon("video") + '<span>Video</span><input type="file" id="mPostVideo" accept="video/mp4,video/quicktime,video/webm,video/3gpp,video/x-matroska,video/x-m4v,video/*" style="display:none"></label>' : "") +
          '<button type="button" class="pc-tool-btn" id="mTogglePostLink">' + composerIcon("link") + '<span>Link</span></button>' +
          '</div>' +
          '<div class="pc-submit-group">' +
          (gid ? '<span class="pc-scope-label">' + composerIcon("users") + ' Group only</span>' :
            '<select id="mPostVis" class="pc-vis-select" aria-label="Post visibility"><option value="public">Public</option><option value="institution">My institution</option><option value="programme">Programme only</option></select>') +
          '<button class="btn btn-sm btn-outline" id="mCancelPost" type="button">Cancel</button>' +
          '<button class="btn btn-sm btn-primary" id="mSubmitPost" type="button">Publish</button></div></div></div>',
        onClose: function () {
          if (pendingObjUrl) { try { URL.revokeObjectURL(pendingObjUrl); } catch (eR) {} pendingObjUrl = null; }
        }
      });

      var body = modal.body;
      var textEl = body.querySelector("#mPostContent");
      var typeEl = body.querySelector("#mPostType");
      var visEl = body.querySelector("#mPostVis");
      var dropEl = body.querySelector("#mPostDropzone");
      var prevEl = body.querySelector("#mPostMediaPreview");
      var imgEl = body.querySelector("#mPostImage");
      var vidEl = body.querySelector("#mPostVideo");
      var linkWrap = body.querySelector("#mPostLinkWrap");
      var linkEl = body.querySelector("#mPostLink");
      var linkHint = body.querySelector("#mPostLinkHint");
      var linkPrev = body.querySelector("#mPostLinkPreview");
      var errEl = body.querySelector("#mPostUploadError");
      var progEl = body.querySelector("#mPostUploadProgress");
      var ccEl = body.querySelector("#mPostCharCount");
      var submitBtn = body.querySelector("#mSubmitPost");

      // Restore draft
      try {
        var savedDraft = localStorage.getItem(draftKey);
        if (savedDraft) {
          textEl.value = savedDraft;
          ccEl.textContent = savedDraft.length + " / 5000";
        }
      } catch (e) {}

      function setType(ptype) {
        typeEl.value = ptype;
        body.querySelectorAll("#mPostTypeTabs .pc-type-btn").forEach(function (b) {
          b.classList.toggle("active", b.getAttribute("data-ptype") === ptype);
        });
        textEl.placeholder = postTypeMeta(ptype).prompt;
      }
      setType(opts.initialType || "discussion");
      body.querySelectorAll("#mPostTypeTabs .pc-type-btn").forEach(function (b) {
        b.onclick = function () { setType(b.getAttribute("data-ptype") || "discussion"); };
      });

      function clearMedia() {
        if (pendingObjUrl) { try { URL.revokeObjectURL(pendingObjUrl); } catch (eR) {} pendingObjUrl = null; }
        pendingFile = null;
        if (imgEl) imgEl.value = "";
        if (vidEl) vidEl.value = "";
        prevEl.style.display = "none";
        prevEl.innerHTML = "";
      }

      function selectMedia(file) {
        setInlineError(errEl, "");
        if (!file) return;
        var isVid = (window.StudeCoDB && StudeCoDB.isVideoFile) ? StudeCoDB.isVideoFile(file) : /^video\//i.test(file.type || "");
        var isImg = (window.StudeCoDB && StudeCoDB.isImageFile) ? StudeCoDB.isImageFile(file) : /^image\//i.test(file.type || "");
        if (!isVid && !isImg) {
          setInlineError(errEl, "Choose a supported photo (JPEG, PNG, WebP, GIF, HEIC) or video (MP4, MOV, WebM, MKV, M4V, 3GP).");
          if (imgEl) imgEl.value = "";
          if (vidEl) vidEl.value = "";
          return;
        }
        var max = isVid ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
        if (file.size > max) {
          setInlineError(errEl, (isVid ? "Video" : "Image") + " is too large (" + formatFileSizeSafe(file.size) + "). Maximum allowed is " + (isVid ? "50 MB." : "10 MB."));
          if (imgEl) imgEl.value = "";
          if (vidEl) vidEl.value = "";
          return;
        }
        clearMedia();
        pendingFile = file;
        pendingObjUrl = URL.createObjectURL(file);
        var metaText = escapeHtml(file.name || (isVid ? "video" : "photo")) + " · " + formatFileSizeSafe(file.size) + (isVid ? " · Video" : " · Photo");
        prevEl.style.display = "block";
        prevEl.innerHTML = '<div class="pc-media-card' + (isVid ? ' is-video' : '') + '">' +
          (isVid ? '<video id="mVideoPrev" src="' + escapeHtml(pendingObjUrl) + '" controls playsinline muted preload="metadata"></video>' : '<img src="' + escapeHtml(pendingObjUrl) + '" alt="Selected image">') +
          '<div class="pc-media-footer"><span id="mMediaMeta">' + metaText + '</span>' +
          '<button type="button" class="btn btn-sm btn-outline" id="mClearMedia">Remove</button></div></div>';
        if (isVid) {
          var vEl = prevEl.querySelector("#mVideoPrev");
          if (vEl) {
            vEl.addEventListener("loadedmetadata", function () {
              var mEl = prevEl.querySelector("#mMediaMeta");
              if (mEl && isFinite(vEl.duration) && vEl.duration > 0) {
                var mins = Math.floor(vEl.duration / 60);
                var secs = Math.floor(vEl.duration % 60);
                mEl.textContent = (file.name || "video") + " · " + formatFileSizeSafe(file.size) + " · " + mins + ":" + (secs < 10 ? "0" : "") + secs;
              }
            });
          }
        }
        prevEl.querySelector("#mClearMedia").onclick = clearMedia;
      }

      if (imgEl) imgEl.onchange = function () { selectMedia(this.files && this.files[0]); };
      if (vidEl) vidEl.onchange = function () { selectMedia(this.files && this.files[0]); };
      textEl.addEventListener("input", function () {
        ccEl.textContent = (textEl.value || "").length + " / 5000";
        try { localStorage.setItem(draftKey, textEl.value); } catch (e) {}
      });
      textEl.addEventListener("keydown", function (ev) {
        if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") { ev.preventDefault(); submitBtn.click(); }
      });
      textEl.addEventListener("paste", function (ev) {
        var items = ev.clipboardData && ev.clipboardData.items;
        if (!items) return;
        for (var i = 0; i < items.length; i++) {
          if (items[i].kind === "file" && /^(image|video)\//i.test(items[i].type || "")) {
            var f = items[i].getAsFile();
            if (f) { selectMedia(f); break; }
          }
        }
      });
      ["dragenter", "dragover"].forEach(function (n) {
        dropEl.addEventListener(n, function (ev) { ev.preventDefault(); dropEl.classList.add("is-dragover"); });
      });
      ["dragleave", "drop"].forEach(function (n) {
        dropEl.addEventListener(n, function (ev) { ev.preventDefault(); dropEl.classList.remove("is-dragover"); });
      });
      dropEl.addEventListener("drop", function (ev) {
        var f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (f) selectMedia(f);
      });

      function updateLinkPreview() {
        var raw = linkEl.value.trim();
        if (!raw) { linkHint.textContent = ""; linkHint.className = "pc-link-hint"; linkPrev.innerHTML = ""; return; }
        try {
          var norm = normalizeLinkInput(raw);
          linkHint.textContent = "Clickable link ready · " + urlHostLabel(norm);
          linkHint.className = "pc-link-hint is-ok";
          linkPrev.innerHTML = linkCardHtml(norm);
        } catch (err) {
          linkHint.textContent = err.message || "Enter a valid http(s) link";
          linkHint.className = "pc-link-hint is-err";
          linkPrev.innerHTML = "";
        }
      }
      body.querySelector("#mTogglePostLink").onclick = function () {
        var show = linkWrap.style.display === "none";
        linkWrap.style.display = show ? "block" : "none";
        if (show) linkEl.focus();
      };
      body.querySelector("#mClearPostLink").onclick = function () {
        linkEl.value = "";
        updateLinkPreview();
        linkWrap.style.display = "none";
      };
      linkEl.addEventListener("input", updateLinkPreview);

      body.querySelector("#mCancelPost").onclick = function () { modal.close(); };

      submitBtn.onclick = async function () {
        var text = textEl.value.trim();
        var rawLink = linkEl.value.trim();
        setInlineError(errEl, "");
        var normLink = null;
        if (rawLink) {
          try { normLink = normalizeLinkInput(rawLink); }
          catch (le) { setInlineError(errEl, le.message || "Enter a valid link."); return; }
        }
        if (!text && !pendingFile && !normLink) {
          setInlineError(errEl, "Write something, attach a photo/video, or add a link before publishing.");
          return;
        }
        submitBtn.disabled = true; submitBtn.classList.add("is-loading");
        try {
          var mediaUrl = null;
          if (pendingFile) {
            var isVid = StudeCoDB.isVideoFile ? StudeCoDB.isVideoFile(pendingFile) : /^video\//i.test(pendingFile.type || "");
            setProgressBar(progEl, 3, isVid ? "Preparing video upload…" : "Preparing photo upload…");
            var up = await StudeCoDB.uploadPostMedia(pendingFile, {
              onProgress: function (pct) {
                setProgressBar(progEl, pct, (isVid ? "Uploading video… " : "Uploading photo… ") + pct + "%");
              }
            });
            mediaUrl = up && up.url;
          }
          setProgressBar(progEl, 100, "Publishing post…");
          await StudeCoDB.createPost({
            content: text,
            postType: typeEl.value || "discussion",
            visibility: gid ? "institution" : ((visEl && visEl.value) || "public"),
            groupId: gid || null,
            imageUrl: mediaUrl,
            linkUrl: normLink
          });
          try { localStorage.removeItem(draftKey); } catch (e) {}
          clearMedia();
          modal.close();
          toast(gid ? "Published to group" : "Post published", "success");
          if (typeof opts.onPublished === "function") opts.onPublished();
        } catch (e) {
          setProgressBar(progEl, null);
          var msg = (e && e.message) || "Could not publish post.";
          setInlineError(errEl, msg);
          toast(msg, "error");
        } finally {
          submitBtn.disabled = false; submitBtn.classList.remove("is-loading");
        }
      };

      if (opts.initialFile) selectMedia(opts.initialFile);
      if (opts.initialMode === "link") { linkWrap.style.display = "block"; setTimeout(function () { linkEl.focus(); }, 30); }
      else if (opts.initialMode === "image" && imgEl) { setTimeout(function () { try { imgEl.click(); } catch (e) {} }, 40); }
      else if (opts.initialMode === "video" && vidEl) { setTimeout(function () { try { vidEl.click(); } catch (e) {} }, 40); }
      else { setTimeout(function () { textEl.focus(); }, 30); }
      return modal;
    }
    function applyTheme(theme) {
      var next = theme === "light" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem((cfg.STORAGE_KEYS && cfg.STORAGE_KEYS.theme) || "studeco_theme", next);
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", next === "dark" ? "#0f172a" : "#1a56db");
    }
    // Theme is applied in <head> before paint; only resync if needed
    try {
      var savedTheme = localStorage.getItem((cfg.STORAGE_KEYS && cfg.STORAGE_KEYS.theme) || "studeco_theme") || "dark";
      var want = savedTheme === "light" ? "light" : "dark";
      if (document.documentElement.getAttribute("data-theme") !== want) applyTheme(want);
      else {
        var metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) metaTheme.setAttribute("content", want === "dark" ? "#0f172a" : "#1a56db");
      }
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
      var cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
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
        root.querySelectorAll('#postImage, #postVideo, #gPostImg, #gPostVideo, #lImage').forEach(function (el) {
          var lab = el.closest('label') || el;
          lab.style.display = 'none';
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
        root.querySelectorAll('#avatarInput, #gsAvatar').forEach(function (av) {
          var al = av.closest('label') || av;
          al.style.display = 'none';
        });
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
        '<div class="dash-grid"><div>' +
        '<div class="feed-shell-header">' +
        '<div class="feed-shell-top">' +
        '<div><h2 class="feed-shell-title">Academic feed</h2>' +
        '<p class="feed-shell-sub">' + escapeHtml(user.educationLevel === "secondary" ? "Secondary school track" : "University track") + (user.institution ? (" · " + escapeHtml(instLabel(user.institution))) : "") + '</p></div>' +
        '<button class="btn btn-primary composer-launch" id="openComposer" type="button">New post</button></div>' +
        '<div class="feed-filter-bar">' +
        '<button type="button" data-f="public" class="' + (feedFilter === "public" ? "active" : "") + '">Public</button>' +
        '<button type="button" data-f="institution" class="' + (feedFilter === "institution" ? "active" : "") + '">My institution</button>' +
        '<button type="button" data-f="programme" class="' + (feedFilter === "programme" ? "active" : "") + '">My programme</button>' +
        '<button type="button" data-f="bookmarks" class="' + (feedFilter === "bookmarks" ? "active" : "") + '">Saved</button></div></div>' +
        '<section id="composer" class="post-composer-card" style="display:none" aria-label="Create a post">' +
        '<div class="pc-header">' +
        '<div class="pc-author">' + avatarHtml(user.avatar_url, user.fullName || user.email, "sm") +
        '<div><strong>Create post</strong><span>Posting to ' + escapeHtml(user.educationLevel === "secondary" ? "Secondary track" : "University track") + '</span></div></div>' +
        '<button type="button" class="pc-close" id="cancelPostTop" aria-label="Close composer">' + composerIcon("close") + '</button></div>' +
        '<div class="pc-type-row" id="postTypeTabs" role="tablist" aria-label="Post type">' +
        '<button type="button" class="pc-type-btn active" data-ptype="discussion">Discussion</button>' +
        '<button type="button" class="pc-type-btn" data-ptype="question">Question</button>' +
        '<button type="button" class="pc-type-btn" data-ptype="resource">Resource</button>' +
        '<button type="button" class="pc-type-btn" data-ptype="update">Update</button>' +
        '<input type="hidden" id="postType" value="discussion"></div>' +
        '<div class="pc-dropzone" id="postDropzone">' +
        '<textarea id="postContent" rows="4" maxlength="5000" placeholder="' + escapeHtml(postTypeMeta("discussion").prompt) + '"></textarea>' +
        '<div id="postMediaPreview" class="pc-media-preview" style="display:none"></div>' +
        '<div id="postLinkWrap" class="pc-link-wrap" style="display:none">' +
        '<div class="pc-link-input-row">' + composerIcon("link") +
        '<input id="postLink" type="url" inputmode="url" placeholder="https://example.com/resource-or-article" autocomplete="off">' +
        '<button type="button" class="pc-link-clear" id="clearPostLink" title="Remove link" aria-label="Remove link">' + composerIcon("close") + '</button></div>' +
        '<div id="postLinkHint" class="pc-link-hint"></div></div>' +
        '<div id="postUploadError" class="inline-upload-error" role="alert" style="display:none"></div>' +
        '<div id="postUploadProgress" class="upload-progress-wrap" style="display:none">' +
        '<div class="upload-progress-label">Preparing upload…</div>' +
        '<div class="upload-progress-track"><div class="upload-progress-fill" style="width:0%"></div></div></div>' +
        '</div>' +
        '<div class="composer-meta"><span id="postCharCount">0 / 5000</span><span class="composer-hint">Drop or paste a photo/video · Ctrl+Enter to post</span></div>' +
        '<div class="pc-toolbar">' +
        '<div class="pc-tools">' +
        '<label class="pc-tool-btn" title="Add photo (max 10 MB)">' + composerIcon("image") + '<span>Photo</span><input type="file" id="postImage" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/*" style="display:none"></label>' +
        '<label class="pc-tool-btn" title="Add video (max 50 MB)">' + composerIcon("video") + '<span>Video</span><input type="file" id="postVideo" accept="video/mp4,video/quicktime,video/webm,video/3gpp,video/x-matroska,video/x-m4v,video/*" style="display:none"></label>' +
        '<button type="button" class="pc-tool-btn" id="togglePostLink">' + composerIcon("link") + '<span>Link</span></button>' +
        '</div>' +
        '<div class="pc-submit-group">' +
        '<select id="postVis" class="pc-vis-select" aria-label="Post visibility"><option value="public">Public</option><option value="institution">My institution</option><option value="programme">Programme only</option></select>' +
        '<button class="btn btn-sm btn-outline" id="cancelPost" type="button">Cancel</button>' +
        '<button class="btn btn-sm btn-primary" id="submitPost" type="button">Publish</button></div></div>' +
        '</section>' +
        '<div id="feedList" class="feed-list"><div class="empty-state">Loading feed…</div></div></div>' +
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
      var pendingMediaFile = null;
      var pendingMediaObjectUrl = null;
      var composerEl = document.getElementById("composer");
      var postContentEl = document.getElementById("postContent");
      var postTypeEl = document.getElementById("postType");
      var postVisEl = document.getElementById("postVis");
      var postLinkWrapEl = document.getElementById("postLinkWrap");
      var postLinkEl = document.getElementById("postLink");
      var postLinkHintEl = document.getElementById("postLinkHint");
      var postPreviewEl = document.getElementById("postMediaPreview");
      var postErrEl = document.getElementById("postUploadError");
      var postProgEl = document.getElementById("postUploadProgress");
      var postImgInput = document.getElementById("postImage");
      var postVidInput = document.getElementById("postVideo");
      var postDropEl = document.getElementById("postDropzone");

      if (postVisEl && (feedFilter === "public" || feedFilter === "institution" || feedFilter === "programme")) {
        postVisEl.value = feedFilter;
      }

      function clearPendingMedia() {
        if (pendingMediaObjectUrl) {
          try { URL.revokeObjectURL(pendingMediaObjectUrl); } catch (eRev) {}
          pendingMediaObjectUrl = null;
        }
        pendingMediaFile = null;
        if (postImgInput) postImgInput.value = "";
        if (postVidInput) postVidInput.value = "";
        if (postPreviewEl) { postPreviewEl.style.display = "none"; postPreviewEl.innerHTML = ""; }
      }

      function selectComposerMedia(file) {
        setInlineError(postErrEl, "");
        if (!file) return;
        var isVid = (window.StudeCoDB && StudeCoDB.isVideoFile) ? StudeCoDB.isVideoFile(file) : /^video\//i.test(file.type || "");
        var isImg = (window.StudeCoDB && StudeCoDB.isImageFile) ? StudeCoDB.isImageFile(file) : /^image\//i.test(file.type || "");
        if (!isVid && !isImg) {
          setInlineError(postErrEl, "Please select a supported photo (JPEG, PNG, WebP, GIF, HEIC) or video (MP4, MOV, WebM, MKV, M4V, 3GP).");
          if (postImgInput) postImgInput.value = "";
          if (postVidInput) postVidInput.value = "";
          return;
        }
        var maxBytes = isVid ? 50 * 1024 * 1024 : 10 * 1024 * 1024;
        if (file.size > maxBytes) {
          setInlineError(postErrEl, (isVid ? "Video" : "Image") + " is too large (" + formatFileSizeSafe(file.size) + "). Maximum allowed is " + (isVid ? "50 MB" : "10 MB") + ".");
          if (postImgInput) postImgInput.value = "";
          if (postVidInput) postVidInput.value = "";
          return;
        }
        clearPendingMedia();
        pendingMediaFile = file;
        pendingMediaObjectUrl = URL.createObjectURL(file);
        var metaText = escapeHtml(file.name || (isVid ? "video" : "photo")) + " · " + formatFileSizeSafe(file.size) + (isVid ? " · Video" : " · Photo");
        postPreviewEl.style.display = "block";
        if (isVid) {
          postPreviewEl.innerHTML =
            '<div class="pc-media-card is-video">' +
            '<video id="composerVideoPreview" src="' + escapeHtml(pendingMediaObjectUrl) + '" controls playsinline muted preload="metadata"></video>' +
            '<div class="pc-media-footer"><span id="composerMediaMeta">' + metaText + '</span>' +
            '<button type="button" class="btn btn-sm btn-outline" id="clearMediaBtn">Remove</button></div></div>';
          var vidEl = document.getElementById("composerVideoPreview");
          if (vidEl) {
            vidEl.addEventListener("loadedmetadata", function () {
              var mEl = document.getElementById("composerMediaMeta");
              if (mEl && isFinite(vidEl.duration) && vidEl.duration > 0) {
                var mins = Math.floor(vidEl.duration / 60);
                var secs = Math.floor(vidEl.duration % 60);
                mEl.textContent = (file.name || "video") + " · " + formatFileSizeSafe(file.size) + " · " + mins + ":" + (secs < 10 ? "0" : "") + secs;
              }
            });
          }
        } else {
          postPreviewEl.innerHTML =
            '<div class="pc-media-card">' +
            '<img src="' + escapeHtml(pendingMediaObjectUrl) + '" alt="Selected post image">' +
            '<div class="pc-media-footer"><span>' + metaText + '</span>' +
            '<button type="button" class="btn btn-sm btn-outline" id="clearMediaBtn">Remove</button></div></div>';
        }
        var rm = document.getElementById("clearMediaBtn");
        if (rm) rm.onclick = clearPendingMedia;
      }

      function closeComposer(reset) {
        if (composerEl) composerEl.style.display = "none";
        setProgressBar(postProgEl, null);
        setInlineError(postErrEl, "");
        if (reset) {
          if (postContentEl) postContentEl.value = "";
          if (postLinkEl) postLinkEl.value = "";
          if (postLinkWrapEl) postLinkWrapEl.style.display = "none";
          if (postLinkHintEl) postLinkHintEl.textContent = "";
          var cc = document.getElementById("postCharCount");
          if (cc) cc.textContent = "0 / 5000";
          clearPendingMedia();
        }
      }

      document.getElementById("openComposer").onclick = function () {
        if (isFeatureEnabled("allow_create_post") === false) {
          toast("Posting is temporarily disabled by the platform admin", "error");
          return;
        }
        composerEl.style.display = "block";
        try {
          var draft = localStorage.getItem("studeco_post_draft");
          if (draft && !postContentEl.value) {
            postContentEl.value = draft;
            var ccel = document.getElementById("postCharCount");
            if (ccel) ccel.textContent = draft.length + " / 5000";
          }
        } catch (e) {}
        if (postContentEl) postContentEl.focus();
      };

      document.querySelectorAll("#postTypeTabs .pc-type-btn").forEach(function (btn) {
        btn.onclick = function () {
          var ptype = btn.getAttribute("data-ptype") || "discussion";
          if (postTypeEl) postTypeEl.value = ptype;
          document.querySelectorAll("#postTypeTabs .pc-type-btn").forEach(function (b) {
            b.classList.toggle("active", b === btn);
          });
          if (postContentEl) postContentEl.placeholder = postTypeMeta(ptype).prompt;
        };
      });

      postContentEl.addEventListener("input", function () {
        var ccel = document.getElementById("postCharCount");
        if (ccel) ccel.textContent = (this.value || "").length + " / 5000";
        try { localStorage.setItem("studeco_post_draft", postContentEl.value); } catch (e) {}
      });
      postContentEl.addEventListener("keydown", function (ev) {
        if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
          ev.preventDefault();
          document.getElementById("submitPost").click();
        }
      });
      postContentEl.addEventListener("paste", function (ev) {
        var items = ev.clipboardData && ev.clipboardData.items;
        if (!items) return;
        for (var i = 0; i < items.length; i++) {
          if (items[i].kind === "file" && (/^(image|video)\//i.test(items[i].type || ""))) {
            var f = items[i].getAsFile();
            if (f) {
              selectComposerMedia(f);
              break;
            }
          }
        }
      });

      if (postDropEl) {
        ["dragenter", "dragover"].forEach(function (evtName) {
          postDropEl.addEventListener(evtName, function (ev) {
            ev.preventDefault();
            postDropEl.classList.add("is-dragover");
          });
        });
        ["dragleave", "drop"].forEach(function (evtName) {
          postDropEl.addEventListener(evtName, function (ev) {
            ev.preventDefault();
            postDropEl.classList.remove("is-dragover");
          });
        });
        postDropEl.addEventListener("drop", function (ev) {
          var f = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
          if (f) selectComposerMedia(f);
        });
      }

      document.getElementById("togglePostLink").onclick = function () {
        var show = postLinkWrapEl.style.display === "none";
        postLinkWrapEl.style.display = show ? "block" : "none";
        if (show && postLinkEl) postLinkEl.focus();
      };
      document.getElementById("clearPostLink").onclick = function () {
        postLinkEl.value = "";
        postLinkHintEl.textContent = "";
        postLinkWrapEl.style.display = "none";
      };
      postLinkEl.addEventListener("input", function () {
        var raw = postLinkEl.value.trim();
        if (!raw) { postLinkHintEl.textContent = ""; postLinkHintEl.className = "pc-link-hint"; return; }
        try {
          var norm = normalizeLinkInput(raw);
          postLinkHintEl.textContent = "Will attach clickable link to " + urlHostLabel(norm);
          postLinkHintEl.className = "pc-link-hint is-ok";
        } catch (err) {
          postLinkHintEl.textContent = err.message || "Enter a valid http(s) link";
          postLinkHintEl.className = "pc-link-hint is-err";
        }
      });

      document.getElementById("cancelPost").onclick = function () { closeComposer(true); };
      document.getElementById("cancelPostTop").onclick = function () { closeComposer(false); };
      if (postImgInput) postImgInput.onchange = function (e) { selectComposerMedia(e.target.files && e.target.files[0]); };
      if (postVidInput) postVidInput.onchange = function (e) { selectComposerMedia(e.target.files && e.target.files[0]); };

      document.getElementById("submitPost").onclick = async function () {
        var btn = document.getElementById("submitPost");
        var content = postContentEl.value.trim();
        var rawLink = postLinkEl ? postLinkEl.value.trim() : "";
        setInlineError(postErrEl, "");
        var normalizedLink = null;
        if (rawLink) {
          try { normalizedLink = normalizeLinkInput(rawLink); }
          catch (lErr) {
            setInlineError(postErrEl, lErr.message || "Please enter a valid link.");
            return;
          }
        }
        if (!content && !pendingMediaFile && !normalizedLink) {
          setInlineError(postErrEl, "Write something, attach a photo/video, or add a link before publishing.");
          return;
        }
        btn.disabled = true; btn.classList.add("is-loading");
        try {
          var mediaUrl = null;
          if (pendingMediaFile) {
            var isVid = (window.StudeCoDB && StudeCoDB.isVideoFile) ? StudeCoDB.isVideoFile(pendingMediaFile) : /^video\//i.test(pendingMediaFile.type || "");
            setProgressBar(postProgEl, 3, isVid ? "Preparing video upload…" : "Preparing photo upload…");
            var res = await StudeCoDB.uploadPostMedia(pendingMediaFile, {
              onProgress: function (pct) {
                setProgressBar(postProgEl, pct, (isVid ? "Uploading video… " : "Uploading photo… ") + pct + "%");
              }
            });
            mediaUrl = res && res.url;
          }
          setProgressBar(postProgEl, 100, "Publishing post…");
          await StudeCoDB.createPost({
            content: content,
            postType: postTypeEl.value,
            visibility: postVisEl.value,
            imageUrl: mediaUrl,
            linkUrl: normalizedLink
          });
          closeComposer(true);
          try { localStorage.removeItem("studeco_post_draft"); } catch (e) {}
          toast("Post published!", "success");
          feedOffset = 0;
          loadFeed();
        } catch (e) {
          setProgressBar(postProgEl, null);
          var msg = (e && e.message) || "Could not publish post. Please try again.";
          setInlineError(postErrEl, msg);
          toast(msg, "error");
        } finally {
          btn.disabled = false; btn.classList.remove("is-loading");
        }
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
            var snippet = (p.content || "").length > 200 ? (p.content.slice(0, 200) + "…") : (p.content || "");
            var mediaNote = p.image_url ? (isVideoMediaUrl(p.image_url) ? " · Video attached" : " · Photo attached") : "";
            html += '<div style="padding:0.75rem 0;border-top:1px solid var(--border)">' +
              '<div style="display:flex;gap:0.5rem;align-items:center;margin-bottom:0.35rem;cursor:pointer" onclick="viewProfile(\'' + (p.author && p.author.id || "") + '\')">' +
              avatarHtml(p.author && p.author.avatar_url, p.author && p.author.full_name, "sm") +
              "<div><strong style=\"font-size:0.9rem\">" + escapeHtml((p.author && p.author.full_name) || "Student") + verifiedBadgeHtml(p.author) + "</strong>" +
              '<div style="font-size:0.75rem;color:var(--text-muted)">' + escapeHtml(place) + " · " + escapeHtml(instLabel(p.institution) || "") + " · " + timeAgo(p.created_at) + mediaNote + "</div></div></div>" +
              '<div style="font-size:0.9rem;line-height:1.5">' + formatPostContent(snippet) + "</div>" +
              (p.link_url ? linkCardHtml(p.link_url) : "") +
              '<div style="margin-top:0.5rem;display:flex;gap:0.5rem;flex-wrap:wrap">' +
              '<button type="button" class="btn btn-sm btn-outline sp-like" data-id="' + p.id + '">Like</button>' +
              '<button type="button" class="btn btn-sm btn-primary sp-comments" data-id="' + p.id + '">Comment</button>' +
              '<a class="btn btn-sm btn-outline" href="/post.html?id=' + encodeURIComponent(p.id) + '">Open post</a></div>' +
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
      var rawStore = postRawStore();
      var html = posts.map(function (p) {
        if (!p) return "";
        rawStore[p.id] = String(p.content || "");
        var myRx = reactions[p.id];
        var bookmarked = !!bookmarks[p.id];
        var isAuthor = p.author && p.author.id === user.id;
        var mediaSrc = p.image_url ? safeUrl(p.image_url, "") : "";
        var mediaIsVideo = mediaSrc && isVideoMediaUrl(mediaSrc);
        var mediaHtml = "";
        if (mediaSrc && mediaSrc !== "#") {
          if (mediaIsVideo) {
            mediaHtml = '<div class="feed-video-wrap">' +
              '<video class="feed-video" src="' + escapeHtml(mediaSrc) + '" controls playsinline preload="metadata"></video>' +
              '<div class="feed-media-bar"><span>Video attachment</span>' +
              '<button type="button" class="feed-media-expand" data-src="' + escapeHtml(mediaSrc) + '" data-video="1">Expand</button>' +
              '<a href="' + escapeHtml(mediaSrc) + '" target="_blank" rel="noopener noreferrer">Open video</a></div></div>';
          } else {
            mediaHtml = '<div class="feed-image">' +
              '<button type="button" class="feed-image-btn" data-src="' + escapeHtml(mediaSrc) + '" aria-label="View full image">' +
              '<img src="' + escapeHtml(mediaSrc) + '" alt="Post attachment" loading="lazy">' +
              '</button></div>';
          }
        }
        var linkCard = p.link_url ? linkCardHtml(p.link_url) : "";
        var tMeta = postTypeMeta(p.post_type);
        var authorInst = (p.author && p.author.institution) || p.institution || "";
        var authorProg = (p.author && p.author.programme) || p.programme || "";
        var subParts = [];
        if (authorInst) subParts.push(instLabel(authorInst));
        if (authorProg) subParts.push(authorProg);
        subParts.push(timeAgo(p.created_at));
        var editedHtml = p.edited_at ? ' · <span class="feed-edited">Edited</span>' : "";
        var visIcon = p.visibility === "public" ? composerIcon("globe") : (p.visibility === "programme" ? composerIcon("book") : composerIcon("campus"));
        var visLabel = p.group_id ? "Group" : (p.visibility === "public" ? "Public" : (p.visibility === "programme" ? "Programme" : "Institution"));
        var bodyText = String(p.content || "").trim();
        var bodyHtml = bodyText ? ('<div class="feed-body">' + formatPostContent(bodyText) + '</div>') : '';
        return '<article class="feed-item feed-type-' + tMeta.key + '" data-id="' + p.id + '">' +
          '<div class="feed-item-top">' +
          '<span class="feed-kicker feed-kicker-' + tMeta.key + '">' + escapeHtml(tMeta.label) + '</span>' +
          '<span class="feed-scope" title="Visibility">' + visIcon + '<span>' + escapeHtml(visLabel) + '</span></span>' +
          '</div>' +
          '<div class="feed-meta" data-author="' + escapeHtml((p.author && p.author.id) || "") + '">' +
          avatarHtml(p.author && p.author.avatar_url, p.author && p.author.full_name) +
          '<div class="feed-meta-text"><div class="feed-author">' + escapeHtml((p.author && p.author.full_name) || "Student") +
          verifiedBadgeHtml(p.author) + '</div>' +
          '<div class="feed-time">' + escapeHtml(subParts.join(" · ")) + editedHtml + '</div></div></div>' +
          bodyHtml + linkCard + mediaHtml +
          '<div class="feed-actions">' +
          '<div class="feed-actions-main">' +
          '<button type="button" class="fa-btn like-btn' + (myRx ? " active" : "") + '" data-id="' + p.id + '" title="Like">' +
          actionIcon("heart") + ' <span class="fa-count">' + (p.likes_count || 0) + "</span></button>" +
          '<button type="button" class="fa-btn comment-btn" data-id="' + p.id + '" title="Comment">' +
          actionIcon("comment") + ' <span class="fa-count">' + (p.comments_count || 0) + "</span></button>" +
          '<button type="button" class="fa-btn bookmark-btn' + (bookmarked ? " active" : "") + '" data-id="' + p.id + '" title="Save">' +
          actionIcon("bookmark") + " <span>" + (bookmarked ? "Saved" : "Save") + "</span></button>" +
          '<button type="button" class="fa-btn share-btn" data-id="' + p.id + '" title="Share">' +
          actionIcon("share") + " <span>Share</span></button>" +
          '</div>' +
          '<div class="feed-actions-more">' +
          (!isAuthor ? '<button type="button" class="fa-btn report-post-btn" data-id="' + p.id + '" title="Report">Report</button>' : "") +
          (isAuthor ? '<button type="button" class="fa-btn edit-post-btn" data-id="' + p.id + '">Edit</button>' : "") +
          (isAuthor || canModerate ? '<button type="button" class="fa-btn del-post-btn" data-id="' + p.id + '">Remove</button>' : "") +
          '</div></div>' +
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
      list.querySelectorAll(".feed-image-btn").forEach(function (btn) {
        btn.onclick = function () {
          openMediaLightbox(btn.getAttribute("data-src"), false);
        };
      });
      list.querySelectorAll(".feed-media-expand").forEach(function (btn) {
        btn.onclick = function () {
          openMediaLightbox(btn.getAttribute("data-src"), btn.getAttribute("data-video") === "1");
        };
      });
      list.querySelectorAll(".feed-body, .feed-open-post").forEach(function (el) {
        el.style.cursor = "pointer";
        el.onclick = function (e) {
          if (e.target.closest("a,button,video,input,textarea,.hashtag")) return;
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
          var pid = btn.dataset.id;
          var item = list.querySelector('.feed-item[data-id="' + pid + '"]');
          var body = item && item.querySelector(".feed-body");
          var current = (postRawStore()[pid] !== undefined) ? postRawStore()[pid] : (body ? body.innerText : "");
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
            await StudeCoDB.updatePost(pid, next);
            postRawStore()[pid] = next;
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
        if (document.querySelector(".sc-modal-overlay")) return;
        if (document.getElementById("groupsList")) renderCommunities();
      };
      var trackLabel = user.educationLevel === "secondary" ? "secondary school" : "university";
      contentArea.innerHTML =
        '<div class="hub-hero">' +
        '<div class="hub-hero-copy"><h2>Study communities</h2>' +
        '<p>Organised course hubs, project spaces, and campus groups for ' + escapeHtml(trackLabel) + ' students.</p></div>' +
        '<button class="btn btn-primary btn-sm" id="btnNewGroup" type="button">' + composerIcon("plus") + ' <span>Create community</span></button></div>' +
        '<div class="hub-stats-strip" id="commStats">' +
        '<button type="button" class="hub-stat" data-cjump="my"><strong id="commStatMy">—</strong><span>Joined</span></button>' +
        '<button type="button" class="hub-stat" data-cjump="all"><strong id="commStatAll">—</strong><span>Available</span></button>' +
        '<button type="button" class="hub-stat" data-cjump="invites"><strong id="commStatInv">—</strong><span>Invitations</span></button>' +
        '</div>' +
        '<div id="groupInviteInbox" class="card comm-invites-card" style="display:none"></div>' +
        '<section id="myGroupsSection" class="comm-section" style="display:none">' +
        '<div class="comm-section-head"><h3>My communities</h3><span id="myGroupsCount" class="comm-section-count"></span></div>' +
        '<div id="myGroupsGrid" class="comm-grid"></div></section>' +
        '<section id="suggestedSection" class="comm-section" style="display:none">' +
        '<div class="comm-section-head"><h3>Suggested for you</h3><span class="comm-section-count">Not joined yet</span></div>' +
        '<div id="suggestedGroups" class="comm-suggested-row"></div></section>' +
        '<section id="allGroupsSection" class="comm-section">' +
        '<div class="comm-section-head"><h3>Explore directory</h3><span id="allGroupsCount" class="comm-section-count"></span></div>' +
        '<div class="comm-toolbar">' +
        '<div class="comm-search-wrap">' + composerIcon("search") +
        '<input id="groupSearch" type="search" placeholder="Search by name, course, or description…" autocomplete="off"></div>' +
        '<select id="groupScopeFilter" class="pc-vis-select" aria-label="Scope">' +
        '<option value="all">All scopes</option><option value="public">Public only</option><option value="institution">My institution</option></select>' +
        '<select id="groupSort" class="pc-vis-select" aria-label="Sort communities">' +
        '<option value="members">Most members</option><option value="newest">Newest</option><option value="name">Name A–Z</option></select>' +
        '</div>' +
        '<div class="group-type-filters" id="groupTypeFilters" role="tablist">' +
        '<button type="button" class="seg-tab active" data-type="all">All</button>' +
        '<button type="button" class="seg-tab" data-type="study">Study</button>' +
        '<button type="button" class="seg-tab" data-type="subject">Subject</button>' +
        '<button type="button" class="seg-tab" data-type="programme">Programme</button>' +
        '<button type="button" class="seg-tab" data-type="project">Project</button>' +
        '<button type="button" class="seg-tab" data-type="social">Social</button></div>' +
        '<div id="groupsList" class="comm-grid"><div class="empty-state">Loading communities…</div></div>' +
        '</section>';

      function openCreateGroupModal() {
        if (isFeatureEnabled("allow_create_community") === false || isFeatureEnabled("communities") === false) {
          toast("Creating communities is temporarily disabled by the platform admin", "error");
          return;
        }
        var m = openScModal({
          title: "Create community",
          subtitle: "Set up a focused space for notes, videos, discussions, and polls",
          size: "md",
          bodyHtml:
            '<div class="friendly-form">' +
            '<div class="form-group"><label for="gName">Community name</label><input id="gName" maxlength="80" placeholder="e.g. Anatomy Year 2"></div>' +
            '<div class="form-group"><label for="gDesc">Description</label><textarea id="gDesc" rows="3" maxlength="500" placeholder="What will members share and learn here?"></textarea></div>' +
            '<div class="form-row">' +
            '<div class="form-group"><label for="gType">Category</label><select id="gType"><option value="study">Study group</option><option value="subject">Subject</option><option value="programme">Programme</option><option value="project">Project</option><option value="social">Social / interest</option></select></div>' +
            '<div class="form-group"><label for="gVis">Visibility</label><select id="gVis"><option value="public">Public (anyone can find)</option><option value="institution">My institution only</option></select></div></div>' +
            '<div class="form-row">' +
            '<div class="form-group"><label for="gApproval">Join approval</label><select id="gApproval"><option value="false">Open join</option><option value="true">Require approval</option></select></div>' +
            '<div class="form-group"><label for="gInst">Moderation level</label><select id="gInst"><option value="false">Standard</option><option value="true">Institution-level</option></select></div></div>' +
            '<div class="form-group"><label for="gRules">Community rules (optional)</label><textarea id="gRules" rows="2" maxlength="2000" placeholder="Be respectful. Stay on topic. Cite sources when sharing notes…"></textarea></div>' +
            '<div id="gCreateErr" class="inline-upload-error" role="alert" style="display:none"></div>' +
            '<div class="sc-modal-actions">' +
            '<button class="btn btn-outline btn-sm" type="button" id="cancelGroup">Cancel</button>' +
            '<button class="btn btn-primary btn-sm" type="button" id="submitGroup">Create community</button></div></div>'
        });
        var errBox = m.body.querySelector("#gCreateErr");
        m.body.querySelector("#cancelGroup").onclick = function () { m.close(); };
        m.body.querySelector("#submitGroup").onclick = async function () {
          var btn = m.body.querySelector("#submitGroup");
          var name = m.body.querySelector("#gName").value.trim();
          setInlineError(errBox, "");
          if (!name) { setInlineError(errBox, "Community name is required."); return; }
          btn.disabled = true; btn.classList.add("is-loading");
          try {
            var created = await StudeCoDB.createGroup({
              name: name,
              description: m.body.querySelector("#gDesc").value.trim(),
              groupType: m.body.querySelector("#gType").value,
              requiresApproval: m.body.querySelector("#gApproval").value === "true",
              isInstitutionLevel: m.body.querySelector("#gInst").value === "true" || m.body.querySelector("#gVis").value === "institution",
              visibility: m.body.querySelector("#gVis").value,
              rules: (m.body.querySelector("#gRules").value || "").trim()
            });
            m.close();
            toast("Community created!", "success");
            if (created && created.id) openGroup(created.id);
            else renderCommunities();
          } catch (e) {
            setInlineError(errBox, (e && e.message) || "Could not create community.");
          } finally {
            btn.disabled = false; btn.classList.remove("is-loading");
          }
        };
      }
      document.getElementById("btnNewGroup").onclick = openCreateGroupModal;

      document.querySelectorAll("#commStats .hub-stat").forEach(function (btn) {
        btn.onclick = function () {
          var t = btn.getAttribute("data-cjump");
          var el = t === "my" ? document.getElementById("myGroupsSection") : (t === "invites" ? document.getElementById("groupInviteInbox") : document.getElementById("allGroupsSection"));
          if (el && el.style.display !== "none") el.scrollIntoView({ behavior: "smooth", block: "start" });
        };
      });

      function groupMemberCount(g) {
        if (g && g.members && g.members[0] && (g.members[0].count || g.members[0].count === 0)) return Number(g.members[0].count) || 0;
        if (g && typeof g.member_count === "number") return g.member_count;
        return 0;
      }
      function groupScopeLabel(g) {
        if (g.visibility === "institution" || g.is_institution_level) return "Institution";
        if (g.is_private) return "Private";
        return "Public";
      }
      function groupCardHtml(g, role, compact) {
        var vis = groupScopeLabel(g);
        var mCount = groupMemberCount(g);
        var gType = String(g.group_type || "study").replace(/_/g, " ");
        gType = gType.charAt(0).toUpperCase() + gType.slice(1);
        var kickerParts = [gType, vis];
        if (g.requires_approval || g.is_institution_level) kickerParts.push("Approval");
        var desc = String(g.description || "").trim();
        var descShort = desc ? (desc.slice(0, compact ? 90 : 130) + (desc.length > (compact ? 90 : 130) ? "…" : "")) : "Focused study group for discussions, files, and polls.";
        var roleLabel = role ? (role === "admin" ? "Admin" : (role === "moderator" ? "Moderator" : "Member")) : "";
        return '<article class="comm-card' + (compact ? " is-compact" : "") + '" data-gid="' + escapeHtml(g.id) + '">' +
          '<div class="comm-card-top">' +
          groupMonogramHtml(g, "comm-avatar") +
          '<div class="comm-card-title">' +
          '<div class="comm-kicker">' + kickerParts.map(escapeHtml).join(" · ") + '</div>' +
          '<h3>' + escapeHtml(g.name || "Community") + '</h3>' +
          '</div></div>' +
          '<p class="comm-desc">' + escapeHtml(descShort) + '</p>' +
          '<div class="comm-card-foot">' +
          '<span class="comm-meta tabular-nums">' +
          (mCount > 0 ? (mCount + " member" + (mCount === 1 ? "" : "s")) : "New community") +
          (roleLabel ? " · " + roleLabel : "") +
          '</span>' +
          (role
            ? '<button class="btn btn-sm btn-outline" type="button" data-open-gid="' + escapeHtml(g.id) + '">Open</button>'
            : '<button class="btn btn-sm btn-primary" type="button" data-join-gid="' + escapeHtml(g.id) + '">' + (g.requires_approval || g.is_institution_level ? "Request" : "Join") + '</button>') +
          '</div></article>';
      }
      function bindCommCards(root) {
        if (!root) return;
        root.querySelectorAll(".comm-card").forEach(function (card) {
          card.onclick = function (ev) {
            if (ev.target.closest("button")) return;
            openGroup(card.getAttribute("data-gid"));
          };
        });
        root.querySelectorAll("[data-open-gid]").forEach(function (btn) {
          btn.onclick = function (ev) { ev.stopPropagation(); openGroup(btn.getAttribute("data-open-gid")); };
        });
        root.querySelectorAll("[data-join-gid]").forEach(function (btn) {
          btn.onclick = function (ev) { ev.stopPropagation(); joinGroupAct(btn.getAttribute("data-join-gid")); };
        });
      }

      // Pending invitations
      (async function loadGroupInvites() {
        var box = document.getElementById("groupInviteInbox");
        var statInv = document.getElementById("commStatInv");
        if (!box || !StudeCoDB.getMyGroupInvitations) { if (statInv) statInv.textContent = "0"; return; }
        try {
          var invs = await StudeCoDB.getMyGroupInvitations();
          if (statInv) statInv.textContent = String((invs || []).length);
          if (!invs || !invs.length) { box.style.display = "none"; return; }
          box.style.display = "block";
          box.innerHTML = '<div class="comm-section-head"><h3>Pending invitations</h3><span class="comm-section-count tabular-nums">' + invs.length + ' waiting</span></div>' +
            invs.map(function (inv) {
              var g = inv.group || {};
              var inviter = inv.inviter || {};
              return '<div class="group-invite-row" data-iid="' + escapeHtml(inv.id) + '">' +
                groupMonogramHtml(g, "comm-avatar-sm") +
                '<div style="flex:1;min-width:0"><strong>' + escapeHtml(g.name || "Group") + '</strong>' +
                '<div class="comm-meta">Invited by ' + escapeHtml(inviter.full_name || "a classmate") + '</div></div>' +
                '<button type="button" class="btn btn-sm btn-primary inv-accept" data-id="' + escapeHtml(inv.id) + '">Accept</button>' +
                '<button type="button" class="btn btn-sm btn-outline inv-decline" data-id="' + escapeHtml(inv.id) + '">Decline</button></div>';
            }).join("");
          box.querySelectorAll(".inv-accept").forEach(function (btn) {
            btn.onclick = async function () {
              try {
                var res = await StudeCoDB.respondGroupInvitation(btn.dataset.id, true);
                toast("Joined group", "success");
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
        } catch (e) {
          box.style.display = "none";
          if (statInv) statInv.textContent = "0";
        }
      })();

      try {
        var results = await Promise.all([
          StudeCoDB.getGroups({ educationLevel: user.educationLevel }),
          StudeCoDB.myGroups()
        ]);
        var groups = results[0] || [];
        var my = results[1] || [];
        var myIds = {};
        my.forEach(function (g) { myIds[g.id] = g.myRole || "member"; });

        var statMy = document.getElementById("commStatMy");
        var statAll = document.getElementById("commStatAll");
        if (statMy) statMy.textContent = String(my.length);
        if (statAll) statAll.textContent = String(groups.length);

        // My communities section
        var mySec = document.getElementById("myGroupsSection");
        var myGrid = document.getElementById("myGroupsGrid");
        var myCnt = document.getElementById("myGroupsCount");
        if (my.length && mySec && myGrid) {
          var countMap = {};
          groups.forEach(function (g) { countMap[g.id] = groupMemberCount(g); });
          var myEnriched = my.map(function (g) {
            return Object.assign({}, g, { member_count: countMap[g.id] != null ? countMap[g.id] : groupMemberCount(g) });
          });
          mySec.style.display = "block";
          if (myCnt) myCnt.textContent = myEnriched.length + " joined";
          myGrid.innerHTML = myEnriched.map(function (g) { return groupCardHtml(g, g.myRole || "member", true); }).join("");
          bindCommCards(myGrid);
        }

        // Suggested unjoined
        var sugSec = document.getElementById("suggestedSection");
        var sugEl = document.getElementById("suggestedGroups");
        var candidates = groups.filter(function (g) { return !myIds[g.id]; })
          .sort(function (a, b) { return groupMemberCount(b) - groupMemberCount(a); })
          .slice(0, 6);
        if (candidates.length && sugSec && sugEl) {
          sugSec.style.display = "block";
          sugEl.innerHTML = candidates.map(function (g) { return groupCardHtml(g, null, true); }).join("");
          bindCommCards(sugEl);
        }

        var activeType = "all";
        var searchEl = document.getElementById("groupSearch");
        var scopeEl = document.getElementById("groupScopeFilter");
        var sortEl = document.getElementById("groupSort");
        var allCntEl = document.getElementById("allGroupsCount");

        function applyFiltersAndPaint() {
          var q = (searchEl ? searchEl.value : "").trim().toLowerCase();
          var scope = scopeEl ? scopeEl.value : "all";
          var sortBy = sortEl ? sortEl.value : "members";
          var filtered = groups.filter(function (g) {
            if (activeType !== "all" && (g.group_type || "study") !== activeType) return false;
            if (scope === "public" && (g.visibility === "institution" || g.is_institution_level || g.is_private)) return false;
            if (scope === "institution" && !(g.visibility === "institution" || g.is_institution_level)) return false;
            if (q) {
              var hay = ((g.name || "") + " " + (g.description || "") + " " + (g.group_type || "")).toLowerCase();
              if (hay.indexOf(q) < 0) return false;
            }
            return true;
          });
          filtered.sort(function (a, b) {
            if (sortBy === "name") return String(a.name || "").localeCompare(String(b.name || ""));
            if (sortBy === "newest") return new Date(b.created_at || 0) - new Date(a.created_at || 0);
            return groupMemberCount(b) - groupMemberCount(a);
          });
          if (allCntEl) allCntEl.textContent = filtered.length + " " + (filtered.length === 1 ? "community" : "communities");
          var list = document.getElementById("groupsList");
          if (!list) return;
          if (!filtered.length) {
            list.innerHTML = '<div class="empty-state"><p>No communities match your filters.</p>' +
              '<button type="button" class="btn btn-outline btn-sm" id="resetCommFilters">Reset filters</button></div>';
            var rb = document.getElementById("resetCommFilters");
            if (rb) rb.onclick = function () {
              activeType = "all";
              if (searchEl) searchEl.value = "";
              if (scopeEl) scopeEl.value = "all";
              document.querySelectorAll("#groupTypeFilters .seg-tab").forEach(function (t) {
                t.classList.toggle("active", t.getAttribute("data-type") === "all");
              });
              applyFiltersAndPaint();
            };
            return;
          }
          list.innerHTML = filtered.map(function (g) { return groupCardHtml(g, myIds[g.id] || null, false); }).join("");
          bindCommCards(list);
        }

        document.querySelectorAll("#groupTypeFilters .seg-tab").forEach(function (tab) {
          tab.onclick = function () {
            activeType = tab.getAttribute("data-type") || "all";
            document.querySelectorAll("#groupTypeFilters .seg-tab").forEach(function (t) {
              t.classList.toggle("active", t === tab);
            });
            applyFiltersAndPaint();
          };
        });
        if (searchEl) searchEl.oninput = applyFiltersAndPaint;
        if (scopeEl) scopeEl.onchange = applyFiltersAndPaint;
        if (sortEl) sortEl.onchange = applyFiltersAndPaint;
        applyFiltersAndPaint();
      } catch (e) {
        var el = document.getElementById("groupsList");
        if (el) el.innerHTML = '<div class="empty-state"><p>Could not load communities. Please refresh and try again.</p></div>';
      }
    }

    window.joinGroupAct = async function (id) {
      try {
        var r = await StudeCoDB.joinGroup(id);
        toast(r.pending ? "Join request sent — awaiting approval" : "Joined community!", "success");
        renderCommunities();
      } catch (e) { toast(e.message, "error"); }
    };

    window.openGroup = async function (groupId, initialTab) {
      pageTitle.textContent = "Community";
      contentArea.innerHTML = '<button type="button" class="back-btn" onclick="navigate(\'communities\', { forceInPage: true })">← Back to communities</button><div class="empty-state">Loading community…</div>';
      try {
        var g = await StudeCoDB.getGroup(groupId);
        if (!g) {
          contentArea.innerHTML = '<div class="card group-locked"><p>Community not found</p><button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'communities\')">Back</button></div>';
          return;
        }
        var metaRes = await Promise.all([
          StudeCoDB.getGroupMembers(groupId),
          StudeCoDB.isGroupMember(groupId)
        ]);
        var members = metaRes[0] || [];
        var membership = metaRes[1];
        var isAdmin = membership && (membership.role === "admin" || membership.role === "moderator");
        var isMember = !!membership;
        pageTitle.textContent = g.name || "Community";

        var shareUrl = ((window.StudeCoConfig && (StudeCoConfig.SITE_URL || StudeCoConfig.OFFICIAL_WEBSITE)) || location.origin || "").replace(/\/$/, "") + "/group/" + encodeURIComponent(groupId);
        var groupAppUrl = "studeco://group/" + encodeURIComponent(groupId);
        var visLabel = (g.visibility === "institution" || g.is_institution_level) ? "Institution" : (g.is_private ? "Private" : "Public");
        var typeLabel = String(g.group_type || "study").replace(/_/g, " ");
        typeLabel = typeLabel.charAt(0).toUpperCase() + typeLabel.slice(1);
        var rulesText = String(g.rules || "").trim();

        var heroHtml =
          '<button type="button" class="back-btn" onclick="navigate(\'communities\', { forceInPage: true })">' + composerIcon("arrowLeft") + ' <span>Communities</span></button>' +
          '<section class="grp-header">' +
          '<div class="grp-header-main">' +
          groupMonogramHtml(g, "grp-header-avatar") +
          '<div class="grp-header-copy">' +
          '<div class="grp-kicker">' + escapeHtml(typeLabel + " · " + visLabel + (g.requires_approval ? " · Approval required" : "")) + '</div>' +
          '<h2>' + escapeHtml(g.name || "Community") + '</h2>' +
          (g.description ? '<p class="grp-desc">' + formatPostContent(g.description) + '</p>' : '') +
          '<div class="grp-stats-row tabular-nums">' +
          '<span>' + members.length + ' member' + (members.length === 1 ? "" : "s") + '</span>' +
          '<span id="grpStatPosts"></span><span id="grpStatResources"></span>' +
          (membership ? '<span>Role: ' + escapeHtml(membership.role || "member") + '</span>' : '') +
          '</div></div></div>' +
          '<div class="grp-header-actions">' +
          (isMember
            ? '<button class="btn btn-outline btn-sm" type="button" id="btnLeaveGrp">Leave</button>'
            : '<button class="btn btn-primary btn-sm" type="button" onclick="joinGroupAct(\'' + escapeHtml(groupId) + '\')">' + (g.requires_approval ? "Request to join" : "Join community") + '</button>') +
          '<button class="btn btn-outline btn-sm" type="button" id="btnShareGroup">' + composerIcon("copy") + ' <span>Copy link</span></button>' +
          '<a class="btn btn-outline btn-sm" href="' + escapeHtml(groupAppUrl) + '">' + composerIcon("external") + ' <span>Open in app</span></a>' +
          (rulesText ? '<button class="btn btn-outline btn-sm" type="button" id="btnToggleRules">' + composerIcon("shield") + ' <span>Rules</span></button>' : '') +
          '</div>' +
          (rulesText ? '<div id="grpRulesDrawer" class="grp-rules-drawer" style="display:none"><strong>Community guidelines</strong><p>' + formatPostContent(rulesText) + '</p></div>' : '') +
          '</section>';

        if (!isMember) {
          contentArea.innerHTML = heroHtml +
            '<div class="card group-locked" style="margin-top:1rem">' +
            '<div class="grp-locked-icon">' + composerIcon("lock") + '</div>' +
            '<h3>Members only</h3>' +
            '<p>Join this community to view posts, videos, shared resources, and polls.</p>' +
            '<button class="btn btn-primary btn-sm" type="button" onclick="joinGroupAct(\'' + escapeHtml(groupId) + '\')">' +
            (g.requires_approval ? "Request membership" : "Join to enter") + '</button></div>';
          var sb0 = document.getElementById("btnShareGroup");
          if (sb0) sb0.onclick = function () { copyTextToClipboard(shareUrl, "Group link copied"); };
          var rb0 = document.getElementById("btnToggleRules");
          if (rb0) rb0.onclick = function () {
            var d = document.getElementById("grpRulesDrawer");
            if (d) d.style.display = d.style.display === "none" ? "block" : "none";
          };
          return;
        }

        contentArea.innerHTML = heroHtml +
          '<div class="group-tabs" id="groupTabsBar" role="tablist">' +
          '<button type="button" data-tab="posts">Posts</button>' +
          '<button type="button" data-tab="polls">Polls</button>' +
          '<button type="button" data-tab="resources">Resources</button>' +
          '<button type="button" data-tab="members">Members</button>' +
          '<button type="button" data-tab="invite">Invite</button>' +
          (isAdmin ? '<button type="button" data-tab="requests" id="tabReqBtn">Requests</button>' : "") +
          (isAdmin ? '<button type="button" data-tab="settings">Settings</button>' : "") +
          '</div><div id="groupTabContent"><div class="empty-state">Loading…</div></div>';

        var sb = document.getElementById("btnShareGroup");
        if (sb) sb.onclick = function () {
          if (navigator.share) {
            navigator.share({ title: g.name, text: g.description || "Join this Stude-Co community", url: shareUrl }).catch(function () {});
          } else {
            copyTextToClipboard(shareUrl, "Group link copied");
          }
        };
        var lb = document.getElementById("btnLeaveGrp");
        if (lb) lb.onclick = function () { leaveGroupAct(groupId); };
        var rb = document.getElementById("btnToggleRules");
        if (rb) rb.onclick = function () {
          var d = document.getElementById("grpRulesDrawer");
          if (d) d.style.display = d.style.display === "none" ? "block" : "none";
        };

        var dataRes = await Promise.all([
          isAdmin ? StudeCoDB.getJoinRequests(groupId).catch(function () { return []; }) : Promise.resolve([]),
          StudeCoDB.getPosts({ groupId: groupId, limit: 40 }).catch(function () { return []; }),
          StudeCoDB.getResources({ groupId: groupId }).catch(function () { return []; }),
          StudeCoDB.getFeatureFlags().catch(function () { return {}; }),
          StudeCoDB.getResourceBookmarkIds ? StudeCoDB.getResourceBookmarkIds().catch(function () { return {}; }) : Promise.resolve({})
        ]);
        var requests = dataRes[0] || [];
        var posts = dataRes[1] || [];
        var resources = dataRes[2] || [];
        var flags = dataRes[3] || {};
        var savedResMap = dataRes[4] || {};
        var postIds = posts.map(function (p) { return p.id; }).filter(Boolean);
        var rxBm = await Promise.all([
          postIds.length ? StudeCoDB.getMyReactionMap(postIds).catch(function () { return {}; }) : Promise.resolve({}),
          postIds.length ? StudeCoDB.getBookmarkMap(postIds).catch(function () { return {}; }) : Promise.resolve({})
        ]);
        var reactionMap = rxBm[0] || {};
        var bookmarkMap = rxBm[1] || {};

        var stP = document.getElementById("grpStatPosts");
        var stR = document.getElementById("grpStatResources");
        if (stP) stP.textContent = " · " + posts.length + " post" + (posts.length === 1 ? "" : "s");
        if (stR) stR.textContent = " · " + resources.length + " resource" + (resources.length === 1 ? "" : "s");
        var reqBtn = document.getElementById("tabReqBtn");
        if (reqBtn && requests.length) reqBtn.textContent = "Requests (" + requests.length + ")";

        function setTabLabels() {
          var bar = document.getElementById("groupTabsBar");
          if (!bar) return;
          var bp = bar.querySelector('[data-tab="posts"]');
          var br = bar.querySelector('[data-tab="resources"]');
          var bm = bar.querySelector('[data-tab="members"]');
          if (bp) bp.textContent = "Posts" + (posts.length ? " (" + posts.length + ")" : "");
          if (br) br.textContent = "Resources" + (resources.length ? " (" + resources.length + ")" : "");
          if (bm) bm.textContent = "Members" + (members.length ? " (" + members.length + ")" : "");
        }
        setTabLabels();

        var allowPostUploads = flags.uploads_posts !== false;
        var allowResUploads = flags.uploads_resources !== false;

        function launchGroupComposer(mode) {
          openPostComposerModal({
            groupId: groupId,
            groupName: g.name,
            allowUploads: allowPostUploads,
            initialMode: mode || "text",
            onPublished: function () { openGroup(groupId, "posts"); }
          });
        }

        function showTab(tab) {
          document.querySelectorAll("#groupTabsBar button").forEach(function (b) {
            b.classList.toggle("active", b.dataset.tab === tab);
          });
          var box = document.getElementById("groupTabContent");
          if (!box) return;

          if (tab === "posts") {
            box.innerHTML =
              '<div class="grp-composer-launch">' +
              '<div class="grp-launch-top">' +
              avatarHtml(user.avatar_url, user.fullName || user.email, "sm") +
              '<button type="button" class="grp-launch-input" id="gOpenComposerText">Share an update, question, video, or link with ' + escapeHtml(g.name || "this group") + '…</button>' +
              '</div>' +
              '<div class="grp-launch-tools">' +
              (allowPostUploads ? '<button type="button" class="pc-tool-btn" id="gOpenPhoto">' + composerIcon("image") + '<span>Photo</span></button>' : '') +
              (allowPostUploads ? '<button type="button" class="pc-tool-btn" id="gOpenVideo">' + composerIcon("video") + '<span>Video</span></button>' : '') +
              '<button type="button" class="pc-tool-btn" id="gOpenLink">' + composerIcon("link") + '<span>Link</span></button>' +
              '<button type="button" class="btn btn-primary btn-sm" id="gOpenComposerBtn" style="margin-left:auto">Create post</button>' +
              '</div></div>' +
              '<div class="grp-feed-controls">' +
              '<div class="group-type-filters" id="gPostTypeFilters" style="margin:0">' +
              '<button type="button" class="seg-tab active" data-gpt="all">All</button>' +
              '<button type="button" class="seg-tab" data-gpt="discussion">Discussions</button>' +
              '<button type="button" class="seg-tab" data-gpt="question">Questions</button>' +
              '<button type="button" class="seg-tab" data-gpt="resource">Resources</button>' +
              '<button type="button" class="seg-tab" data-gpt="update">Updates</button></div>' +
              '<select id="gPostSort" class="pc-vis-select" aria-label="Sort posts"><option value="latest">Latest</option><option value="popular">Most liked</option></select>' +
              '</div>' +
              '<div id="groupFeedList" class="feed-list"></div>';

            var gActiveType = "all";
            var gSortEl = document.getElementById("gPostSort");
            function paintGroupFeed() {
              var feedWrap = document.getElementById("groupFeedList");
              if (!feedWrap) return;
              var sortBy = gSortEl ? gSortEl.value : "latest";
              var filtered = (posts || []).filter(function (p) {
                if (gActiveType === "all") return true;
                return postTypeMeta(p.post_type).key === gActiveType;
              }).slice();
              filtered.sort(function (a, b) {
                if (sortBy === "popular") return (Number(b.likes_count) || 0) - (Number(a.likes_count) || 0);
                return new Date(b.created_at || 0) - new Date(a.created_at || 0);
              });
              if (!filtered.length) {
                feedWrap.innerHTML = '<div class="empty-state"><p>' + (posts.length ? "No posts of this type yet." : "No posts in this community yet. Start the conversation!") + '</p>' +
                  '<button type="button" class="btn btn-primary btn-sm" id="gEmptyPostBtn">Create first post</button></div>';
                var eb = document.getElementById("gEmptyPostBtn");
                if (eb) eb.onclick = function () { launchGroupComposer("text"); };
                return;
              }
              renderFeedPosts(feedWrap, filtered, {
                reactions: reactionMap,
                bookmarks: bookmarkMap,
                canModerate: isAdmin,
                groupId: groupId
              });
            }
            paintGroupFeed();
            document.getElementById("gOpenComposerText").onclick = function () { launchGroupComposer("text"); };
            document.getElementById("gOpenComposerBtn").onclick = function () { launchGroupComposer("text"); };
            document.getElementById("gOpenLink").onclick = function () { launchGroupComposer("link"); };
            var gop = document.getElementById("gOpenPhoto");
            if (gop) gop.onclick = function () { launchGroupComposer("image"); };
            var gov = document.getElementById("gOpenVideo");
            if (gov) gov.onclick = function () { launchGroupComposer("video"); };
            document.querySelectorAll("#gPostTypeFilters .seg-tab").forEach(function (t) {
              t.onclick = function () {
                gActiveType = t.getAttribute("data-gpt") || "all";
                document.querySelectorAll("#gPostTypeFilters .seg-tab").forEach(function (b) { b.classList.toggle("active", b === t); });
                paintGroupFeed();
              };
            });
            if (gSortEl) gSortEl.onchange = paintGroupFeed;

          } else if (tab === "resources") {
            box.innerHTML =
              '<div class="card grp-res-head">' +
              '<div><h3 style="margin:0;font-size:1rem">Shared resources</h3><p class="comm-meta">Upload PDFs, slides, past papers, images, or attach study links for this group.</p></div>' +
              '<button type="button" class="btn btn-primary btn-sm" id="grToggleForm">' + composerIcon("upload") + ' <span>Add resource</span></button></div>' +
              '<div id="grForm" class="card friendly-form" style="display:none;margin-bottom:1rem">' +
              '<div class="form-row"><div class="form-group"><label>Title</label><input id="grTitle" placeholder="e.g. Week 4 lecture slides"></div>' +
              '<div class="form-group"><label>Subject / topic</label><input id="grSubject" placeholder="e.g. Organic Chemistry"></div></div>' +
              '<div class="form-row"><div class="form-group"><label>Type</label><select id="grType"><option value="notes">Lecture notes</option><option value="past_paper">Past paper</option><option value="guide">Study guide</option><option value="slides">Slides</option><option value="other">Other</option></select></div>' +
              '<div class="form-group"><label>External link (optional)</label><input id="grLink" type="url" inputmode="url" placeholder="https://…"></div></div>' +
              '<div class="form-group"><label>Description</label><textarea id="grDesc" rows="2" placeholder="What does this resource cover?"></textarea></div>' +
              (allowResUploads ? '<div class="form-group"><label>File (PDF, Office, CSV, TXT, or image — max 20 MB)</label><input type="file" id="grFile" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.rtf"><div id="grFilePrev" class="upload-inline-status" style="display:none"></div></div>' : '') +
              '<div id="grErr" class="inline-upload-error" role="alert" style="display:none"></div>' +
              '<div id="grProg" class="upload-progress-wrap" style="display:none"><div class="upload-progress-label">Preparing upload…</div><div class="upload-progress-track"><div class="upload-progress-fill" style="width:0%"></div></div></div>' +
              '<div style="display:flex;gap:0.5rem"><button type="button" class="btn btn-sm btn-primary" id="grAdd">Publish resource</button><button type="button" class="btn btn-sm btn-outline" id="grCancel">Cancel</button></div></div>' +
              '<div id="grList" class="resource-grid">' +
              ((resources || []).length
                ? resources.map(function (r) { return resourceCardHtml(r, { savedMap: savedResMap }); }).join("")
                : '<div class="empty-state"><p>No resources shared in this group yet.</p></div>') +
              '</div>';

            bindResourceCardActions(document.getElementById("grList"), {
              savedMap: savedResMap,
              onDeleted: function () { openGroup(groupId, "resources"); }
            });
            document.getElementById("grToggleForm").onclick = function () {
              var f = document.getElementById("grForm");
              f.style.display = f.style.display === "none" ? "block" : "none";
            };
            document.getElementById("grCancel").onclick = function () {
              document.getElementById("grForm").style.display = "none";
            };
            var grFileEl = document.getElementById("grFile");
            var grFilePrev = document.getElementById("grFilePrev");
            if (grFileEl && grFilePrev) {
              grFileEl.onchange = function () {
                var f = grFileEl.files && grFileEl.files[0];
                if (!f) { grFilePrev.style.display = "none"; return; }
                grFilePrev.style.display = "block";
                grFilePrev.textContent = "Selected: " + f.name + " (" + formatFileSizeSafe(f.size) + ")";
              };
            }
            document.getElementById("grAdd").onclick = async function () {
              var btn = document.getElementById("grAdd");
              var errEl = document.getElementById("grErr");
              var progEl = document.getElementById("grProg");
              var title = document.getElementById("grTitle").value.trim();
              setInlineError(errEl, "");
              if (!title) { setInlineError(errEl, "Title is required."); return; }
              btn.disabled = true; btn.classList.add("is-loading");
              try {
                var rawLink = document.getElementById("grLink").value.trim();
                var fileUrl = rawLink ? normalizeLinkInput(rawLink) : null;
                var fileType = null, fileSize = null, mime = null;
                var f = grFileEl && grFileEl.files && grFileEl.files[0];
                if (f) {
                  setProgressBar(progEl, 5, "Preparing file upload…");
                  var up = await StudeCoDB.uploadResourceFile(f, {
                    onProgress: function (pct) { setProgressBar(progEl, pct, "Uploading resource… " + pct + "%"); }
                  });
                  fileUrl = up.url; fileType = up.mime; fileSize = up.size; mime = up.mime;
                }
                setProgressBar(progEl, 100, "Publishing resource…");
                await StudeCoDB.createResource({
                  title: title,
                  subject: document.getElementById("grSubject").value.trim(),
                  description: document.getElementById("grDesc").value.trim(),
                  resource_type: document.getElementById("grType").value,
                  file_url: fileUrl,
                  file_type: fileType,
                  mime_type: mime,
                  file_size: fileSize,
                  visibility: "institution",
                  groupId: groupId
                });
                toast("Resource added", "success");
                openGroup(groupId, "resources");
              } catch (e) {
                setProgressBar(progEl, null);
                setInlineError(errEl, (e && e.message) || "Could not add resource.");
              } finally {
                btn.disabled = false; btn.classList.remove("is-loading");
              }
            };

          } else if (tab === "polls") {
            box.innerHTML = '<div class="empty-state">Loading polls…</div>';
            (async function () {
              try {
                var polls = await StudeCoDB.getGroupPolls(groupId);
                box.innerHTML =
                  '<div class="card grp-res-head">' +
                  '<div><h3 style="margin:0;font-size:1rem">Group polls</h3><p class="comm-meta">Vote on study schedules, revision topics, and group decisions.</p></div>' +
                  '<button type="button" class="btn btn-primary btn-sm" id="pollToggleForm">' + composerIcon("plus") + ' <span>New poll</span></button></div>' +
                  '<div id="pollForm" class="card friendly-form" style="display:none;margin-bottom:1rem">' +
                  '<div class="form-group"><label>Question</label><input id="pollQ" placeholder="e.g. Best time for our revision session?"></div>' +
                  '<div class="form-group"><label>Options (one per line, min 2)</label><textarea id="pollOpts" rows="3" placeholder="Tuesday 14:00\nWednesday 16:00\nFriday 10:00"></textarea></div>' +
                  '<div id="pollErr" class="inline-upload-error" role="alert" style="display:none"></div>' +
                  '<div style="display:flex;gap:0.5rem"><button type="button" class="btn btn-primary btn-sm" id="pollCreate">Create poll</button><button type="button" class="btn btn-outline btn-sm" id="pollCancel">Cancel</button></div></div>' +
                  '<div id="pollList" class="poll-list"></div>';
                document.getElementById("pollToggleForm").onclick = function () {
                  var pf = document.getElementById("pollForm");
                  pf.style.display = pf.style.display === "none" ? "block" : "none";
                };
                document.getElementById("pollCancel").onclick = function () {
                  document.getElementById("pollForm").style.display = "none";
                };
                function renderPollCards(list) {
                  var el = document.getElementById("pollList");
                  if (!el) return;
                  if (!list.length) {
                    el.innerHTML = '<div class="empty-state"><p>No polls yet. Create the first one to gather feedback.</p></div>';
                    return;
                  }
                  el.innerHTML = list.map(function (p) {
                    var opts = p.options || [];
                    var total = p.totalVotes || 0;
                    var optsHtml = opts.map(function (o, i) {
                      var cnt = (p.voteCounts && p.voteCounts[i]) || 0;
                      var pct = total ? Math.round((cnt / total) * 100) : 0;
                      var voted = p.myVote === i;
                      return '<button type="button" class="poll-option' + (voted ? " voted" : "") + '" data-pid="' + escapeHtml(p.id) + '" data-idx="' + i + '">' +
                        '<div class="poll-option-row"><span class="poll-option-label">' + escapeHtml(o) + (voted ? " · Your vote" : "") + '</span>' +
                        '<span class="poll-option-pct tabular-nums">' + pct + '% (' + cnt + ')</span></div>' +
                        '<span class="poll-option-bar"><i style="width:' + pct + '%"></i></span></button>';
                    }).join("");
                    return '<article class="card poll-card">' +
                      '<div class="poll-kicker tabular-nums">' + total + ' vote' + (total === 1 ? "" : "s") +
                      (p.creator && p.creator.full_name ? " · Asked by " + escapeHtml(p.creator.full_name) : "") +
                      (p.is_closed ? " · Closed" : "") + '</div>' +
                      '<h3 class="poll-question">' + escapeHtml(p.question) + '</h3>' + optsHtml + '</article>';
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
                  var pe = document.getElementById("pollErr");
                  setInlineError(pe, "");
                  if (!q || opts.length < 2) { setInlineError(pe, "Enter a question and at least 2 options."); return; }
                  try {
                    await StudeCoDB.createGroupPoll(groupId, q, opts);
                    toast("Poll created", "success");
                    showTab("polls");
                  } catch (e) { setInlineError(pe, e.message || "Could not create poll."); }
                };
              } catch (e) {
                box.innerHTML = '<div class="empty-state"><p>Could not load polls right now.</p></div>';
              }
            })();

          } else if (tab === "invite") {
            box.innerHTML = '<div class="card"><h3 style="margin:0 0 0.35rem">Invite connections</h3>' +
              '<p class="comm-meta" style="margin:0 0 1rem">Select friends who are not yet in this community.</p>' +
              '<div id="inviteFriendsList"><div class="empty-state">Loading connections…</div></div>' +
              '<button type="button" class="btn btn-primary btn-sm" id="btnSendInvites" style="margin-top:0.85rem" disabled>Send invitations</button></div>';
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
                  list.innerHTML = '<p class="comm-meta">All of your connections are already members, or you have no connections to invite yet.</p>';
                  return;
                }
                list.innerHTML = candidates.map(function (f) {
                  var person = f.friend || f.user || f;
                  var id = person.id || f.id;
                  var name = person.full_name || "Student";
                  return '<label class="invite-friend-row">' +
                    '<input type="checkbox" class="invite-check" value="' + escapeHtml(id) + '">' +
                    avatarHtml(person.avatar_url, name, "sm") +
                    '<span>' + escapeHtml(name) + '</span></label>';
                }).join("");
                var sendBtn = document.getElementById("btnSendInvites");
                sendBtn.disabled = false;
                sendBtn.onclick = async function () {
                  var ids = Array.prototype.map.call(list.querySelectorAll(".invite-check:checked"), function (c) { return c.value; });
                  if (!ids.length) return toast("Select at least one person", "error");
                  try {
                    await StudeCoDB.inviteFriendsToGroup(groupId, ids);
                    toast("Invitations sent", "success");
                    showTab("invite");
                  } catch (e) { toast(e.message, "error"); }
                };
              } catch (e) {
                var il = document.getElementById("inviteFriendsList");
                if (il) il.innerHTML = '<p class="comm-meta">Could not load connections.</p>';
              }
            })();

          } else if (tab === "members") {
            box.innerHTML =
              '<div class="comm-toolbar" style="margin-bottom:0.85rem">' +
              '<div class="comm-search-wrap">' + composerIcon("search") +
              '<input id="memberSearch" type="search" placeholder="Search members by name or programme…" autocomplete="off"></div></div>' +
              '<div id="membersListWrap"></div>';
            function renderMemberRows(q) {
              var wrap = document.getElementById("membersListWrap");
              if (!wrap) return;
              var needle = (q || "").trim().toLowerCase();
              var filtered = members.filter(function (m) {
                if (!needle) return true;
                var u = m.user || {};
                return ((u.full_name || "") + " " + (u.programme || "") + " " + (m.role || "")).toLowerCase().indexOf(needle) >= 0;
              });
              if (!filtered.length) {
                wrap.innerHTML = '<div class="empty-state"><p>No members match your search.</p></div>';
                return;
              }
              var staff = filtered.filter(function (m) { return m.role === "admin" || m.role === "moderator"; });
              var regular = filtered.filter(function (m) { return m.role !== "admin" && m.role !== "moderator"; });
              function rowHtml(m) {
                var u = m.user || {};
                var uid = u.id || "";
                var roleLabel = m.role === "admin" ? "Admin" : (m.role === "moderator" ? "Moderator" : "Member");
                var sub = [u.programme, u.institution ? instLabel(u.institution) : "", roleLabel].filter(Boolean).join(" · ");
                var canManage = isAdmin && uid && uid !== user.id && membership.role === "admin";
                return '<div class="member-row">' +
                  '<div class="member-row-main" onclick="viewProfile(\'' + escapeHtml(uid) + '\')">' +
                  avatarHtml(u.avatar_url, u.full_name) +
                  '<div style="min-width:0;flex:1"><div class="member-name">' + escapeHtml(u.full_name || "Student") + verifiedBadgeHtml(u) + '</div>' +
                  '<div class="comm-meta">' + escapeHtml(sub) + '</div></div></div>' +
                  (canManage
                    ? '<div class="member-actions">' +
                      (m.role === "moderator"
                        ? '<button type="button" class="btn btn-sm btn-outline" onclick="setMemberRoleAct(\'' + escapeHtml(groupId) + '\',\'' + escapeHtml(uid) + '\',\'member\')">Remove mod</button>'
                        : (m.role !== "admin" ? '<button type="button" class="btn btn-sm btn-outline" onclick="setMemberRoleAct(\'' + escapeHtml(groupId) + '\',\'' + escapeHtml(uid) + '\',\'moderator\')">Make mod</button>' : "")) +
                      '<button type="button" class="btn btn-sm btn-outline" onclick="removeMemberAct(\'' + escapeHtml(groupId) + '\',\'' + escapeHtml(uid) + '\')">Remove</button></div>'
                    : '') +
                  '</div>';
              }
              var out = "";
              if (staff.length) out += '<div class="card member-group-card"><h4 class="member-group-title">Admins &amp; moderators (' + staff.length + ')</h4>' + staff.map(rowHtml).join("") + '</div>';
              if (regular.length) out += '<div class="card member-group-card"><h4 class="member-group-title">Members (' + regular.length + ')</h4>' + regular.map(rowHtml).join("") + '</div>';
              wrap.innerHTML = out;
            }
            renderMemberRows("");
            document.getElementById("memberSearch").oninput = function () { renderMemberRows(this.value); };

          } else if (tab === "requests") {
            box.innerHTML = requests.length ? ('<div class="card member-group-card">' + requests.map(function (r) {
              return '<div class="member-row">' +
                '<div class="member-row-main">' + avatarHtml(r.user && r.user.avatar_url, r.user && r.user.full_name) +
                '<div><strong>' + escapeHtml((r.user && r.user.full_name) || "Student") + '</strong>' +
                '<div class="comm-meta">' + escapeHtml((r.user && r.user.programme) || "Requested to join") + '</div></div></div>' +
                '<div class="member-actions">' +
                '<button type="button" class="btn btn-sm btn-primary" onclick="approveReq(\'' + escapeHtml(r.id) + '\',\'' + escapeHtml(groupId) + '\',\'' + escapeHtml(r.user.id) + '\',true)">Approve</button>' +
                '<button type="button" class="btn btn-sm btn-outline" onclick="approveReq(\'' + escapeHtml(r.id) + '\',\'' + escapeHtml(groupId) + '\',\'' + escapeHtml(r.user.id) + '\',false)">Reject</button></div></div>';
            }).join("") + '</div>') : '<div class="empty-state"><p>No pending join requests.</p></div>';

          } else if (tab === "settings" && isAdmin) {
            box.innerHTML = '<div class="card friendly-form"><h3 style="margin-bottom:0.75rem">Community settings</h3>' +
              '<div class="form-group"><label>Community photo</label>' +
              '<div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.35rem">' +
              groupMonogramHtml(g, "group-avatar-circle") +
              '<label class="btn btn-outline btn-sm" style="cursor:pointer;margin:0">Upload photo<input type="file" id="gsAvatar" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/*" style="display:none"></label></div>' +
              '<div id="gsAvatarStatus" class="upload-inline-status" style="display:none"></div></div>' +
              '<div class="form-group"><label>Name</label><input id="gsName" value="' + escapeHtml(g.name || "") + '"></div>' +
              '<div class="form-group"><label>Description</label><textarea id="gsDesc" rows="3">' + escapeHtml(g.description || "") + '</textarea></div>' +
              '<div class="form-group"><label>Community rules</label><textarea id="gsRules" rows="3">' + escapeHtml(g.rules || "") + '</textarea></div>' +
              '<label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.65rem"><input type="checkbox" id="gsApproval" ' + (g.requires_approval ? "checked" : "") + '> Require approval to join</label>' +
              '<label style="display:flex;align-items:center;gap:0.5rem;margin-bottom:1rem"><input type="checkbox" id="gsPrivate" ' + (g.is_private ? "checked" : "") + '> Private community</label>' +
              '<button type="button" class="btn btn-primary btn-sm" id="gsSave">Save settings</button></div>';
            document.getElementById("gsAvatar").onchange = async function () {
              var inputEl = this;
              var file = inputEl.files && inputEl.files[0];
              if (!file) return;
              var st = document.getElementById("gsAvatarStatus");
              try {
                if (st) { st.style.display = "block"; st.className = "upload-inline-status"; st.textContent = "Uploading group photo…"; }
                await StudeCoDB.uploadGroupAvatar(groupId, file, {
                  onProgress: function (pct) { if (st) st.textContent = "Uploading group photo… " + pct + "%"; }
                });
                toast("Group photo updated", "success");
                openGroup(groupId, "settings");
              } catch (e) {
                var msg = (e && e.message) || "Group photo upload failed.";
                if (st) { st.style.display = "block"; st.className = "upload-inline-status is-err"; st.textContent = msg; }
                toast(msg, "error");
              } finally {
                inputEl.value = "";
              }
            };
            document.getElementById("gsSave").onclick = async function () {
              try {
                await StudeCoDB.updateGroupInfo(groupId, {
                  name: document.getElementById("gsName").value.trim(),
                  description: document.getElementById("gsDesc").value.trim(),
                  rules: document.getElementById("gsRules").value.trim(),
                  requires_approval: document.getElementById("gsApproval").checked,
                  is_private: document.getElementById("gsPrivate").checked
                });
                toast("Settings saved", "success");
                openGroup(groupId, "settings");
              } catch (e) { toast(e.message, "error"); }
            };
          }
        }
        document.querySelectorAll("#groupTabsBar button").forEach(function (b) {
          b.onclick = function () { showTab(b.dataset.tab); };
        });
        showTab(initialTab || "posts");
      } catch (e) {
        contentArea.innerHTML = '<div class="card"><p>Failed to load community.</p><button class="btn btn-outline btn-sm" type="button" onclick="navigate(\'communities\')">Back</button></div>';
      }
    };

    window.leaveGroupAct = async function (id) {
      try { await StudeCoDB.leaveGroup(id); toast("Left group", "success"); navigate("communities"); }
      catch (e) { toast(e.message, "error"); }
    };
    window.removeMemberAct = async function (gid, uid) {
      if (!confirm("Remove this member?")) return;
      try { await StudeCoDB.removeMember(gid, uid); toast("Member removed", "success"); openGroup(gid, "members"); }
      catch (e) { toast(e.message, "error"); }
    };
    window.setMemberRoleAct = async function (gid, uid, role) {
      try {
        await StudeCoDB.setMemberRole(gid, uid, role);
        toast(role === "moderator" ? "Promoted to moderator" : role === "admin" ? "Promoted to admin" : "Role updated", "success");
        openGroup(gid, "members");
      } catch (e) { toast(e.message, "error"); }
    };
    window.approveReq = async function (rid, gid, uid, ok) {
      try { await StudeCoDB.approveJoinRequest(rid, gid, uid, ok); toast(ok ? "Approved" : "Rejected", "success"); openGroup(gid, "requests"); }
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
            el.innerHTML = formatPostContent(m.content || "") + (m.edited_at ? ' <span class="msg-edited">(edited)</span>' : "");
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
        var attUrl = safeUrl(m.attachment_url, "");
        if (attUrl && attUrl !== "#") {
          if (m.attachment_type === "video" || isVideoMediaUrl(attUrl)) {
            att = '<div class="msg-att"><video src="' + escapeHtml(attUrl) + '" controls playsinline preload="metadata" style="max-width:260px;max-height:240px;border-radius:10px;display:block"></video></div>';
          } else if (m.attachment_type === "image") {
            att = '<div class="msg-att"><button type="button" class="feed-image-btn msg-att-img-btn" data-src="' + escapeHtml(attUrl) + '"><img src="' + escapeHtml(attUrl) + '" alt="Attachment" loading="lazy"></button></div>';
          } else {
            att = '<div class="msg-att"><a class="post-link" href="' + escapeHtml(attUrl) + '" target="_blank" rel="noopener noreferrer">Open attachment</a></div>';
          }
        }
      }
      var row = document.createElement("div");
      row.className = "msg-row" + (mine ? " mine" : " theirs");
      row.setAttribute("data-mid", m.id);
      row.innerHTML =
        (!mine ? '<div class="msg-row-avatar">' + avatarHtml(m.sender && m.sender.avatar_url, m.sender && m.sender.full_name, "sm") + "</div>" : "") +
        '<div class="msg-bubble">' +
        (!mine ? '<div class="msg-sender">' + escapeHtml((m.sender && m.sender.full_name) || "") + "</div>" : "") +
        '<div class="msg-text">' + formatPostContent(m.content || "") +
        (m.edited_at ? ' <span class="msg-edited">(edited)</span>' : "") + "</div>" +
        att +
        '<div class="msg-time">' + timeAgo(m.created_at) + "</div></div>";
      var imgBtn = row.querySelector(".msg-att-img-btn");
      if (imgBtn) imgBtn.onclick = function () { openMediaLightbox(imgBtn.getAttribute("data-src"), false); };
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
        '<div id="chatMessages" class="msg-thread"><div class="msg-empty-hero"><h3>Your messages</h3><p>Pick a chat on the left, or message someone from their profile.</p></div></div>' +
        '<div id="msgAttachmentPreview" class="msg-att-preview" style="display:none"></div>' +
        '<div id="chatInputBar" class="msg-composer" hidden>' +
        '<label class="msg-attach" title="Attach photo, video, PDF, or document"><input type="file" id="msgFile" accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.rtf"><span>+</span></label>' +
        '<input id="msgInput" type="text" placeholder="Write a message…" autocomplete="off">' +
        '<button class="btn btn-primary msg-send" id="sendMsg" type="button">Send</button></div>' +
        '</section></div>';
      loadConversations();
      applyUploadFlagsIn(contentArea);
      var msgFileEl = document.getElementById("msgFile");
      var msgAttPrev = document.getElementById("msgAttachmentPreview");
      if (msgFileEl && msgAttPrev) {
        msgFileEl.onchange = function () {
          var f = msgFileEl.files && msgFileEl.files[0];
          if (!f) { msgAttPrev.style.display = "none"; msgAttPrev.innerHTML = ""; return; }
          msgAttPrev.style.display = "flex";
          msgAttPrev.innerHTML = '<span class="msg-att-chip">' + escapeHtml(f.name) + ' · ' + formatFileSizeSafe(f.size) + '</span>' +
            '<button type="button" class="btn btn-sm btn-outline" id="clearMsgFile">Remove</button>';
          document.getElementById("clearMsgFile").onclick = function () {
            msgFileEl.value = "";
            msgAttPrev.style.display = "none";
            msgAttPrev.innerHTML = "";
          };
        };
      }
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
      // Optimistic bubble (also shown for attachment-only uploads!)
      var box = document.getElementById("chatMessages");
      var msgAttPrev = document.getElementById("msgAttachmentPreview");
      var tempTimeEl = null;
      if (box && (text || file)) {
        var temp = document.createElement("div");
        temp.className = "msg-row mine";
        temp.innerHTML = '<div class="msg-bubble"><div class="msg-text">' +
          (text ? formatPostContent(text) : escapeHtml("Sending attachment: " + (file && file.name || ""))) +
          '</div><div class="msg-time">Sending…</div></div>';
        tempTimeEl = temp.querySelector(".msg-time");
        box.appendChild(temp);
        box.scrollTop = box.scrollHeight;
      }
      try {
        var attachment = null;
        if (file) {
          attachment = await StudeCoDB.uploadMessageAttachment(file, {
            onProgress: function (pct) {
              if (tempTimeEl) tempTimeEl.textContent = "Uploading… " + pct + "%";
            }
          });
          fileInput.value = "";
          if (msgAttPrev) { msgAttPrev.style.display = "none"; msgAttPrev.innerHTML = ""; }
        }
        var sent = await StudeCoDB.sendMessage(activeConv, text, attachment);
        // Do NOT full-reload conversation (that caused flashing). Realtime INSERT appends the bubble.
        // Just clean optimistic "Sending…" rows; realtime will add the real message.
        if (box && sent && sent.id) {
          box.querySelectorAll(".msg-row.mine").forEach(function (row) {
            if (!row.getAttribute("data-mid")) {
              row.remove();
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
      var savedMap = {};
      var allResources = [];
      var activeRType = "all";
      var activeDeck = "all";

      function loadFlashcards() {
        try {
          var arr = JSON.parse(localStorage.getItem(cardsKey) || "[]");
          return Array.isArray(arr) ? arr : [];
        } catch (e) { return []; }
      }
      function saveFlashcards(arr) {
        try { localStorage.setItem(cardsKey, JSON.stringify(arr)); } catch (e) {}
      }
      function countWords(text) {
        var s = String(text || "").trim();
        return s ? s.split(/\s+/).length : 0;
      }

      contentArea.innerHTML =
        '<div class="hub-hero">' +
        '<div class="hub-hero-copy"><h2>Study Hub</h2>' +
        '<p>Lecture notes, past papers, slide decks, flashcards, focus timer, and revision notes in one workspace.</p></div>' +
        '<button class="btn btn-primary btn-sm" id="btnNewResource" type="button">' + composerIcon("upload") + ' <span>Upload resource</span></button></div>' +
        '<div class="hub-stats-strip" id="studyStats">' +
        '<button type="button" class="hub-stat" data-sjump="resources"><strong id="stStatRes">—</strong><span>Resources</span></button>' +
        '<button type="button" class="hub-stat" data-sjump="saved"><strong id="stStatSaved">—</strong><span>Saved</span></button>' +
        '<button type="button" class="hub-stat" data-sjump="flashcards"><strong id="stStatFc">0</strong><span>Flashcards</span></button>' +
        '<button type="button" class="hub-stat" data-sjump="notes"><strong id="stStatNotes">0</strong><span>Note words</span></button>' +
        '</div>' +
        '<div class="segmented-tabs" id="studyTabs" role="tablist">' +
        '<button type="button" class="seg-tab active" data-stab="resources">Resources</button>' +
        '<button type="button" class="seg-tab" data-stab="flashcards">Flashcards</button>' +
        '<button type="button" class="seg-tab" data-stab="focus">Focus timer</button>' +
        '<button type="button" class="seg-tab" data-stab="notes">Quick notes</button>' +
        '</div>' +
        '<div id="studyTabResources">' +
        '<div class="comm-toolbar" style="margin-bottom:0.65rem">' +
        '<div class="comm-search-wrap">' + composerIcon("search") +
        '<input id="rSearch" type="search" placeholder="Search notes, past papers, slides, or keywords…" autocomplete="off"></div>' +
        '<input id="rFilterSubject" class="comm-inline-input" placeholder="Subject" autocomplete="off">' +
        '<select id="rSort" class="pc-vis-select" aria-label="Sort resources">' +
        '<option value="newest">Newest</option><option value="title">Title A–Z</option><option value="largest">Largest file</option></select>' +
        '</div>' +
        '<div class="group-type-filters" id="resourceTypeFilters" role="tablist">' +
        '<button type="button" class="seg-tab active" data-rtype="all">All</button>' +
        '<button type="button" class="seg-tab" data-rtype="notes">Notes</button>' +
        '<button type="button" class="seg-tab" data-rtype="past_paper">Past papers</button>' +
        '<button type="button" class="seg-tab" data-rtype="guide">Guides</button>' +
        '<button type="button" class="seg-tab" data-rtype="slides">Slides</button>' +
        '<button type="button" class="seg-tab" data-rtype="other">Other</button>' +
        '<button type="button" class="seg-tab" data-rtype="saved">Saved</button></div>' +
        '<div id="resourcesList" class="resource-grid"><div class="empty-state">Loading resources…</div></div>' +
        '</div>' +
        '<div id="studyTabFlashcards" style="display:none">' +
        '<div class="card" style="margin-bottom:1rem">' +
        '<div class="form-row"><div class="form-group"><label>Deck</label><input id="fcDeck" placeholder="e.g. Calculus II"></div>' +
        '<div class="form-group"><label>Front (question / prompt)</label><input id="fcFront" placeholder="Define the chain rule"></div></div>' +
        '<div class="form-group"><label>Back (answer)</label><textarea id="fcBack" rows="2" placeholder="If y = f(g(x)), then dy/dx = f\'(g(x)) · g\'(x)"></textarea></div>' +
        '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.5rem">' +
        '<button type="button" class="btn btn-primary btn-sm" id="fcAddBtn">Add flashcard</button>' +
        '<span id="fcSummary" class="mono-stat tabular-nums"></span></div></div>' +
        '<div id="fcDeckFilters" class="group-type-filters" style="margin-bottom:0.85rem"></div>' +
        '<div id="fcGrid" class="flashcard-grid"></div>' +
        '</div>' +
        '<div id="studyTabFocus" style="display:none">' +
        '<div class="card focus-timer-card">' +
        '<div class="focus-modes">' +
        '<button type="button" class="seg-tab active" data-fmode="focus" data-mins="25">Focus · 25m</button>' +
        '<button type="button" class="seg-tab" data-fmode="short" data-mins="5">Short break · 5m</button>' +
        '<button type="button" class="seg-tab" data-fmode="long" data-mins="15">Long break · 15m</button>' +
        '</div>' +
        '<div id="focusClock" class="focus-clock tabular-nums">25:00</div>' +
        '<p id="focusLabel" class="focus-sub">Deep work session</p>' +
        '<div class="focus-controls">' +
        '<button type="button" class="btn btn-primary" id="focusToggleBtn">Start</button>' +
        '<button type="button" class="btn btn-outline" id="focusResetBtn">Reset</button>' +
        '</div></div></div>' +
        '<div id="studyTabNotes" style="display:none">' +
        '<div class="card">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.75rem;flex-wrap:wrap;gap:0.5rem">' +
        '<div><h3 style="margin:0">Quick revision notes</h3><span id="quickNotesStatus" class="comm-meta">Saved on this device</span></div>' +
        '<button type="button" class="btn btn-outline btn-sm" id="btnExportNotes">' + composerIcon("download") + ' <span>Download .txt</span></button></div>' +
        '<textarea id="quickNotesArea" rows="13" style="width:100%;padding:0.9rem;border:1px solid var(--border);border-radius:10px;background:var(--bg);color:var(--text);font-family:inherit;line-height:1.65" placeholder="Capture formulas, lecture takeaways, and exam checkpoints…"></textarea>' +
        '</div></div>';

      function switchStudyTab(target) {
        document.querySelectorAll("#studyTabs .seg-tab").forEach(function (t) {
          t.classList.toggle("active", t.getAttribute("data-stab") === target);
        });
        document.getElementById("studyTabResources").style.display = target === "resources" ? "block" : "none";
        document.getElementById("studyTabFlashcards").style.display = target === "flashcards" ? "block" : "none";
        document.getElementById("studyTabFocus").style.display = target === "focus" ? "block" : "none";
        document.getElementById("studyTabNotes").style.display = target === "notes" ? "block" : "none";
      }
      document.querySelectorAll("#studyTabs .seg-tab").forEach(function (tab) {
        tab.onclick = function () { switchStudyTab(tab.getAttribute("data-stab")); };
      });
      document.querySelectorAll("#studyStats .hub-stat").forEach(function (btn) {
        btn.onclick = function () {
          var t = btn.getAttribute("data-sjump");
          if (t === "saved") {
            switchStudyTab("resources");
            activeRType = "saved";
            document.querySelectorAll("#resourceTypeFilters .seg-tab").forEach(function (c) {
              c.classList.toggle("active", c.getAttribute("data-rtype") === "saved");
            });
            paintResources();
          } else {
            switchStudyTab(t);
          }
        };
      });

      // Upload Resource Modal
      function openUploadResourceModal() {
        if (isFeatureEnabled("uploads_resources") === false) {
          toast("Study Hub uploads are temporarily disabled by the platform admin", "error");
          return;
        }
        var m = openScModal({
          title: "Upload study resource",
          subtitle: "Share PDFs, slides, past papers, spreadsheets, images, or study links (max 20 MB)",
          size: "md",
          bodyHtml:
            '<div class="friendly-form">' +
            '<div class="form-row"><div class="form-group"><label for="rTitle">Title</label><input id="rTitle" placeholder="e.g. Anatomy revision notes"></div>' +
            '<div class="form-group"><label for="rSubject">Subject</label><input id="rSubject" placeholder="e.g. Anatomy"></div></div>' +
            '<div class="form-row"><div class="form-group"><label for="rType">Category</label><select id="rType"><option value="notes">Lecture notes</option><option value="past_paper">Past paper</option><option value="guide">Study guide</option><option value="slides">Slides</option><option value="other">Other</option></select></div>' +
            '<div class="form-group"><label for="rVis">Visibility</label><select id="rVis"><option value="institution">Institution</option><option value="public">Public</option><option value="programme">Programme only</option></select></div></div>' +
            '<div class="form-group"><label for="rDesc">Description</label><textarea id="rDesc" rows="3" placeholder="What does this resource cover? Key topics, exam year, or notes…"></textarea></div>' +
            '<div class="form-group"><label for="rLink">External link (optional)</label><input id="rLink" type="url" inputmode="url" placeholder="https://…"></div>' +
            '<div class="form-group"><label for="rFile">File (PDF, Office, CSV, TXT, or image — max 20 MB)</label>' +
            '<input type="file" id="rFile" accept=".pdf,image/*,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.rtf">' +
            '<div id="rFilePreview" class="upload-inline-status" style="display:none"></div></div>' +
            '<div id="rUploadError" class="inline-upload-error" role="alert" style="display:none"></div>' +
            '<div id="rUploadProgress" class="upload-progress-wrap" style="display:none">' +
            '<div class="upload-progress-label">Preparing upload…</div>' +
            '<div class="upload-progress-track"><div class="upload-progress-fill" style="width:0%"></div></div></div>' +
            '<div class="sc-modal-actions">' +
            '<button class="btn btn-outline btn-sm" type="button" id="cancelResource">Cancel</button>' +
            '<button class="btn btn-primary btn-sm" type="button" id="submitResource">Publish resource</button></div></div>'
        });
        var rFileEl = m.body.querySelector("#rFile");
        var rFilePrev = m.body.querySelector("#rFilePreview");
        var rErrEl = m.body.querySelector("#rUploadError");
        var rProgEl = m.body.querySelector("#rUploadProgress");
        rFileEl.onchange = function () {
          setInlineError(rErrEl, "");
          var f = rFileEl.files && rFileEl.files[0];
          if (!f) { rFilePrev.style.display = "none"; rFilePrev.textContent = ""; return; }
          if (f.size > 20 * 1024 * 1024) {
            setInlineError(rErrEl, "File exceeds 20 MB (" + formatFileSizeSafe(f.size) + ").");
            rFileEl.value = "";
            rFilePrev.style.display = "none";
            return;
          }
          rFilePrev.style.display = "block";
          rFilePrev.className = "upload-inline-status is-ok";
          rFilePrev.textContent = "Ready: " + f.name + " (" + formatFileSizeSafe(f.size) + ")";
        };
        m.body.querySelector("#cancelResource").onclick = function () { m.close(); };
        m.body.querySelector("#submitResource").onclick = async function () {
          var title = m.body.querySelector("#rTitle").value.trim();
          setInlineError(rErrEl, "");
          if (!title) { setInlineError(rErrEl, "Title is required."); return; }
          var btn = m.body.querySelector("#submitResource");
          btn.disabled = true; btn.classList.add("is-loading");
          try {
            var rawRLink = m.body.querySelector("#rLink").value.trim();
            var fileUrl = rawRLink ? normalizeLinkInput(rawRLink) : null;
            var fileType = null, fileSize = null, mime = null;
            var file = rFileEl.files && rFileEl.files[0];
            if (file) {
              setProgressBar(rProgEl, 5, "Preparing file upload…");
              var up = await StudeCoDB.uploadResourceFile(file, {
                onProgress: function (pct) { setProgressBar(rProgEl, pct, "Uploading resource… " + pct + "%"); }
              });
              fileUrl = up.url; fileType = up.mime; fileSize = up.size; mime = up.mime;
            }
            setProgressBar(rProgEl, 100, "Publishing resource…");
            await StudeCoDB.createResource({
              title: title,
              subject: m.body.querySelector("#rSubject").value.trim(),
              description: m.body.querySelector("#rDesc").value.trim(),
              file_url: fileUrl,
              file_type: fileType,
              mime_type: mime,
              file_size: fileSize,
              resource_type: m.body.querySelector("#rType").value,
              visibility: m.body.querySelector("#rVis").value
            });
            m.close();
            toast("Resource published!", "success");
            loadResourcesList();
          } catch (e) {
            setProgressBar(rProgEl, null);
            var msg = (e && e.message) || "Resource upload failed.";
            setInlineError(rErrEl, msg);
            toast(msg, "error");
          } finally {
            btn.disabled = false; btn.classList.remove("is-loading");
          }
        };
      }
      document.getElementById("btnNewResource").onclick = openUploadResourceModal;

      // Flashcards logic
      function renderFlashcards() {
        var grid = document.getElementById("fcGrid");
        var sum = document.getElementById("fcSummary");
        var dfEl = document.getElementById("fcDeckFilters");
        var stFc = document.getElementById("stStatFc");
        if (!grid) return;
        var cards = loadFlashcards();
        var mastered = cards.filter(function (c) { return c.mastered; }).length;
        if (sum) sum.textContent = cards.length + " cards · " + mastered + " mastered";
        if (stFc) stFc.textContent = String(cards.length);
        var deckNames = [];
        cards.forEach(function (c) {
          var d = c.deck || "General";
          if (deckNames.indexOf(d) < 0) deckNames.push(d);
        });
        if (activeDeck !== "all" && deckNames.indexOf(activeDeck) < 0) activeDeck = "all";
        if (dfEl) {
          dfEl.innerHTML = deckNames.length > 1
            ? ('<button type="button" class="seg-tab' + (activeDeck === "all" ? " active" : "") + '" data-deck="all">All decks</button>' +
              deckNames.map(function (d) {
                return '<button type="button" class="seg-tab' + (activeDeck === d ? " active" : "") + '" data-deck="' + escapeHtml(d) + '">' + escapeHtml(d) + '</button>';
              }).join(""))
            : "";
          dfEl.querySelectorAll(".seg-tab").forEach(function (tb) {
            tb.onclick = function () { activeDeck = tb.getAttribute("data-deck") || "all"; renderFlashcards(); };
          });
        }
        var shown = cards.map(function (c, idx) { return { c: c, idx: idx }; }).filter(function (x) {
          return activeDeck === "all" || (x.c.deck || "General") === activeDeck;
        });
        if (!shown.length) {
          grid.innerHTML = '<div class="empty-state"><p>No flashcards yet. Add your first Q/A card above.</p></div>';
          return;
        }
        grid.innerHTML = shown.map(function (item) {
          var c = item.c, i = item.idx;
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
            var arr = loadFlashcards(); var idx = parseInt(b.dataset.idx, 10);
            if (arr[idx]) { arr[idx].flipped = !arr[idx].flipped; saveFlashcards(arr); renderFlashcards(); }
          };
        });
        grid.querySelectorAll(".fc-master").forEach(function (b) {
          b.onclick = function () {
            var arr = loadFlashcards(); var idx = parseInt(b.dataset.idx, 10);
            if (arr[idx]) { arr[idx].mastered = !arr[idx].mastered; saveFlashcards(arr); renderFlashcards(); }
          };
        });
        grid.querySelectorAll(".fc-del").forEach(function (b) {
          b.onclick = function () {
            var arr = loadFlashcards(); arr.splice(parseInt(b.dataset.idx, 10), 1);
            saveFlashcards(arr); renderFlashcards();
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
        if (timerRunning) { clearInterval(timerInterval); timerRunning = false; paintTimer(); return; }
        timerRunning = true; paintTimer();
        timerInterval = setInterval(function () {
          if (!document.getElementById("focusClock")) { clearInterval(timerInterval); return; }
          if (timerSeconds > 0) { timerSeconds -= 1; paintTimer(); }
          else { clearInterval(timerInterval); timerRunning = false; paintTimer(); toast("Session complete. Take a quick stretch.", "success"); }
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
      var stNotesEl = document.getElementById("stStatNotes");
      try { notesArea.value = localStorage.getItem(notesKey) || ""; } catch (e) {}
      if (stNotesEl) stNotesEl.textContent = String(countWords(notesArea.value));
      var notesTimer = null;
      notesArea.oninput = function () {
        if (notesStatus) notesStatus.textContent = "Saving…";
        if (stNotesEl) stNotesEl.textContent = String(countWords(notesArea.value));
        clearTimeout(notesTimer);
        notesTimer = setTimeout(function () {
          try { localStorage.setItem(notesKey, notesArea.value); } catch (e) {}
          if (notesStatus) notesStatus.textContent = "Saved locally · " + countWords(notesArea.value) + " words";
        }, 250);
      };
      document.getElementById("btnExportNotes").onclick = function () {
        var text = notesArea.value || "";
        if (!text.trim()) return toast("Write some notes first", "error");
        try {
          var blob = new Blob([text], { type: "text/plain;charset=utf-8" });
          var a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "studeco-revision-notes.txt";
          document.body.appendChild(a);
          a.click();
          setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 300);
        } catch (e) { toast("Could not download notes", "error"); }
      };

      function updateStudyStats() {
        var stR = document.getElementById("stStatRes");
        var stS = document.getElementById("stStatSaved");
        if (stR) stR.textContent = String(allResources.length);
        if (stS) {
          var cnt = 0;
          Object.keys(savedMap || {}).forEach(function (k) { if (savedMap[k]) cnt++; });
          stS.textContent = String(cnt);
        }
      }

      function paintResources() {
        var list = document.getElementById("resourcesList");
        if (!list) return;
        var q = (document.getElementById("rSearch").value || "").trim().toLowerCase();
        var subj = (document.getElementById("rFilterSubject").value || "").trim().toLowerCase();
        var sortBy = (document.getElementById("rSort").value || "newest");
        var filtered = allResources.filter(function (r) {
          if (activeRType === "saved" && !savedMap[r.id]) return false;
          if (activeRType !== "all" && activeRType !== "saved") {
            if (String(r.resource_type || "other").toLowerCase() !== activeRType) return false;
          }
          if (subj && String(r.subject || "").toLowerCase().indexOf(subj) < 0) return false;
          if (q) {
            var hay = ((r.title || "") + " " + (r.description || "") + " " + (r.subject || "") + " " + ((r.uploader && r.uploader.full_name) || "")).toLowerCase();
            if (hay.indexOf(q) < 0) return false;
          }
          return true;
        }).slice();
        filtered.sort(function (a, b) {
          if (sortBy === "title") return String(a.title || "").localeCompare(String(b.title || ""));
          if (sortBy === "largest") return (Number(b.file_size) || 0) - (Number(a.file_size) || 0);
          return new Date(b.created_at || 0) - new Date(a.created_at || 0);
        });
        if (!filtered.length) {
          list.innerHTML = '<div class="empty-state"><p>' +
            (activeRType === "saved" ? "No saved resources yet. Save any note or paper to keep it here." : "No resources match your filters.") +
            '</p>' + (activeRType !== "all" || q || subj ? '<button type="button" class="btn btn-outline btn-sm" id="resResetBtn">Reset filters</button>' : '') + '</div>';
          var rb = document.getElementById("resResetBtn");
          if (rb) rb.onclick = function () {
            activeRType = "all";
            document.getElementById("rSearch").value = "";
            document.getElementById("rFilterSubject").value = "";
            document.querySelectorAll("#resourceTypeFilters .seg-tab").forEach(function (c) {
              c.classList.toggle("active", c.getAttribute("data-rtype") === "all");
            });
            paintResources();
          };
          return;
        }
        list.innerHTML = filtered.map(function (r) { return resourceCardHtml(r, { savedMap: savedMap }); }).join("");
        bindResourceCardActions(list, {
          savedMap: savedMap,
          onBookmarkChange: function () { updateStudyStats(); if (activeRType === "saved") paintResources(); },
          onDeleted: function (id) {
            allResources = allResources.filter(function (x) { return x.id !== id; });
            updateStudyStats();
            paintResources();
          }
        });
      }

      document.getElementById("rSearch").oninput = paintResources;
      document.getElementById("rFilterSubject").oninput = paintResources;
      document.getElementById("rSort").onchange = paintResources;
      document.querySelectorAll("#resourceTypeFilters .seg-tab").forEach(function (tab) {
        tab.onclick = function () {
          activeRType = tab.getAttribute("data-rtype") || "all";
          document.querySelectorAll("#resourceTypeFilters .seg-tab").forEach(function (t) {
            t.classList.toggle("active", t === tab);
          });
          paintResources();
        };
      });

      async function loadResourcesList() {
        var list = document.getElementById("resourcesList");
        if (!list) return;
        list.innerHTML = '<div class="empty-state">Loading resources…</div>';
        try {
          var res = await Promise.all([
            StudeCoDB.getResources({}),
            StudeCoDB.getResourceBookmarkIds ? StudeCoDB.getResourceBookmarkIds().catch(function () { return {}; }) : Promise.resolve({})
          ]);
          allResources = res[0] || [];
          savedMap = res[1] || {};
          updateStudyStats();
          paintResources();
        } catch (e) {
          list.innerHTML = '<div class="empty-state"><p>Could not load resources right now.</p></div>';
        }
      }

      applyUploadFlagsIn(contentArea);
      window.__studecoRefreshStudy = loadResourcesList;
      loadResourcesList();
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
        '<div class="form-group"><label>Photo (optional, max 10 MB)</label><input type="file" id="lImage" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/*">' +
        '<div id="lImagePreview" class="pc-media-preview" style="display:none;margin-top:0.5rem"></div></div>' +
        '<div id="lUploadError" class="inline-upload-error" role="alert" style="display:none"></div>' +
        '<div id="lUploadProgress" class="upload-progress-wrap" style="display:none">' +
        '<div class="upload-progress-label">Preparing upload…</div>' +
        '<div class="upload-progress-track"><div class="upload-progress-fill" style="width:0%"></div></div></div>' +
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
      var lImgInput = document.getElementById("lImage");
      var lImgPrev = document.getElementById("lImagePreview");
      var lErrEl = document.getElementById("lUploadError");
      var lProgEl = document.getElementById("lUploadProgress");
      var lPreviewUrl = null;
      if (lImgInput && lImgPrev) {
        lImgInput.onchange = function () {
          setInlineError(lErrEl, "");
          if (lPreviewUrl) { try { URL.revokeObjectURL(lPreviewUrl); } catch (eR) {} lPreviewUrl = null; }
          var f = lImgInput.files && lImgInput.files[0];
          if (!f) { lImgPrev.style.display = "none"; lImgPrev.innerHTML = ""; return; }
          if (f.size > 10 * 1024 * 1024) {
            setInlineError(lErrEl, "Photo must be under 10 MB.");
            lImgInput.value = "";
            return;
          }
          lPreviewUrl = URL.createObjectURL(f);
          lImgPrev.style.display = "block";
          lImgPrev.innerHTML = '<div class="pc-media-card"><img src="' + escapeHtml(lPreviewUrl) + '" alt="Listing photo preview">' +
            '<div class="pc-media-footer"><span>' + escapeHtml(f.name) + ' · ' + formatFileSizeSafe(f.size) + '</span>' +
            '<button type="button" class="btn btn-sm btn-outline" id="clearListingImg">Remove</button></div></div>';
          document.getElementById("clearListingImg").onclick = function () {
            lImgInput.value = "";
            lImgPrev.style.display = "none";
            lImgPrev.innerHTML = "";
          };
        };
      }
      document.getElementById("submitListing").onclick = async function () {
        var title = document.getElementById("lTitle").value.trim();
        setInlineError(lErrEl, "");
        if (!title) { setInlineError(lErrEl, "Title is required."); return; }
        var btn = document.getElementById("submitListing");
        btn.disabled = true; btn.classList.add("is-loading");
        try {
          var imageUrl = null;
          var file = lImgInput && lImgInput.files && lImgInput.files[0];
          if (file && StudeCoDB.uploadListingImage) {
            setProgressBar(lProgEl, 5, "Preparing photo upload…");
            imageUrl = await StudeCoDB.uploadListingImage(file, {
              onProgress: function (pct) { setProgressBar(lProgEl, pct, "Uploading photo… " + pct + "%"); }
            });
          }
          setProgressBar(lProgEl, 100, "Publishing listing…");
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
        } catch (e) {
          setProgressBar(lProgEl, null);
          var msg = (e && e.message) || "Could not publish listing.";
          setInlineError(lErrEl, msg);
          toast(msg, "error");
        }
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
      var activeCat = "all";
      var activeStatus = "open";
      var allOpps = [];
      var saved = {};
      pageTitle.textContent = "Opportunities";

      contentArea.innerHTML =
        '<div class="hub-hero">' +
        '<div class="hub-hero-copy"><h2>Opportunities</h2>' +
        '<p>Scholarships, internships, graduate roles, competitions, events, and research calls tailored to your track.</p></div>' +
        (canPostOpp ? '<button class="btn btn-primary btn-sm" type="button" id="btnNewOpp">' + composerIcon("plus") + ' <span>Post opportunity</span></button>' : '') +
        '</div>' +
        '<div class="hub-stats-strip" id="oppStats">' +
        '<button type="button" class="hub-stat" data-ojump="open"><strong id="oppStatOpen">—</strong><span>Open now</span></button>' +
        '<button type="button" class="hub-stat" data-ojump="soon"><strong id="oppStatSoon">—</strong><span>Closing soon</span></button>' +
        '<button type="button" class="hub-stat" data-ojump="saved"><strong id="oppStatSaved">—</strong><span>Saved</span></button>' +
        '</div>' +
        '<div class="comm-toolbar" style="margin-bottom:0.65rem">' +
        '<div class="comm-search-wrap">' + composerIcon("search") +
        '<input id="oppSearch" type="search" placeholder="Search scholarships, internships, organizations…" autocomplete="off"></div>' +
        '<select id="oppStatusFilter" class="pc-vis-select" aria-label="Status filter">' +
        '<option value="open" selected>Open only</option><option value="soon">Closing within 7 days</option><option value="saved">Saved only</option><option value="all">All (incl. closed)</option></select>' +
        '<select id="oppSort" class="pc-vis-select" aria-label="Sort opportunities">' +
        '<option value="deadline">Deadline soonest</option><option value="newest">Newest added</option><option value="title">Title A–Z</option></select>' +
        '</div>' +
        '<div class="group-type-filters" id="oppCatTabs" role="tablist">' +
        '<button type="button" class="seg-tab active" data-ocat="all">All</button>' +
        '<button type="button" class="seg-tab" data-ocat="scholarship">Scholarships</button>' +
        '<button type="button" class="seg-tab" data-ocat="internship">Internships</button>' +
        '<button type="button" class="seg-tab" data-ocat="job">Jobs</button>' +
        '<button type="button" class="seg-tab" data-ocat="competition">Competitions</button>' +
        '<button type="button" class="seg-tab" data-ocat="event">Events</button>' +
        '<button type="button" class="seg-tab" data-ocat="research">Research</button>' +
        '</div>' +
        '<div id="oppList" class="opp-grid"><div class="empty-state">Loading opportunities…</div></div>';

      function openOpportunityDetailModal(o) {
        var isSaved = !!saved[o.id];
        var dm = opportunityDeadlineMeta(o.deadline);
        var link = safeUrl(o.link || o.link_url || "", "");
        var hasLink = link && link !== "#";
        var catText = String(o.category || "opportunity").replace(/_/g, " ");
        catText = catText.charAt(0).toUpperCase() + catText.slice(1);
        var m = openScModal({
          title: o.title || "Opportunity",
          subtitle: [catText, o.institution ? instLabel(o.institution) : "All campuses", dm.dateText ? ("Deadline: " + dm.dateText) : "Rolling deadline"].join(" · "),
          size: "md",
          bodyHtml:
            '<div class="opp-detail-meta">' +
            '<span class="opp-status is-' + dm.status + '">' + escapeHtml(dm.label) + '</span>' +
            (dm.dateText ? '<span class="comm-meta tabular-nums">' + composerIcon("calendar") + ' ' + escapeHtml(dm.dateText) + '</span>' : '') +
            '</div>' +
            '<div class="opp-detail-desc">' + formatPostContent(o.description || "No additional details provided.") + '</div>' +
            (hasLink ? linkCardHtml(link) : '') +
            '<div class="sc-modal-actions" style="justify-content:flex-start;margin-top:1.1rem">' +
            (hasLink && dm.status !== "expired" ? '<a class="btn btn-primary btn-sm" href="' + escapeHtml(link) + '" target="_blank" rel="noopener noreferrer">' + composerIcon("external") + ' <span>Apply now</span></a>' : (hasLink ? '<a class="btn btn-outline btn-sm" href="' + escapeHtml(link) + '" target="_blank" rel="noopener noreferrer">Open link</a>' : '')) +
            '<button type="button" class="btn btn-outline btn-sm" id="odSaveBtn">' + composerIcon("bookmark") + ' <span>' + (isSaved ? "Saved" : "Save") + '</span></button>' +
            (hasLink ? '<button type="button" class="btn btn-outline btn-sm" id="odCopyBtn">' + composerIcon("copy") + ' <span>Copy link</span></button>' : '') +
            '</div>'
        });
        m.body.querySelector("#odSaveBtn").onclick = async function () {
          var sb = m.body.querySelector("#odSaveBtn");
          try {
            var on = await StudeCoDB.toggleSaveOpportunity(o.id);
            if (on) saved[o.id] = true; else delete saved[o.id];
            sb.querySelector("span").textContent = on ? "Saved" : "Save";
            updateOppStats();
            paintOpps();
            toast(on ? "Opportunity saved" : "Removed from saved", "success");
          } catch (e) { toast(e.message || "Could not update saved state", "error"); }
        };
        var cb = m.body.querySelector("#odCopyBtn");
        if (cb) cb.onclick = function () { copyTextToClipboard(link, "Application link copied"); };
      }

      function openPostOppModal() {
        var m = openScModal({
          title: "Post an opportunity",
          subtitle: "Share a scholarship, internship, event, or research call with students",
          size: "md",
          bodyHtml:
            '<div class="friendly-form">' +
            '<div class="form-row"><div class="form-group"><label for="oppTitle">Title</label><input id="oppTitle" placeholder="e.g. National Bank Internship 2026"></div>' +
            '<div class="form-group"><label for="oppNewCat">Category</label><select id="oppNewCat"><option value="scholarship">Scholarship</option><option value="internship">Internship</option><option value="job">Job</option><option value="competition">Competition</option><option value="event">Event</option><option value="research">Research</option><option value="other">Other</option></select></div></div>' +
            '<div class="form-group"><label for="oppDesc">Description</label><textarea id="oppDesc" rows="4" placeholder="Eligibility, benefits, requirements, and how to apply…"></textarea></div>' +
            '<div class="form-row"><div class="form-group"><label for="oppLink">Application / info link</label><input id="oppLink" type="url" inputmode="url" placeholder="https://…"></div>' +
            '<div class="form-group"><label for="oppDeadline">Deadline (optional)</label><input id="oppDeadline" type="date"></div></div>' +
            '<div id="oppErr" class="inline-upload-error" role="alert" style="display:none"></div>' +
            '<div class="sc-modal-actions">' +
            '<button class="btn btn-outline btn-sm" type="button" id="cancelOpp">Cancel</button>' +
            '<button class="btn btn-primary btn-sm" type="button" id="submitOpp">Publish opportunity</button></div></div>'
        });
        var errBox = m.body.querySelector("#oppErr");
        m.body.querySelector("#cancelOpp").onclick = function () { m.close(); };
        m.body.querySelector("#submitOpp").onclick = async function () {
          var btn = m.body.querySelector("#submitOpp");
          var title = m.body.querySelector("#oppTitle").value.trim();
          var rawLink = m.body.querySelector("#oppLink").value.trim();
          setInlineError(errBox, "");
          if (!title) { setInlineError(errBox, "Title is required."); return; }
          var normLink = null;
          if (rawLink) {
            try { normLink = normalizeLinkInput(rawLink); }
            catch (le) { setInlineError(errBox, le.message || "Enter a valid http(s) link."); return; }
          }
          btn.disabled = true; btn.classList.add("is-loading");
          try {
            await StudeCoDB.createOpportunity({
              title: title,
              description: m.body.querySelector("#oppDesc").value.trim(),
              category: m.body.querySelector("#oppNewCat").value,
              link_url: normLink,
              deadline: m.body.querySelector("#oppDeadline").value || null
            });
            m.close();
            toast("Opportunity published", "success");
            loadOpps();
          } catch (e) {
            setInlineError(errBox, (e && e.message) || "Could not publish opportunity.");
          } finally {
            btn.disabled = false; btn.classList.remove("is-loading");
          }
        };
      }
      var btnNewOpp = document.getElementById("btnNewOpp");
      if (btnNewOpp) btnNewOpp.onclick = openPostOppModal;

      function updateOppStats() {
        var openCount = 0, soonCount = 0, savedCount = 0;
        allOpps.forEach(function (o) {
          var dm = opportunityDeadlineMeta(o.deadline);
          if (dm.status !== "expired") openCount++;
          if (dm.status === "soon") soonCount++;
          if (saved[o.id]) savedCount++;
        });
        var sO = document.getElementById("oppStatOpen");
        var sS = document.getElementById("oppStatSoon");
        var sV = document.getElementById("oppStatSaved");
        if (sO) sO.textContent = String(openCount);
        if (sS) sS.textContent = String(soonCount);
        if (sV) sV.textContent = String(savedCount);
      }

      function paintOpps() {
        var list = document.getElementById("oppList");
        if (!list) return;
        var q = (document.getElementById("oppSearch").value || "").trim().toLowerCase();
        var sortBy = (document.getElementById("oppSort").value || "deadline");
        var filtered = allOpps.filter(function (o) {
          var dm = opportunityDeadlineMeta(o.deadline);
          if (activeCat !== "all" && String(o.category || "other").toLowerCase() !== activeCat) return false;
          if (activeStatus === "open" && dm.status === "expired") return false;
          if (activeStatus === "soon" && dm.status !== "soon") return false;
          if (activeStatus === "saved" && !saved[o.id]) return false;
          if (q) {
            var hay = ((o.title || "") + " " + (o.description || "") + " " + (o.category || "")).toLowerCase();
            if (hay.indexOf(q) < 0) return false;
          }
          return true;
        }).slice();
        filtered.sort(function (a, b) {
          if (sortBy === "title") return String(a.title || "").localeCompare(String(b.title || ""));
          if (sortBy === "newest") return new Date(b.created_at || 0) - new Date(a.created_at || 0);
          var da = opportunityDeadlineMeta(a.deadline);
          var db = opportunityDeadlineMeta(b.deadline);
          var sa = da.status === "expired" ? 2 : (da.days === null ? 1 : 0);
          var sb = db.status === "expired" ? 2 : (db.days === null ? 1 : 0);
          if (sa !== sb) return sa - sb;
          if (da.days !== null && db.days !== null) return da.days - db.days;
          return new Date(b.created_at || 0) - new Date(a.created_at || 0);
        });
        if (!filtered.length) {
          list.innerHTML = '<div class="empty-state"><p>' +
            (activeStatus === "saved" ? "No saved opportunities yet." : (activeStatus === "soon" ? "No opportunities closing in the next 7 days." : "No opportunities match your filters.")) +
            '</p><button type="button" class="btn btn-outline btn-sm" id="oppResetBtn">Show all opportunities</button></div>';
          var rb = document.getElementById("oppResetBtn");
          if (rb) rb.onclick = function () {
            activeCat = "all";
            activeStatus = "all";
            document.getElementById("oppSearch").value = "";
            document.getElementById("oppStatusFilter").value = "all";
            document.querySelectorAll("#oppCatTabs .seg-tab").forEach(function (t) {
              t.classList.toggle("active", t.getAttribute("data-ocat") === "all");
            });
            paintOpps();
          };
          return;
        }
        var byId = {};
        list.innerHTML = filtered.map(function (o) {
          byId[o.id] = o;
          var isSaved = !!saved[o.id];
          var link = safeUrl(o.link || o.link_url || "", "");
          var hasLink = link && link !== "#";
          var dm = opportunityDeadlineMeta(o.deadline);
          var catText = String(o.category || "opportunity").replace(/_/g, " ");
          catText = catText.charAt(0).toUpperCase() + catText.slice(1);
          var desc = String(o.description || "").trim();
          var shortDesc = desc.length > 180 ? (desc.slice(0, 180) + "…") : desc;
          var urgencyBar = (dm.days !== null && dm.status !== "expired" && dm.days <= 30)
            ? '<div class="opp-urgency-track" aria-hidden="true"><div class="opp-urgency-fill is-' + dm.status + '" style="width:' + dm.pct + '%"></div></div>'
            : '';
          return '<article class="opp-card is-' + dm.status + '" data-oid="' + escapeHtml(o.id) + '">' +
            '<div class="opp-card-head">' +
            '<span class="opp-kicker opp-kicker-' + escapeHtml(String(o.category || "other").toLowerCase()) + '">' + escapeHtml(catText) + '</span>' +
            '<span class="opp-status is-' + dm.status + '">' + escapeHtml(dm.label) + '</span>' +
            '</div>' +
            '<h3 class="opp-title">' + escapeHtml(o.title || "Opportunity") + '</h3>' +
            (shortDesc ? '<p class="opp-desc">' + formatPostContent(shortDesc) + '</p>' : '') +
            '<div class="opp-meta-row tabular-nums">' +
            (dm.dateText ? '<span>' + composerIcon("calendar") + ' Deadline: ' + escapeHtml(dm.dateText) + '</span>' : '<span>Rolling applications</span>') +
            (hasLink ? '<span class="res-host">' + escapeHtml(urlHostLabel(link)) + '</span>' : '') +
            '</div>' +
            urgencyBar +
            '<div class="opp-actions">' +
            '<div class="res-actions-main">' +
            (hasLink && dm.status !== "expired" ? '<a class="btn btn-sm btn-primary" href="' + escapeHtml(link) + '" target="_blank" rel="noopener noreferrer">' + composerIcon("external") + ' <span>Apply</span></a>' : '') +
            '<button type="button" class="btn btn-sm btn-outline opp-detail" data-id="' + escapeHtml(o.id) + '">Details</button>' +
            '<button type="button" class="btn btn-sm btn-outline opp-save' + (isSaved ? " is-saved" : "") + '" data-id="' + escapeHtml(o.id) + '">' + composerIcon("bookmark") + ' <span>' + (isSaved ? "Saved" : "Save") + '</span></button>' +
            '</div>' +
            (hasLink ? '<button type="button" class="fa-btn opp-copy" data-url="' + escapeHtml(link) + '">Copy link</button>' : '') +
            '</div></article>';
        }).join("");

        list.querySelectorAll(".opp-detail").forEach(function (b) {
          b.onclick = function () { if (byId[b.dataset.id]) openOpportunityDetailModal(byId[b.dataset.id]); };
        });
        list.querySelectorAll(".opp-copy").forEach(function (b) {
          b.onclick = function () { copyTextToClipboard(b.getAttribute("data-url") || "", "Link copied"); };
        });
        list.querySelectorAll(".opp-save").forEach(function (b) {
          b.onclick = async function () {
            try {
              var on = await StudeCoDB.toggleSaveOpportunity(b.dataset.id);
              if (on) saved[b.dataset.id] = true; else delete saved[b.dataset.id];
              b.classList.toggle("is-saved", on);
              var sp = b.querySelector("span");
              if (sp) sp.textContent = on ? "Saved" : "Save";
              updateOppStats();
              if (activeStatus === "saved" && !on) paintOpps();
              toast(on ? "Saved" : "Removed from saved", "success");
            } catch (e) { toast(e.message || "Could not update saved state", "error"); }
          };
        });
      }

      document.getElementById("oppSearch").oninput = paintOpps;
      document.getElementById("oppSort").onchange = paintOpps;
      document.getElementById("oppStatusFilter").onchange = function () { activeStatus = this.value; paintOpps(); };
      document.querySelectorAll("#oppCatTabs .seg-tab").forEach(function (tab) {
        tab.onclick = function () {
          activeCat = tab.getAttribute("data-ocat") || "all";
          document.querySelectorAll("#oppCatTabs .seg-tab").forEach(function (t) { t.classList.toggle("active", t === tab); });
          paintOpps();
        };
      });
      document.querySelectorAll("#oppStats .hub-stat").forEach(function (btn) {
        btn.onclick = function () {
          activeStatus = btn.getAttribute("data-ojump") || "open";
          document.getElementById("oppStatusFilter").value = activeStatus;
          paintOpps();
        };
      });

      window.__studecoRefreshOpportunities = loadOpps;
      loadOpps();

      async function loadOpps() {
        var list = document.getElementById("oppList");
        if (!list) return;
        list.innerHTML = '<div class="empty-state">Loading opportunities…</div>';
        try {
          var res = await Promise.all([
            StudeCoDB.getOpportunities({}),
            StudeCoDB.getSavedOpportunityIds().catch(function () { return {}; })
          ]);
          allOpps = res[0] || [];
          saved = res[1] || {};
          updateOppStats();
          paintOpps();
        } catch (e) {
          list.innerHTML = '<div class="empty-state"><p>Could not load opportunities right now.</p></div>';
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
        '<label class="btn btn-outline btn-sm" style="cursor:pointer;margin:0">Change photo<input type="file" id="avatarInput" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/*" style="display:none"></label>' +
        '<button type="button" class="btn btn-outline btn-sm" id="btnCopyProfileLink">Copy profile link</button>' +
        '</div><div id="avatarUploadStatus" class="upload-inline-status" style="display:none"></div></div></div>' +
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
        (document.documentElement.getAttribute("data-theme") === "light" ? "Switch to dark" : "Switch to light") +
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
        var cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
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
        var inputEl = e.target;
        var file = inputEl.files && inputEl.files[0];
        var st = document.getElementById("avatarUploadStatus");
        if (!file) return;
        var isImg = (window.StudeCoDB && StudeCoDB.isImageFile) ? StudeCoDB.isImageFile(file) : (file.type && file.type.indexOf("image/") === 0);
        if (!isImg) {
          if (st) { st.style.display = "block"; st.className = "upload-inline-status is-err"; st.textContent = "Please choose a JPEG, PNG, WebP, GIF, or HEIC photo."; }
          toast("Please choose an image file", "error");
          inputEl.value = "";
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          if (st) { st.style.display = "block"; st.className = "upload-inline-status is-err"; st.textContent = "Photo must be under 5 MB."; }
          toast("Photo must be under 5 MB", "error");
          inputEl.value = "";
          return;
        }
        try {
          if (st) { st.style.display = "block"; st.className = "upload-inline-status"; st.textContent = "Uploading photo…"; }
          var url = await StudeCoAuth.uploadAvatar(file, {
            onProgress: function (pct) { if (st) st.textContent = "Uploading photo… " + pct + "%"; }
          });
          if (st) { st.className = "upload-inline-status is-ok"; st.textContent = "Photo updated!"; }
          toast("Photo updated!", "success");
          refreshUserChip();
          var av = contentArea.querySelector(".avatar-lg, .avatar");
          if (av && url) av.innerHTML = '<img src="' + escapeHtml(safeUrl(url, "")) + '" alt="">';
          else renderProfile();
        } catch (err) {
          var msg = (err && err.message) || "Upload failed.";
          if (st) { st.style.display = "block"; st.className = "upload-inline-status is-err"; st.textContent = msg; }
          toast(msg, "error");
        } finally {
          inputEl.value = "";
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

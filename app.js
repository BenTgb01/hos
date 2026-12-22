/* House of Success — logique de l'application (JavaScript simple, sans framework) */
(() => {
  const cfg = window.APP_CONFIG || {};
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const root = $("#root");

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2800);
  }

  // ---------- Vérification de la configuration ----------
  if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.includes("VOTRE") || !cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY.includes("VOTRE")) {
    root.innerHTML = `
      <main class="auth"><div class="card">
        <h1>⚙️ Configuration manquante</h1>
        <p>Ouvrez le fichier <code>config.js</code> et collez l'URL et la clé « anon public » de votre projet Supabase.</p>
        <p class="muted">Le guide <code>README.md</code> explique chaque étape.</p>
      </div></main>`;
    return;
  }

  const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  // ---------- État ----------
  const S = {
    user: null,
    profile: null,
    groups: [],
    gid: null,
    tab: "home",
    sub: "class",
    classLevel: null,
    classSem: 1,
    examTimer: null,
    channel: null,
    prev: "home",
    duelFriend: null,
    unread: 0,
    duelsTodo: 0,
    poll: null,
    stories: [],
    storiesOk: true,
    hasMedia: false,
    dmWith: null,
    unreadDm: 0,
    profileId: null,
    stats: { points: 0, streak: 0, dailyDone: false },
    booted: false
  };
  try { S.gid = localStorage.getItem("hos_gid"); } catch (e) {}

  // ---------- Utilitaires ----------
  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const dayKey = (iso) => {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  function seededRandom(seedStr) {
    let h = 1779033703 ^ seedStr.length;
    for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(arr, rnd = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const dailyQuestions = () => shuffle(window.QUESTIONS, seededRandom("daily-" + todayKey())).slice(0, 5);
  const dailyWord = () => {
    const rnd = seededRandom("word-" + todayKey());
    return window.WORDS[Math.floor(rnd() * window.WORDS.length)];
  };
  const COLORS = ["#1877f2", "#0891b2", "#16a34a", "#d97706", "#db2777", "#7c3aed", "#dc2626", "#0d9488"];
  const STORY_BG = ["linear-gradient(160deg,#1877f2,#42a5f5)", "linear-gradient(160deg,#7c3aed,#ec4899)", "linear-gradient(160deg,#059669,#34d399)", "linear-gradient(160deg,#f59e0b,#ef4444)", "linear-gradient(160deg,#0f172a,#334155)", "linear-gradient(160deg,#db2777,#f472b6)", "linear-gradient(160deg,#0891b2,#22d3ee)", "linear-gradient(160deg,#65a30d,#facc15)"];
  const seenStories = () => { try { return new Set(JSON.parse(localStorage.getItem("hos_seen") || "[]")); } catch (e) { return new Set(); } };
  const markSeen = (ids) => { try { const st = seenStories(); ids.forEach((i) => st.add(i)); localStorage.setItem("hos_seen", JSON.stringify([...st].slice(-300))); } catch (e) {} };
  // Thème : auto / clair / sombre (choix mémorisé sur le téléphone)
  const getTheme = () => { try { return localStorage.getItem("hos_theme") || "auto"; } catch (e) { return "auto"; } };
  function applyTheme(t) {
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem("hos_theme", t); } catch (e) {}
    const dark = t === "dark" || (t === "auto" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = dark ? "#242526" : "#1877f2";
  }
  applyTheme(getTheme());
  // Photos : réduites sur le téléphone avant l'envoi (plus rapide, moins de données)
  const AU = () => (S.hasMedia ? ",avatar_url" : "");
  const IU = () => (S.hasMedia ? ",image_url" : "");
  function compress(file, max = 1000) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error("Photo illisible"))), "image/jpeg", 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Photo illisible")); };
      img.src = url;
    });
  }
  const isVideo = (u) => /\.(mp4|webm|mov)(\?.*)?$/i.test(u || "");
  const MAX_VIDEO = 50 * 1024 * 1024;
  const vPreview = (f, cls = "") => f.type.startsWith("video/")
    ? `<video ${cls ? `class="${cls}"` : ""} src="${URL.createObjectURL(f)}#t=0.1" muted playsinline preload="metadata"></video>`
    : `<img src="${URL.createObjectURL(f)}" alt="">`;
  async function uploadPhoto(file) {
    if (file.type.startsWith("video/")) {
      if (file.size > MAX_VIDEO) throw new Error("vidéo trop lourde (max 50 Mo, environ 1 à 2 minutes)");
      const ext = file.type.includes("webm") ? "webm" : file.type.includes("quicktime") ? "mov" : "mp4";
      const vpath = `${S.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const r = await db.storage.from("media").upload(vpath, file, { contentType: file.type });
      if (r.error) throw r.error;
      return db.storage.from("media").getPublicUrl(vpath).data.publicUrl;
    }
    const blob = await compress(file);
    const path = `${S.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await db.storage.from("media").upload(path, blob, { contentType: "image/jpeg" });
    if (error) throw error;
    return db.storage.from("media").getPublicUrl(path).data.publicUrl;
  }
  function pickPhoto(withVideo = false) {
    return new Promise((resolve) => {
      const i = document.createElement("input");
      i.type = "file"; i.accept = withVideo ? "image/*,video/*" : "image/*";
      i.onchange = () => resolve(i.files[0] || null);
      i.click();
    });
  }
  const avatar = (name, size = 40, url) => {
    if (url) return `<img class="av" src="${esc(url)}" alt="" loading="lazy" style="width:${size}px;height:${size}px;object-fit:cover">`;
    const n = String(name || "?").trim() || "?";
    let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `<span class="av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.45)}px;background:${COLORS[h % COLORS.length]}">${esc(n[0].toUpperCase())}</span>`;
  };
  const ago = (iso) => {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "à l'instant";
    if (s < 3600) return Math.floor(s / 60) + " min";
    if (s < 86400) return Math.floor(s / 3600) + " h";
    if (s < 604800) return Math.floor(s / 86400) + " j";
    return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  };
  const ICONS = {
    home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    learn: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5"/>',
    friends: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14.2c2.5.2 4.5 2 4.5 4.8"/>',
    bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4z"/><path d="M10 21h4"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'
  };
  const icon = (n, s = 24) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;
  const curGroup = () => S.groups.find((g) => g.id === S.gid) || null;

  // ---------- Authentification ----------
  const FIELDS = ["Étudiant(e)","Élève","Santé","Commerce","Éducation","Informatique","Agriculture","Artisanat","Administration","Transport","Autre"];
  function authView(mode = "login") {
    const signup = mode === "signup";
    root.innerHTML = `
      <main class="auth">
        <div class="hero"><div class="logo">🏠</div><h1>House of Success</h1><p><b>HOS</b></p><p>Pratiquez l'anglais chaque jour, avec vos amis.</p></div>
        <form id="authForm" class="card">
          <h2>${signup ? "Créer un compte" : "Se connecter"}</h2>
          ${signup ? `<label>Pseudo<input name="username" required minlength="2" maxlength="20" placeholder="Ex : Koffi" autocomplete="nickname"></label>
          <label>Prénom et nom <small class="muted">(facultatif)</small><input name="full_name" maxlength="60" placeholder="Pour qu'on se reconnaisse" autocomplete="name"></label>
          <label>Domaine d'activité<select name="field" required><option value="">Choisir…</option>${FIELDS.map((x) => `<option>${x}</option>`).join("")}</select></label>` : ""}
          <label>E-mail<input name="email" type="email" required autocomplete="email" placeholder="vous@exemple.com"></label>
          <label>Mot de passe<input name="password" type="password" required minlength="6" autocomplete="${signup ? "new-password" : "current-password"}" placeholder="6 caractères minimum"></label>
          ${signup ? `<p class="muted small">ℹ️ Ton pseudo, ton domaine d'activité et ton prénom sont visibles par les membres de HOS.</p>` : ""}
          <button class="btn" type="submit">${signup ? "Créer mon compte" : "Se connecter"}</button>
          <p class="switch">${signup ? "Déjà un compte ?" : "Pas encore de compte ?"} <a href="#" id="toggle">${signup ? "Se connecter" : "S'inscrire"}</a></p>
        </form>
      </main>`;
    $("#toggle").onclick = (e) => { e.preventDefault(); authView(signup ? "login" : "signup"); };
    $("#authForm").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const btn = e.target.querySelector("button");
      btn.disabled = true;
      try {
        if (signup) {
          const { data, error } = await db.auth.signUp({
            email: f.get("email").trim(),
            password: f.get("password"),
            options: { data: { username: f.get("username").trim(), full_name: (f.get("full_name") || "").trim(), field: f.get("field") } }
          });
          if (error) throw error;
          if (!data.session) { toast("Compte créé ! Vérifiez votre e-mail pour confirmer."); btn.disabled = false; }
        } else {
          const { error } = await db.auth.signInWithPassword({ email: f.get("email").trim(), password: f.get("password") });
          if (error) throw error;
        }
      } catch (err) {
        toast(err.message === "Invalid login credentials" ? "E-mail ou mot de passe incorrect." : err.message);
        btn.disabled = false;
      }
    };
  }

  // ---------- Démarrage après connexion ----------
  async function boot(user) {
    if (S.booted && S.user && S.user.id === user.id) return;
    S.booted = true;
    S.user = user;
    root.innerHTML = '<p class="loading">Chargement…</p>';
    // Le profil est créé automatiquement par la base (trigger) ; on réessaie une fois si besoin.
    let prof = null;
    for (let i = 0; i < 3 && !prof; i++) {
      const { data } = await db.from("profiles").select("*").eq("id", user.id).maybeSingle();
      prof = data;
      if (!prof) await new Promise((r) => setTimeout(r, 500));
    }
    // Mode construction : les comptes invités sont effacés peu après leur départ
    async function heartbeat() {
      try {
        const r = await db.rpc("ping");
        if (r.data === false) { await db.auth.signOut(); toast("Application en préparation : ton compte temporaire a été effacé."); }
      } catch (e) {}
    }
    heartbeat();
    clearInterval(S.beat); S.beat = setInterval(() => { if (!document.hidden) heartbeat(); }, 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && S.user) heartbeat(); });
    S.profile = prof || { id: user.id, username: user.user_metadata?.username || "Moi" };
    const mt = await db.from("profiles").select("avatar_url").limit(1);
    S.hasMedia = !mt.error;
    await loadGroups();
    await loadStats();
    shell();
  }

  async function loadGroups() {
    const { data, error } = await db.from("group_members").select("groups(id,name,code)").eq("user_id", S.user.id);
    if (error) { toast("Impossible de charger les groupes."); return; }
    S.groups = (data || []).map((r) => r.groups).filter(Boolean);
    if (!S.groups.find((g) => g.id === S.gid)) S.gid = S.groups[0]?.id || null;
    try { S.gid ? localStorage.setItem("hos_gid", S.gid) : localStorage.removeItem("hos_gid"); } catch (e) {}
  }

  async function loadStats() {
    const { data } = await db.from("attempts").select("quiz_id,points,created_at").eq("user_id", S.user.id).order("created_at", { ascending: false }).limit(1000);
    const rows = data || [];
    const days = new Set(rows.map((r) => dayKey(r.created_at)));
    let streak = 0;
    const d = new Date();
    if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // la série reste valable jusqu'à la fin de la journée
    while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
    S.stats = {
      points: rows.reduce((s, r) => s + (r.points || 0), 0),
      streak,
      dailyDone: rows.some((r) => r.quiz_id === "daily-" + todayKey())
    };
  }

  // ---------- Structure de l'écran ----------
  const TABS = [["home", "home", "Accueil"], ["learn", "learn", "Classes"], ["friends", "friends", "Membres"], ["notifs", "bell", "Alertes"], ["menu", "menu", "Menu"]];
  function shell() {
    root.innerHTML = `
      <div class="sticky">
        <header class="top"><strong class="brand">HOS</strong><button class="round" id="chatBtn" aria-label="Messages">${icon("chat", 22)}<i class="badge hb" id="b-msgs" hidden></i></button></header>
        <nav class="tabs">${TABS.map(([id, ic, lb]) => `<button data-tab="${id}" aria-label="${lb}">${icon(ic)}<i class="badge" id="b-${id}" hidden></i><small>${lb}</small></button>`).join("")}</nav>
      </div>
      <main id="view"></main>`;
    root.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => go(b.dataset.tab)));
    $("#chatBtn").onclick = () => { if (!["chat", "msgs", "dm"].includes(S.tab)) S.prev = S.tab; go("msgs"); };
    go(["chat", "msgs", "dm"].includes(S.tab) ? "home" : S.tab);
    refreshBadges();
    clearInterval(S.poll);
    S.poll = setInterval(refreshBadges, 60000);
  }

  function updTop() {
    const tp = $("#topPts");
    if (tp) tp.textContent = `⭐ ${S.stats.points} · 🔥 ${S.stats.streak}`;
  }
  function setBadge(id, n) {
    const el = $("#b-" + id);
    if (!el) return;
    el.hidden = !n;
    el.textContent = n > 9 ? "9+" : n;
  }
  async function refreshBadges() {
    if (!S.user) return;
    const r = await db.from("notifications").select("id", { count: "exact", head: true }).eq("read", false);
    S.unread = r.error ? 0 : r.count || 0;
    if (S.gid) { const duels = await fetchDuels(); S.duelsTodo = duels.filter((d) => d.status === "open" && !d.i_played).length; } else S.duelsTodo = 0;
    setBadge("notifs", S.tab === "notifs" ? 0 : S.unread);
    setBadge("learn", S.duelsTodo);
    const dm = await db.from("dms").select("id", { count: "exact", head: true }).eq("read", false).eq("recipient", S.user.id);
    S.unreadDm = dm.error ? 0 : dm.count || 0;
    setBadge("msgs", ["msgs", "dm"].includes(S.tab) ? 0 : S.unreadDm);
  }

  function go(tab) {
    if (document.body.classList.contains("exam") && S.guardOff && tab !== "learn") { document.body.classList.remove("exam"); S.guardOff(); }
    leaveChat();
    clearInterval(S.examTimer);
    S.tab = tab;
    root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    const v = $("#view");
    v.className = ["home", "chat", "profile", "msgs", "dm"].includes(tab) ? "" : "pad";
    updTop();
    ({ home: feedView, learn: learnView, friends: friendsView, notifs: notifsView, menu: menuView, chat: chatView, profile: profileView, msgs: msgsView, dm: dmView }[tab])();
    window.scrollTo(0, 0);
  }

  function sheet(html) {
    const s = document.createElement("div");
    s.className = "sheetbg";
    s.innerHTML = `<div class="sheet">${html}<button class="btn ghost" id="sheetClose">Fermer</button></div>`;
    s.onclick = (e) => { if (e.target === s) s.remove(); };
    document.body.appendChild(s);
    $("#sheetClose", s).onclick = () => s.remove();
  }

  // ---------- Fil d'actualité ----------
  const notReady = (msg) => `<div class="card flat"><p class="ko">Cette fonction n'est pas encore activée sur la base de données.</p><p class="muted">Lancez le fichier <code>social.sql</code> dans Supabase (voir le guide).</p><p class="muted">${esc(msg || "")}</p></div>`;

  async function feedView() {
    const v = $("#view");
    await loadStats();
    if (S.tab !== "home") return;
    updTop();
    const g = curGroup();
    const w = dailyWord();
    v.innerHTML = `
      <div class="stories" id="storiesRow"></div>
      <div class="chips">
        <button class="chip" data-story="duel">⚔️ Duels ${S.duelsTodo ? `<small class="dot">${S.duelsTodo}</small>` : ""}</button>
        <button class="chip" data-story="rank">👥 Membres</button>
      </div>
      ${g ? `
      <section class="composer">
        ${avatar(S.profile.username, 40, S.profile.avatar_url)}
        <form id="postForm"><textarea name="c" rows="2" maxlength="500" placeholder="Quoi de neuf, ${esc(S.profile.username)} ? Écris en anglais 🇬🇧"></textarea><div class="prow"><button type="button" class="photobtn" id="pPhoto">${icon("cam", 20)} Photo</button><button class="btn small">Publier</button></div><div id="pPrev"></div></form>
      </section>
      <div id="feed"><p class="muted center">Chargement…</p></div>` : `
      <section class="card flat"><h3>👥 Rejoins un groupe</h3><p>Le fil d'actualité s'affiche quand tu fais partie d'un groupe d'amis.</p><button class="btn" id="toFriends">Créer ou rejoindre un groupe</button></section>`}`;
    v.querySelectorAll("[data-story]").forEach((b) => (b.onclick = () => {
      const k = b.dataset.story;
      if (k === "daily") {
        if (S.stats.dailyDone) return toast("Défi déjà terminé aujourd'hui ✅ Reviens demain !");
        runQuiz({ id: "daily-" + todayKey(), title: "Défi du jour", questions: dailyQuestions(), mult: 2 });
      } else if (k === "word") {
        sheet(`<small class="muted">MOT DU JOUR</small><h2>${esc(w[0])}</h2><p>${esc(w[1])}</p><p class="muted">“${esc(w[2])}”</p>`);
      } else if (k === "duel") { S.sub = "duel"; go("learn"); } else go("friends");
    }));
    if (!g) { $("#storiesRow").remove(); $("#toFriends").onclick = () => go("friends"); return; }
    loadStories();
    $("#postForm").onsubmit = publishPost;
    $("#pPhoto").onclick = async () => {
      if (!S.hasMedia) return sheet(`<p class="ko">Les photos ne sont pas encore activées.</p><p class="muted">Le fichier <code>media.sql</code> doit être lancé dans Supabase.</p>`);
      const f = await pickPhoto(true);
      if (!f) return;
      if (f.type.startsWith("video/") && f.size > MAX_VIDEO) return toast("Vidéo trop lourde (max 50 Mo, environ 1 à 2 minutes).");
      S.postPhoto = f;
      $("#pPrev").innerHTML = `<div class="prev">${vPreview(f)}<button type="button" class="link" id="pRm">✕ Retirer</button></div>`;
      $("#pRm").onclick = () => { S.postPhoto = null; $("#pPrev").innerHTML = ""; };
    };
    $("#feed").onclick = feedClick;
    $("#feed").onsubmit = commentSubmit;
    loadFeed();
  }

  async function loadFeed() {
    const box = $("#feed"), gid = S.gid;
    const { data, error } = await db.from("posts")
      .select(`id,user_id,content,created_at${IU()},author:profiles!user_id(username${AU()}),post_likes(user_id),comments(id,user_id,content,created_at,author:profiles!user_id(username${AU()}))`)
      .eq("group_id", gid).order("created_at", { ascending: false }).limit(30);
    if (!box.isConnected || S.gid !== gid) return;
    if (error) { box.innerHTML = notReady(error.message); return; }
    S.posts = data || [];
    renderFeed();
  }
  function renderFeed() {
    const box = $("#feed");
    if (!box) return;
    box.innerHTML = S.posts.length ? S.posts.map(postHtml).join("") : `<p class="muted center empty">Aucune publication pour l'instant.<br>Sois le premier à écrire en anglais ! ✍️</p>`;
  }
  S.posts = [];
  S.openC = new Set();

  function postHtml(p) {
    const me = S.user.id;
    const name = p.author?.username || "Ami";
    const likes = p.post_likes || [];
    const cs = (p.comments || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const liked = likes.some((l) => l.user_id === me);
    const open = S.openC.has(p.id);
    return `
      <article class="post" data-id="${p.id}">
        <div class="phead"><button class="who" data-act="profile">${avatar(name, 40, p.author?.avatar_url)}</button><div><b class="whoname" data-act="profile">${esc(name)}</b><small>${ago(p.created_at)}</small></div>
          ${p.user_id === me ? `<button class="link del" data-act="del" aria-label="Supprimer">✕</button>` : ""}</div>
        ${p.content ? `<p class="ptext">${esc(p.content)}</p>` : ""}${p.image_url ? (isVideo(p.image_url) ? `<video class="pimg" src="${esc(p.image_url)}#t=0.1" controls playsinline preload="metadata"></video>` : `<img class="pimg" src="${esc(p.image_url)}" alt="" loading="lazy">`) : ""}
        ${likes.length || cs.length ? `<div class="pcount"><span>${likes.length ? "👍 " + likes.length : ""}</span><button class="link" data-act="toggle">${cs.length} commentaire${cs.length > 1 ? "s" : ""}</button></div>` : ""}
        <div class="pacts">
          <button data-act="like" class="${liked ? "on" : ""}">👍 J'aime</button>
          <button data-act="comment">💬 Commenter</button>
          ${p.user_id !== me ? `<button data-act="duel">⚔️ Défier</button>` : ""}
        </div>
        ${open ? `<div class="pcomments">
          ${cs.map((c) => `<div class="cm">${avatar(c.author?.username, 28, c.author?.avatar_url)}<div class="bub"><b>${esc(c.author?.username || "Ami")}</b> <small>${ago(c.created_at)}</small><br>${esc(c.content)}</div></div>`).join("")}
          <form class="cform"><input name="c" maxlength="300" required autocomplete="off" placeholder="Écris un commentaire…"><button class="btn small">OK</button></form>
        </div>` : ""}
      </article>`;
  }
  function rerender(id, focus) {
    const p = S.posts.find((x) => x.id === id);
    const el = $(`.post[data-id="${id}"]`);
    if (!p || !el) return;
    el.outerHTML = postHtml(p);
    if (focus) { const i = $(`.post[data-id="${id}"] .cform input`); if (i) i.focus(); }
  }

  async function publishPost(e) {
    e.preventDefault();
    const f = e.target, content = f.c.value.trim();
    if (!content && !S.postPhoto) return toast("Écris quelque chose ou ajoute une photo ou une vidéo.");
    const btn = f.querySelector(".btn");
    btn.disabled = true;
    let image_url = null;
    try { if (S.postPhoto) image_url = await uploadPhoto(S.postPhoto); }
    catch (err) { btn.disabled = false; return toast("Envoi impossible : " + err.message); }
    const row = { group_id: S.gid, content }; if (image_url) row.image_url = image_url;
    const { data, error } = await db.from("posts").insert(row).select("id,user_id,content,created_at" + IU()).single();
    btn.disabled = false;
    if (error) return toast("Publication impossible : " + error.message);
    f.c.value = ""; S.postPhoto = null; $("#pPrev").innerHTML = "";
    S.posts.unshift({ ...data, author: { username: S.profile.username, avatar_url: S.profile.avatar_url }, post_likes: [], comments: [] });
    renderFeed();
    toast("Publié ✔");
  }

  async function feedClick(e) {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const art = btn.closest(".post");
    const id = art.dataset.id;
    const p = S.posts.find((x) => x.id === id);
    if (!p) return;
    const act = btn.dataset.act, me = S.user.id;
    if (act === "like") {
      const had = p.post_likes.some((l) => l.user_id === me);
      p.post_likes = had ? p.post_likes.filter((l) => l.user_id !== me) : [...p.post_likes, { user_id: me }];
      rerender(id);
      const r = had ? await db.from("post_likes").delete().eq("post_id", id).eq("user_id", me) : await db.from("post_likes").insert({ post_id: id });
      if (r.error) {
        p.post_likes = had ? [...p.post_likes, { user_id: me }] : p.post_likes.filter((l) => l.user_id !== me);
        rerender(id); toast("Action impossible.");
      }
    } else if (act === "comment") {
      S.openC.add(id); rerender(id, true);
    } else if (act === "toggle") {
      S.openC.has(id) ? S.openC.delete(id) : S.openC.add(id); rerender(id, S.openC.has(id));
    } else if (act === "profile") {
      openProfile(p.user_id);
    } else if (act === "duel") {
      S.duelFriend = p.user_id; S.sub = "duel"; go("learn");
    } else if (act === "del") {
      if (!confirm("Supprimer cette publication ?")) return;
      const r = await db.from("posts").delete().eq("id", id);
      if (r.error) return toast("Suppression impossible.");
      S.posts = S.posts.filter((x) => x.id !== id);
      renderFeed();
    }
  }
  async function commentSubmit(e) {
    const f = e.target.closest(".cform");
    if (!f) return;
    e.preventDefault();
    const id = f.closest(".post").dataset.id;
    const p = S.posts.find((x) => x.id === id);
    const content = f.c.value.trim();
    if (!p || !content) return;
    f.querySelector("button").disabled = true;
    const { data, error } = await db.from("comments").insert({ post_id: id, content }).select("id,user_id,content,created_at").single();
    if (error) { f.querySelector("button").disabled = false; return toast("Commentaire non envoyé."); }
    p.comments = [...(p.comments || []), { ...data, author: { username: S.profile.username } }];
    S.openC.add(id);
    rerender(id, true);
  }

  // ---------- Stories (24 h) ----------
  async function loadStories() {
    const gid = S.gid;
    const { data, error } = await db.from("stories")
      .select(`id,user_id,content,bg,created_at${IU()},author:profiles!user_id(username${AU()})`)
      .eq("group_id", gid).order("created_at", { ascending: true }).limit(100);
    if (S.gid !== gid) return;
    S.storiesOk = !error;
    S.stories = error ? [] : (data || []).filter((x) => Date.now() - new Date(x.created_at).getTime() < 86400000);
    renderStories();
  }
  function storyGroups() {
    const m = new Map();
    S.stories.forEach((x) => { if (!m.has(x.user_id)) m.set(x.user_id, []); m.get(x.user_id).push(x); });
    const arr = [...m.entries()].map(([uid, list]) => ({ uid, list, name: list[0].author?.username || "Ami", avatar: list[0].author?.avatar_url }));
    arr.sort((a, b) => (a.uid === S.user.id ? -1 : b.uid === S.user.id ? 1 : new Date(b.list.at(-1).created_at) - new Date(a.list.at(-1).created_at)));
    return arr;
  }
  function renderStories() {
    const row = $("#storiesRow");
    if (!row) return;
    const seen = seenStories();
    const groups = storyGroups();
    row.innerHTML = `
      <button class="scard create" data-s="new"><div class="top">${avatar(S.profile.username, 64, S.profile.avatar_url)}</div><span class="plus">+</span><b>Créer une story</b></button>` +
      groups.map((g) => {
        const last = g.list.at(-1);
        const allSeen = g.list.every((x) => seen.has(x.id));
        return `<button class="scard ${allSeen ? "seen" : ""}" data-s="${g.uid}" style="background:${last.image_url ? `#000 center/cover url(${esc(last.image_url)})` : STORY_BG[last.bg] || STORY_BG[0]}">
          <span class="ring">${avatar(g.name, 36, g.avatar)}</span><em>${esc((last.content || "📷").slice(0, 40))}</em><b>${g.uid === S.user.id ? "Ta story" : esc(g.name)}</b></button>`;
      }).join("");
    row.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => (b.dataset.s === "new" ? newStory() : openStory(b.dataset.s))));
  }

  function newStory() {
    if (!S.storiesOk) return sheet(`<p class="ko">Les stories ne sont pas encore activées.</p><p class="muted">Lance le fichier <code>stories.sql</code> dans Supabase.</p>`);
    let bg = 0;
    const el = document.createElement("div");
    el.className = "sheetbg";
    el.innerHTML = `<div class="sheet"><h3>Créer une story</h3>
      <div class="spreview" id="sp" style="background:${STORY_BG[0]}"><textarea id="st" maxlength="200" placeholder="Écris une phrase en anglais…"></textarea></div>
      <button type="button" class="photobtn wide" id="stPhoto">${icon("cam", 20)} Ajouter une photo</button>
      <div class="bgs">${STORY_BG.map((g, i) => `<button type="button" class="bgdot ${i === 0 ? "on" : ""}" data-i="${i}" style="background:${g}" aria-label="Couleur ${i + 1}"></button>`).join("")}</div>
      <button class="btn" id="stGo">Partager (visible 24 h)</button><button class="btn ghost" id="stX">Annuler</button></div>`;
    document.body.appendChild(el);
    el.onclick = (e) => { if (e.target === el) el.remove(); };
    $("#stX", el).onclick = () => el.remove();
    el.querySelectorAll(".bgdot").forEach((b) => (b.onclick = () => {
      bg = +b.dataset.i;
      el.querySelectorAll(".bgdot").forEach((x) => x.classList.toggle("on", x === b));
      if (!photo) $("#sp", el).style.background = STORY_BG[bg];
    }));
    let photo = null;
    $("#stPhoto", el).onclick = async () => {
      if (!S.hasMedia) return toast("Photos pas encore activées (media.sql).");
      const f = await pickPhoto(true);
      if (!f) return;
      const vid = f.type.startsWith("video/");
      if (vid && f.size > MAX_VIDEO) return toast("Vidéo trop lourde (max 50 Mo, environ 1 à 2 minutes).");
      photo = f;
      const sp = $("#sp", el);
      sp.style.background = vid ? "#000" : `#000 center/cover url(${URL.createObjectURL(f)})`;
      $("#stPhoto", el).textContent = vid ? "✔ Vidéo choisie (touche pour changer)" : "✔ Photo choisie (touche pour changer)";
    };
    $("#stGo", el).onclick = async (e) => {
      const content = $("#st", el).value.trim();
      if (!content && !photo) return toast("Écris quelque chose ou ajoute une photo ✍️");
      e.target.disabled = true;
      const row = { group_id: S.gid, content, bg };
      if (photo) {
        try { row.image_url = await uploadPhoto(photo); }
        catch (err) { e.target.disabled = false; return toast("Envoi impossible : " + err.message); }
      }
      const { error } = await db.from("stories").insert(row);
      if (error) { e.target.disabled = false; return toast("Story non publiée : " + error.message); }
      el.remove(); toast("Story publiée ✔");
      loadStories();
    };
    setTimeout(() => $("#st", el).focus(), 50);
  }

  function openStory(uid) {
    const groups = storyGroups();
    let gi = groups.findIndex((g) => g.uid === uid);
    if (gi < 0) return;
    let si = 0, timer = null;
    const seen = seenStories();
    const first = groups[gi].list.findIndex((x) => !seen.has(x.id));
    si = first > 0 ? first : 0;
    const ov = document.createElement("div");
    ov.className = "viewer";
    document.body.appendChild(ov);
    const close = () => { clearTimeout(timer); ov.remove(); renderStories(); };
    function show() {
      clearTimeout(timer);
      const g = groups[gi];
      const st = g.list[si];
      markSeen([st.id]);
      ov.style.background = st.image_url ? "#000" : STORY_BG[st.bg] || STORY_BG[0];
      ov.innerHTML = `
        <div class="vbars">${g.list.map((_, i) => `<i class="${i < si ? "done" : i === si ? "run" : ""}"></i>`).join("")}</div>
        <div class="vhead">${avatar(g.name, 38, g.avatar)}<div><b>${esc(g.uid === S.user.id ? "Ta story" : g.name)}</b><small>${ago(st.created_at)}</small></div>
          ${g.uid === S.user.id ? `<button class="vbtn" id="vDel" aria-label="Supprimer">🗑</button>` : ""}<button class="vbtn" id="vX" aria-label="Fermer">✕</button></div>
        ${st.image_url ? (isVideo(st.image_url) ? `<video class="vimg" id="vVid" src="${esc(st.image_url)}" playsinline autoplay></video>` : `<img class="vimg" src="${esc(st.image_url)}" alt="">`) : ""}${st.content ? `<div class="vtext ${st.image_url ? "cap" : ""}">${esc(st.content)}</div>` : ""}
        <button class="vnav l" id="vPrev" aria-label="Précédent"></button><button class="vnav r" id="vNext" aria-label="Suivant"></button>`;
      $("#vX", ov).onclick = close;
      $("#vPrev", ov).onclick = prev;
      $("#vNext", ov).onclick = next;
      const del = $("#vDel", ov);
      if (del) del.onclick = async () => {
        if (!confirm("Supprimer cette story ?")) return;
        const r = await db.from("stories").delete().eq("id", st.id);
        if (r.error) return toast("Suppression impossible.");
        S.stories = S.stories.filter((x) => x.id !== st.id);
        close();
      };
      const vv = $("#vVid", ov);
      if (vv) {
        vv.onended = next;
        vv.play().catch(() => { vv.muted = true; vv.play().catch(() => {}); });
        timer = setTimeout(next, 45000);
      } else timer = setTimeout(next, 5000);
    }
    function next() {
      if (si + 1 < groups[gi].list.length) { si++; show(); }
      else if (gi + 1 < groups.length) { gi++; si = 0; show(); }
      else close();
    }
    function prev() {
      if (si > 0) { si--; show(); }
      else if (gi > 0) { gi--; si = 0; show(); }
      else show();
    }
    show();
  }

  // ---------- Profil (public dans le groupe) ----------
  function openProfile(uid) {
    if (S.tab !== "profile") S.prev = S.tab;
    S.profileId = uid;
    go("profile");
  }
  async function profileView() {
    const v = $("#view");
    const uid = S.profileId || S.user.id;
    const mine = uid === S.user.id;
    v.innerHTML = `<div class="chathead"><button class="round dark" id="pBack" aria-label="Retour">${icon("back", 22)}</button><b>Profil</b></div><p class="muted center">Chargement…</p>`;
    $("#pBack").onclick = () => go(S.prev && S.prev !== "profile" ? S.prev : "home");
    let pr = await db.from("profiles").select("id,username,bio,field,full_name" + AU()).eq("id", uid).maybeSingle();
    if (pr.error) pr = await db.from("profiles").select("id,username").eq("id", uid).maybeSingle();
    const prof = pr.data || { id: uid, username: mine ? S.profile.username : "Ami" };
    if (S.tab !== "profile") return;
    const hasStory = S.stories.some((x) => x.user_id === uid);
    v.innerHTML = `
      <div class="chathead"><button class="round dark" id="pBack" aria-label="Retour">${icon("back", 22)}</button><b>${esc(prof.username)}</b></div>
      <section class="pcard">
        <div class="cover"></div>
        <div class="pav ${hasStory ? "hasstory" : ""}">${avatar(prof.username, 96, prof.avatar_url)}</div>
        <h2>${esc(prof.username)}</h2>
        ${prof.full_name ? `<p class="muted center">${esc(prof.full_name)}</p>` : ""}
        ${prof.field ? `<p class="center"><span class="role">${esc(prof.field)}</span></p>` : ""}
        <p class="bio" id="bioTxt">${prof.bio ? esc(prof.bio) : `<span class="muted">${mine ? "Ajoute une bio pour te présenter 🙂" : "Pas encore de bio."}</span>`}</p>
        <div class="stats"><div class="stat"><b id="pPosts">…</b><span>publications</span></div></div>
        ${mine ? `<button class="btn ghost" id="editPhoto">📷 Changer ma photo</button><button class="btn ghost" id="editBio">✏️ Modifier mes informations</button>` : `<button class="btn" id="pMsg">💬 Envoyer un message</button><button class="btn ghost" id="pDuel">⚔️ Défier ${esc(prof.username)}</button>`}
        <div id="bioBox"></div>
      </section>
      <h3 class="sect pad2">Publications</h3>
      <div id="feed"><p class="muted center">Chargement…</p></div>`;
    $("#pBack").onclick = () => go(S.prev && S.prev !== "profile" ? S.prev : "home");
    if (mine) $("#editPhoto").onclick = async () => {
      if (!S.hasMedia) return sheet(`<p class="ko">Les photos ne sont pas encore activées.</p><p class="muted">Lance <code>media.sql</code> dans Supabase.</p>`);
      const f = await pickPhoto();
      if (!f) return;
      try {
        const url = await uploadPhoto(f);
        const r = await db.from("profiles").update({ avatar_url: url }).eq("id", S.user.id);
        if (r.error) throw r.error;
        S.profile.avatar_url = url; toast("Photo mise à jour ✔"); profileView();
      } catch (err) { toast("Photo non enregistrée : " + err.message); }
    };
    if (mine) $("#editBio").onclick = () => {
      $("#bioBox").innerHTML = `<form id="bioForm">
        <label>Prénom et nom<input name="n" maxlength="60" value="${esc(prof.full_name || "")}"></label>
        <label>Domaine d'activité<select name="f"><option value="">—</option>${FIELDS.map((x) => `<option ${x === prof.field ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label>Présentation<textarea name="b" rows="3" maxlength="150" placeholder="Ex : J'apprends l'anglais pour voyager ✈️">${esc(prof.bio || "")}</textarea></label>
        <button class="btn">Enregistrer</button></form>`;
      $("#bioForm").onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        const upd = { bio: f.b.value.trim() || null, full_name: f.n.value.trim() || null, field: f.f.value || null };
        const r = await db.from("profiles").update(upd).eq("id", S.user.id);
        if (r.error) return toast("Informations non enregistrées.");
        S.profile.bio = upd.bio; toast("Enregistré ✔"); profileView();
      };
    };
    else { $("#pDuel").onclick = () => { S.duelFriend = uid; S.sub = "duel"; go("learn"); }; $("#pMsg").onclick = () => { S.dmWith = uid; S.prev = "profile"; go("dm"); }; }
    const box = $("#feed");
    box.onclick = feedClick;
    box.onsubmit = commentSubmit;
    if (!S.gid) { box.innerHTML = ""; return; }
    const { data, error } = await db.from("posts")
      .select(`id,user_id,content,created_at${IU()},author:profiles!user_id(username${AU()}),post_likes(user_id),comments(id,user_id,content,created_at,author:profiles!user_id(username${AU()}))`)
      .eq("group_id", S.gid).eq("user_id", uid).order("created_at", { ascending: false }).limit(30);
    if (!box.isConnected) return;
    if (error) { box.innerHTML = notReady(error.message); return; }
    S.posts = data || [];
    $("#pPosts").textContent = S.posts.length;
    renderFeed();
    if (!S.posts.length) box.innerHTML = `<p class="muted center empty">Aucune publication pour l'instant.</p>`;
  }


  // ---------- Notifications ----------
  async function notifsView() {
    const v = $("#view");
    v.innerHTML = `<h2>Notifications</h2><p class="muted center">Chargement…</p>`;
    const { data, error } = await db.from("notifications")
      .select(`id,type,read,created_at,post_id,actor:profiles!actor_id(username${AU()}),post:posts(content)`)
      .order("created_at", { ascending: false }).limit(40);
    if (S.tab !== "notifs") return;
    if (error) { v.innerHTML = `<h2>Notifications</h2>` + notReady(error.message); return; }
    const rows = data || [];
    const txt = (n) => {
      const who = `<b>${esc(n.actor?.username || "Un ami")}</b>`;
      const snip = n.post?.content ? ` « ${esc(n.post.content.slice(0, 50))}${n.post.content.length > 50 ? "…" : ""} »` : "";
      if (n.type === "like") return `${who} a aimé ta publication${snip}`;
      if (n.type === "comment") return `${who} a commenté ta publication${snip}`;
      return `${who} t'a défié en duel ⚔️`;
    };
    v.innerHTML = `<h2>Notifications</h2>` + (rows.length
      ? `<div class="notifs">${rows.map((n) => `<button class="notif ${n.read ? "" : "unread"}" data-t="${n.type}">${avatar(n.actor?.username, 44, n.actor?.avatar_url)}<span>${txt(n)}<br><small>${ago(n.created_at)}</small></span></button>`).join("")}</div>`
      : `<p class="muted center">Rien pour l'instant. Publie quelque chose pour animer le groupe ! 🎉</p>`);
    v.querySelectorAll(".notif").forEach((b) => (b.onclick = () => { if (b.dataset.t === "duel") { S.sub = "duel"; go("learn"); } else go("home"); }));
    if (rows.some((n) => !n.read)) {
      await db.from("notifications").update({ read: true }).eq("read", false);
      S.unread = 0; setBadge("notifs", 0);
    }
  }

  // ---------- Classes ----------
  const LEVELS = { A: ["Classe A", "1re année · Débutant"], B: ["Classe B", "2e année"], C: ["Classe C", "3e année · Licence"], G: ["Classe G", "Master 1"], M: ["Classe M", "Master 2"] };
  const KINDS = { course: ["📘", "Cours"], control: ["📝", "Contrôle"], exam: ["🎓", "Examen"] };
  const fmtDate = (iso) => new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const fmtHour = (d) => d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const clsErr = (m) => String(m || "").replace(/^.*?(Code incorrect|Cette séance[^"]*|Tu as déjà[^"]*|Temps écoulé|Réservé au professeur|Chaque question[^"]*|Accès refusé[^"]*|Tu as quitté[^"]*)$/s, "$1");

  async function classView(box) {
    box.innerHTML = `<p class="muted center">Chargement…</p>`;
    const [r, res] = await Promise.all([db.rpc("class_overview", { p_level: S.classLevel || null }), db.rpc("my_results")]);
    if (!box.isConnected) return;
    if (r.error) { box.innerHTML = notReady(r.error.message).replace("social.sql", "classes.sql"); return; }
    const o = r.data;
    S.classLevel = o.level; S.co = o;
    const skew = new Date(o.now).getTime() - Date.now();
    const nowS = () => new Date(Date.now() + skew);
    const sem = S.classSem || 1;
    const T = o.is_teacher;
    const chips = Object.keys(LEVELS).map((l) => {
      const locked = !T && l !== o.my_level;
      return `<button class="lvl ${l === o.level ? "on" : ""} ${l === o.my_level && !T ? "mine" : ""} ${locked ? "locked" : ""}" data-lv="${l}"><b>${l}</b><small>${locked ? "🔒" : l === o.my_level && !T ? "Ma classe" : "&nbsp;"}</small></button>`;
    }).join("");
    let head = `<div class="lvls">${chips}</div>`;
    if (!T && o.my_level === "D") head += `<section class="card flat center"><h2>🎓 Félicitations !</h2><p>Tu as terminé toutes les classes. Tu es diplômé(e) de House of Success.</p></section>`;
    const sessions = (o.sessions || []).filter((s) => s.semester === sem);
    const status = (s) => {
      const start = s.starts_at ? new Date(s.starts_at) : null;
      const end = start ? new Date(start.getTime() + s.duration_min * 60000) : null;
      if (!s.published) return ["draft", "Brouillon"];
      if (!start) return ["wait", "À programmer"];
      if (s.done) return s.kind === "course" ? ["done", "Suivi ✅"] : ["done", `${s.score}/${s.total}`];
      const n = nowS();
      if (n < new Date(start.getTime() - 300000)) return ["wait", "À venir · " + fmtDate(start)];
      if (s.kind === "course") return ["open", "Ouvert · " + fmtDate(start)];
      if (n <= new Date(end.getTime() + 120000)) return ["open", "Ouvert jusqu'à " + fmtHour(end)];
      return ["miss", "Manqué (0)"];
    };
    const row = (s) => {
      const [st, txt] = status(s);
      return `<button class="sess ${st}" data-sid="${s.id}"><span class="si">${KINDS[s.kind][0]}</span><span class="sb"><b>${esc(s.kind === "course" ? s.title : KINDS[s.kind][1] + " " + s.seq + " · " + s.title)}</b>
        <small>${esc(txt)}${s.presenter === "ai" ? " · 🤖 Agent IA" : ""}${T && s.code ? " · Code : <code>" + esc(s.code) + "</code>" : ""}</small></span><span class="chev">›</span></button>`;
    };
    const group = (kind, label) => {
      const l = sessions.filter((s) => s.kind === kind);
      return `<h3 class="sect">${label}</h3>` + (l.length ? l.map(row).join("") : `<p class="muted small">Rien de programmé pour l'instant.</p>`);
    };
    let resCard = "";
    if (!T && o.level === o.my_level && res.data && res.data.s1) {
      const d = res.data, bar = (p) => `<div class="pbar"><i style="width:${Math.min(100, p || 0)}%"></i></div>`;
      resCard = `<section class="card flat"><h3>📊 Mes résultats</h3>
        <p class="muted">Semestre 1 : <b>${d.s1.avg}%</b></p>${bar(d.s1.avg)}
        <p class="muted">Semestre 2 : <b>${d.s2.avg}%</b></p>${bar(d.s2.avg)}
        <p>Moyenne de l'année : <b>${d.year}%</b> <small class="muted">(il faut 50% pour passer en classe supérieure)</small></p></section>`;
    }
    let follow = "";
    if (!T && o.level === o.my_level && res.data && res.data["s" + sem]) {
      const d = res.data, x = d["s" + sem], mx = d.max_abs || 3;
      const warn = x.abs >= mx ? `<p class="ko small">Tu as atteint la limite d'absences : tu n'as plus accès aux contrôles de ce semestre (note 0).</p>`
        : x.abs > 0 ? `<p class="small" style="color:#b45309">Encore ${mx - x.abs} absence(s) possible(s) avant d'être bloqué(e) aux contrôles.</p>` : "";
      const zw = x.zeros >= 2 ? `<p class="ko small">2 zéros dans un semestre : tu reprends l'année.</p>` : x.zeros === 1 ? `<p class="small" style="color:#b45309">Attention : au 2e zéro dans le semestre, tu reprends toute l'année.</p>` : "";
      follow = `<section class="card flat"><h3>⚠️ Mon suivi · semestre ${sem}</h3>
        <p>Absences : <b class="${x.abs >= mx ? "ko" : ""}">${x.abs} sur ${mx}</b> autorisées · Zéros : <b class="${x.zeros >= 2 ? "ko" : ""}">${x.zeros} sur 2</b></p>${warn}${zw}</section>`;
    }
    box.innerHTML = `${head}
      ${o.can_view ? `
      <section class="card flat"><h2>${LEVELS[o.level][0]} <small class="muted">· ${LEVELS[o.level][1]}</small></h2>
        <p class="muted small">Chaque semestre : des cours, 3 contrôles et 1 examen. Pour entrer dans une séance, il faut son code.</p></section>
      ${resCard}${follow}
      <div class="seg"><button data-sem="1" class="${sem === 1 ? "active" : ""}">Semestre 1</button><button data-sem="2" class="${sem === 2 ? "active" : ""}">Semestre 2</button></div>
      ${group("course", "📘 Cours")}${group("control", "📝 Contrôles")}${group("exam", "🎓 Examen")}
      ${T ? `<div class="trow"><button class="btn" id="newSess">➕ Nouvelle séance</button><button class="btn ghost" id="results">📊 Résultats</button></div>` : ""}`
      : `<section class="card flat"><p>🔒 Cette classe est réservée à ses élèves. Réussis ta classe (<b>${o.my_level}</b>) pour avancer.</p></section>`}`;
    box.querySelectorAll("[data-lv]").forEach((b) => (b.onclick = () => {
      if (b.classList.contains("locked")) return toast("Classe verrouillée 🔒 Réussis ta classe pour avancer.");
      S.classLevel = b.dataset.lv; classView(box);
    }));
    box.querySelectorAll("[data-sem]").forEach((b) => (b.onclick = () => { S.classSem = +b.dataset.sem; classView(box); }));
    box.querySelectorAll("[data-sid]").forEach((b) => (b.onclick = () => {
      const s = o.sessions.find((x) => x.id === b.dataset.sid);
      const [st, txt] = status(s);
      if (T) return teacherSheet(s, box);
      if (st === "wait") return toast(txt.replace("À venir · ", "Cette séance commence : "));
      if (st === "done" && s.kind !== "course") return toast(`Épreuve déjà rendue : ${s.score}/${s.total}`);
      if (st === "miss") return toast("Cette épreuve est terminée.");
      codeSheet(s);
    }));
    if (T) {
      $("#newSess").onclick = () => sessionEditor(null);
      $("#results").onclick = () => resultsSheet(o.level, box);
    }
  }

  function codeSheet(s) {
    sheet(`<h3>${KINDS[s.kind][0]} ${esc(s.title)}</h3><p class="muted">Entre le code donné par ton professeur.</p>
      ${s.kind !== "course" ? `<p class="ko small">⚠️ Une fois la séance ouverte, si tu quittes l'application, verrouilles l'écran ou changes d'appli, tu as <b>0 immédiatement</b>. Une seule tentative.</p>` : ""}
      <input id="codeIn" maxlength="12" autocomplete="off" autocapitalize="characters" placeholder="CODE" style="text-transform:uppercase;letter-spacing:.2em;text-align:center;font-size:1.3rem">
      <button class="btn" id="codeGo">Entrer dans la séance</button>`);
    $("#codeGo").onclick = async (e) => {
      e.target.disabled = true;
      const { data, error } = await db.rpc("open_session", { p_session: s.id, p_code: $("#codeIn").value });
      e.target.disabled = false;
      if (error) return toast(clsErr(error.message));
      document.querySelector(".sheetbg")?.remove();
      sessionPlayer(data);
    };
  }

  function teacherSheet(s, box) {
    sheet(`<h3>${KINDS[s.kind][0]} ${esc(s.title)}</h3>
      <p class="muted">Code : <code>${esc(s.code || "")}</code>${s.published ? "" : " · brouillon"}</p>
      <button class="btn" id="tPrev">👁 Aperçu</button><button class="btn ghost" id="tEdit">✏️ Modifier</button><button class="btn danger" id="tDel">🗑 Supprimer</button>`);
    $("#tPrev").onclick = async () => {
      const r = await db.rpc("open_session", { p_session: s.id, p_code: null });
      if (r.error) return toast(clsErr(r.error.message));
      document.querySelector(".sheetbg")?.remove(); sessionPlayer(r.data);
    };
    $("#tEdit").onclick = () => { document.querySelector(".sheetbg")?.remove(); sessionEditor(s.id); };
    $("#tDel").onclick = async () => {
      if (!confirm("Supprimer cette séance et tous ses résultats ?")) return;
      const r = await db.rpc("delete_session", { p_id: s.id });
      if (r.error) return toast(clsErr(r.error.message));
      document.querySelector(".sheetbg")?.remove(); toast("Séance supprimée"); classView(box);
    };
  }

  async function resultsSheet(level, box) {
    const r = await db.rpc("class_results", { p_level: level });
    if (r.error) return toast(clsErr(r.error.message));
    const rows = r.data || [];
    sheet(`<h3>📊 Résultats · ${LEVELS[level][0]}</h3>
      ${rows.length ? `<table class="rtab"><tr><th>Élève</th><th>S1</th><th>S2</th><th>Année</th><th title="Absences">Abs</th><th title="Zéros">Zér</th></tr>${rows.map((x) => `<tr><td>${esc(x.username)}</td><td>${x.s1}%</td><td>${x.s2}%</td><td class="${x.year >= 50 && x.z1 < 2 && x.z2 < 2 ? "ok" : "ko"}">${x.year}%</td><td>${x.abs1}/${x.abs2}</td><td class="${x.z1 >= 2 || x.z2 >= 2 ? "ko" : ""}">${x.z1}/${x.z2}</td></tr>`).join("")}</table>` : `<p class="muted">Aucun élève dans cette classe.</p>`}
      <div id="cheats"></div>
      <p class="muted small">Semestre = 40 % moyenne des contrôles + 60 % examen. Année = moyenne des 2 semestres. 50 % pour passer. Abs et Zér : semestre 1 / semestre 2. 2 zéros dans un semestre = reprise de l'année.</p>
      <button class="btn danger" id="closeYear">✅ Clôturer l'année de cette classe</button>`);
    db.rpc("class_cheats", { p_level: level }).then((cr) => {
      const el = $("#cheats"); if (!el || cr.error || !(cr.data || []).length) return;
      el.innerHTML = `<h3 class="sect">🚫 Sorties détectées</h3>` + cr.data.map((c) => `<div class="cheat"><span><b>${esc(c.username)}</b> · ${esc(c.title)}<br><small class="muted">${esc(c.reason || "")} · ${c.at ? fmtDate(c.at) : ""}</small></span><button class="btn small ghost" data-ex="${c.session_id}|${c.user_id}">Annuler le zéro</button></div>`).join("");
      el.querySelectorAll("[data-ex]").forEach((b) => (b.onclick = async () => {
        const [sid, uid] = b.dataset.ex.split("|");
        const x = await db.rpc("excuse_student", { p_session: sid, p_user: uid });
        if (x.error) return toast(clsErr(x.error.message));
        toast("Zéro annulé ✔"); document.querySelector(".sheetbg")?.remove(); resultsSheet(level, box);
      }));
    });
    $("#closeYear").onclick = async () => {
      if (!confirm(`Clôturer l'année de la ${LEVELS[level][0]} ?\nLes élèves à 50 % ou plus (et sans 2 zéros dans un semestre) passent en classe supérieure, les autres reprennent. Les séances sont recopiées en brouillon pour la nouvelle année.`)) return;
      const c = await db.rpc("close_year", { p_level: level, p_pass: 50 });
      if (c.error) return toast(clsErr(c.error.message));
      document.querySelector(".sheetbg")?.remove();
      toast(`Année clôturée : ${c.data.promoted} passent, ${c.data.repeated} reprennent.`); classView(box);
    };
  }

  // ----- Lecteur de séance (cours, contrôle, examen) -----
  function sessionPlayer(d) {
    const v = $("#view");
    v.className = "pad";
    clearInterval(S.examTimer);
    const who = d.presenter === "ai" ? "🤖 Agent IA" : "👨‍🏫 Professeur";
    const head = `<div class="shead"><button class="round dark" id="sBack" aria-label="Retour">${icon("back", 22)}</button><div><b>${esc(d.title)}</b><br><small class="muted">${KINDS[d.kind][1]} · ${who}${d.preview ? " · aperçu" : ""}</small></div></div>
      ${d.meet_url ? `<a class="btn ghost" href="${esc(d.meet_url)}" target="_blank" rel="noopener noreferrer">📹 Rejoindre la visio</a>` : ""}`;
    const back = () => { clearInterval(S.examTimer); S.sub = "class"; go("learn"); };
    if (d.kind === "course") {
      const steps = d.steps || [];
      let i = 0;
      const draw = () => {
        if (!steps.length) { v.innerHTML = head + `<p class="muted center">Le professeur n'a pas encore ajouté de contenu à ce cours.</p>`; $("#sBack").onclick = back; return; }
        const st = steps[i];
        v.innerHTML = `${head}<div class="pbar"><i style="width:${((i + 1) / steps.length) * 100}%"></i></div>
          <section class="card flat lesson">${st.title ? `<h2>${esc(st.title)}</h2>` : ""}<p>${esc(st.text || "").replace(/\n/g, "<br>")}</p></section>
          <div class="trow"><button class="btn ghost" id="sPrev" ${i === 0 ? "disabled" : ""}>← Précédent</button><button class="btn" id="sNext">${i === steps.length - 1 ? "Terminer ✅" : "Suivant →"}</button></div>
          <p class="muted center small">Étape ${i + 1} / ${steps.length}</p>`;
        $("#sBack").onclick = back;
        $("#sPrev").onclick = () => { i--; draw(); };
        $("#sNext").onclick = () => { if (i === steps.length - 1) { toast("Cours terminé 🎉"); back(); } else { i++; draw(); } };
      };
      return draw();
    }
    // contrôle / examen
    const qs = d.questions || [];
    if (d.preview) {
      v.innerHTML = head + qs.map((q, n) => `<section class="card flat"><b>${n + 1}. ${esc(q.q)}</b>${q.o.map((o) => `<p class="opt static">${esc(o)}</p>`).join("")}</section>`).join("") + `<p class="muted center">Aperçu : les élèves répondent une seule fois.</p>`;
      $("#sBack").onclick = back; return;
    }
    const skew = S.co ? new Date(S.co.now).getTime() - Date.now() : 0;
    const ends = d.ends_at ? new Date(d.ends_at).getTime() : Date.now() + d.duration_min * 60000;
    const answers = qs.map(() => -1);
    let i = 0, finished = false;
    document.body.classList.add("exam");
    const guard = () => {
      clearInterval(S.beat2); document.body.classList.remove("exam");
      document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", onGone);
    };
    const cheatNow = async (why) => {
      if (finished) return; finished = true; clearInterval(S.examTimer); guard();
      try { await db.rpc("exam_cheat", { p_session: d.id, p_reason: why }); } catch (e) {}
      v.className = "pad";
      v.innerHTML = `<section class="card flat center"><h2>🚫 Tu as quitté l'épreuve</h2><p>Ta note est <b>0</b>. Le professeur est prévenu.</p></section><button class="btn" id="sOk">Retour à ma classe</button>`;
      $("#sOk").onclick = back;
    };
    const onHide = () => { if (document.hidden) cheatNow("application quittée"); };
    const onGone = () => { if (!finished) { try { db.rpc("exam_cheat", { p_session: d.id, p_reason: "page fermée" }); } catch (e) {} } };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onGone);
    S.beat2 = setInterval(async () => {
      if (finished) return;
      try { const r = await db.rpc("exam_beat", { p_session: d.id }); if (r.data === "cheat") cheatNow("plus de signal"); } catch (e) {}
    }, 5000);
    S.guardOff = guard;
    const finish = async () => {
      if (finished) return; finished = true; clearInterval(S.examTimer); guard();
      const r = await db.rpc("submit_session", { p_session: d.id, p_answers: answers });
      if (r.error) { v.innerHTML = head + `<section class="card flat"><p class="ko">${esc(clsErr(r.error.message))}</p></section><button class="btn" id="sOk">Retour</button>`; $("#sBack").onclick = back; $("#sOk").onclick = back; return; }
      const x = r.data;
      v.innerHTML = `<section class="card flat center"><h2>${x.cheated ? "🚫" : x.pct >= 50 ? "🎉" : "💪"} ${x.score} / ${x.total}</h2><p>Ta note : <b>${x.pct}%</b></p><p class="muted">Elle compte dans ta moyenne du semestre.</p></section><button class="btn" id="sOk">Retour à ma classe</button>`;
      $("#sOk").onclick = back;
    };
    const draw = () => {
      const q = qs[i];
      v.innerHTML = `<div class="shead"><b>${esc(d.title)}</b><span class="timer" id="tm"></span></div>
        <div class="pbar"><i style="width:${(i / qs.length) * 100}%"></i></div>
        <section class="card flat"><b>${i + 1}. ${esc(q.q)}</b>${q.o.map((o, k) => `<button class="opt ${answers[i] === k ? "picked" : ""}" data-k="${k}">${esc(o)}</button>`).join("")}</section>
        <div class="trow"><button class="btn ghost" id="qPrev" ${i === 0 ? "disabled" : ""}>←</button><button class="btn" id="qNext">${i === qs.length - 1 ? "Rendre l'épreuve" : "Suivant →"}</button></div>`;
      v.querySelectorAll("[data-k]").forEach((b) => (b.onclick = () => { answers[i] = +b.dataset.k; v.querySelectorAll("[data-k]").forEach((x) => x.classList.toggle("picked", x === b)); }));
      $("#qPrev").onclick = () => { i--; draw(); };
      $("#qNext").onclick = () => { if (i === qs.length - 1) { if (confirm("Rendre l'épreuve ? Tu ne pourras plus la modifier.")) finish(); } else { i++; draw(); } };
      tick();
    };
    const tick = () => {
      const left = Math.max(0, Math.floor((ends - (Date.now() + skew)) / 1000));
      const el = $("#tm"); if (el) el.textContent = `⏱ ${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
      if (left <= 0) finish();
    };
    if (!qs.length) { guard(); v.innerHTML = head + `<p class="muted center">Cette épreuve n'a pas de questions.</p>`; $("#sBack").onclick = back; return; }
    draw();
    S.examTimer = setInterval(tick, 1000);
  }

  // ----- Éditeur du professeur -----
  const toLocalInput = (iso) => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const stepsToText = (steps) => (steps || []).map((s) => (s.title ? "# " + s.title + "\n" : "") + (s.text || "")).join("\n\n");
  const textToSteps = (t) => t.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const m = b.match(/^#\s*(.+)\n?([\s\S]*)$/);
    return m ? { title: m[1].trim(), text: m[2].trim() } : { title: "", text: b };
  });
  const qsToText = (qs) => (qs || []).map((q) => q.q + "\n" + q.o.map((o, k) => (k === q.a ? "* " : "") + o).join("\n")).join("\n\n");
  function textToQs(t) {
    const out = [];
    const blocks = t.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    for (let n = 0; n < blocks.length; n++) {
      const lines = blocks[n].split("\n").map((l) => l.trim()).filter(Boolean);
      const opts = lines.slice(1);
      const good = opts.map((o, k) => (o.startsWith("*") ? k : -1)).filter((k) => k >= 0);
      if (lines.length < 3 || opts.length > 5) throw new Error(`Question ${n + 1} : écris la question puis 2 à 5 réponses.`);
      if (good.length !== 1) throw new Error(`Question ${n + 1} : marque la bonne réponse avec une * au début (une seule).`);
      out.push({ q: lines[0], o: opts.map((o) => o.replace(/^\*\s*/, "")), a: good[0] });
    }
    return out;
  }

  async function sessionEditor(id) {
    const v = $("#view");
    v.className = "pad";
    let s = { kind: "course", semester: S.classSem || 1, seq: 1, title: "", description: "", starts_at: null, duration_min: 60, presenter: "teacher", meet_url: "", steps: [], questions: [], published: false, code: "" };
    if (id) {
      const r = await db.rpc("session_admin", { p_id: id });
      if (r.error) return toast(clsErr(r.error.message));
      s = { ...s, ...r.data, meet_url: r.data.meet_url || "" };
    }
    const lv = S.classLevel;
    const sel = (n, opts, cur) => `<select id="${n}">${opts.map(([k, l]) => `<option value="${k}" ${String(k) === String(cur) ? "selected" : ""}>${l}</option>`).join("")}</select>`;
    v.innerHTML = `<div class="shead"><button class="round dark" id="eBack" aria-label="Retour">${icon("back", 22)}</button><b>${id ? "Modifier" : "Nouvelle"} séance · ${LEVELS[lv][0]}</b></div>
      <label>Type ${sel("eKind", [["course", "📘 Cours"], ["control", "📝 Contrôle"], ["exam", "🎓 Examen"]], s.kind)}</label>
      <label>Semestre ${sel("eSem", [[1, "Semestre 1"], [2, "Semestre 2"]], s.semester)}</label>
      <label id="seqL">Numéro ${sel("eSeq", [[1, "1"], [2, "2"], [3, "3"]], s.seq)}<small class="muted">Contrôles : 1, 2 ou 3. Examen : 1.</small></label>
      <label>Titre<input id="eTitle" maxlength="80" value="${esc(s.title)}" placeholder="Ex : Les verbes irréguliers"></label>
      <label>Description (facultatif)<input id="eDesc" maxlength="300" value="${esc(s.description)}"></label>
      <label>Date et heure<input id="eStart" type="datetime-local" value="${toLocalInput(s.starts_at)}"></label>
      <label>Durée (minutes)<input id="eDur" type="number" min="5" max="240" value="${s.duration_min}"></label>
      <label>Qui présente ${sel("ePres", [["teacher", "👨‍🏫 Le professeur"], ["ai", "🤖 L'agent IA (cours préparé)"]], s.presenter)}</label>
      <label>Lien de visio (facultatif, https://…)<input id="eMeet" value="${esc(s.meet_url)}" placeholder="https://meet.jit.si/MaClasse"></label>
      <label>Code d'entrée<input id="eCode" maxlength="12" value="${esc(s.code || "")}" placeholder="Laisse vide : un code est créé" style="text-transform:uppercase"></label>
      <label id="stepsL">Contenu du cours<textarea id="eSteps" rows="8" placeholder="# Titre de l'étape 1&#10;Texte de l'étape.&#10;&#10;# Titre de l'étape 2&#10;Texte…">${esc(stepsToText(s.steps))}</textarea><small class="muted">Sépare chaque étape par une ligne vide. Une ligne qui commence par # est le titre de l'étape.</small></label>
      <label id="qsL">Questions<textarea id="eQs" rows="10" placeholder="What is the past of go?&#10;goed&#10;* went&#10;gone">${esc(qsToText(s.questions))}</textarea><small class="muted">Une question, puis ses réponses, une par ligne. Mets une * devant la bonne. Ligne vide entre deux questions.</small><small id="qCount" class="muted"></small></label>
      <label class="chk"><input id="ePub" type="checkbox" ${s.published ? "checked" : ""}> Publier (visible par les élèves)</label>
      <button class="btn" id="eSave">Enregistrer</button>`;
    const sync = () => {
      const k = $("#eKind").value;
      $("#seqL").hidden = k === "course"; $("#qsL").hidden = k === "course"; $("#stepsL").hidden = k !== "course";
      $("#eSeq").querySelectorAll("option").forEach((o) => (o.hidden = k === "exam" && o.value !== "1"));
      if (k === "exam") $("#eSeq").value = "1";
    };
    $("#eKind").onchange = sync; sync();
    $("#eQs").oninput = () => { try { $("#qCount").textContent = textToQs($("#eQs").value).length + " question(s) reconnue(s)"; } catch (e) { $("#qCount").textContent = e.message; } };
    $("#eQs").oninput();
    $("#eBack").onclick = () => { S.sub = "class"; go("learn"); };
    $("#eSave").onclick = async (e) => {
      const kind = $("#eKind").value;
      let questions = [];
      try { if (kind !== "course") questions = textToQs($("#eQs").value); } catch (err) { return toast(err.message); }
      if ($("#eTitle").value.trim().length < 3) return toast("Donne un titre à la séance.");
      const meet = $("#eMeet").value.trim();
      if (meet && !/^https:\/\/\S+$/.test(meet)) return toast("Le lien de visio doit commencer par https://");
      const payload = { id: id || null, level: lv, semester: +$("#eSem").value, kind, seq: kind === "course" ? 1 : +$("#eSeq").value,
        title: $("#eTitle").value.trim(), description: $("#eDesc").value.trim(),
        starts_at: $("#eStart").value ? new Date($("#eStart").value).toISOString() : null,
        duration_min: +$("#eDur").value || 60, presenter: $("#ePres").value, meet_url: meet || null,
        code: $("#eCode").value.trim(), steps: kind === "course" ? textToSteps($("#eSteps").value) : [], questions,
        published: $("#ePub").checked };
      e.target.disabled = true;
      const r = await db.rpc("save_session", { p: payload });
      e.target.disabled = false;
      if (r.error) return toast(/one_control_exam_slot/.test(r.error.message) ? "Ce contrôle/examen existe déjà pour ce semestre." : clsErr(r.error.message));
      toast("Séance enregistrée ✔"); S.sub = "class"; S.classSem = payload.semester; go("learn");
    };
  }

  // ---------- Apprendre ----------
  function learnView() {
    const v = $("#view");
    v.innerHTML = `
      <div class="seg"><button data-sub="class" class="${S.sub === "class" || !S.sub ? "active" : ""}">🏫 Ma classe</button><button data-sub="duel" class="${S.sub === "duel" ? "active" : ""}">⚔️ Duels</button></div>
      <div id="lbody"></div>`;
    v.querySelectorAll("[data-sub]").forEach((b) => (b.onclick = () => { S.sub = b.dataset.sub; learnView(); }));
    const box = $("#lbody");
    if (S.sub === "duel") {
      if (!curGroup()) box.innerHTML = `<section class="card flat"><p>Les duels se jouent entre amis d'un même groupe.</p><button class="btn" id="g2">Créer ou rejoindre un groupe</button></section>`, ($("#g2").onclick = () => go("friends"));
      else duelView(box);
    } else classView(box);
  }

  function quizHome(box) {
    const done = S.stats.dailyDone;
    box.innerHTML = `
      <div class="stats"><div class="stat"><b>${S.stats.points}</b><span>points</span></div><div class="stat"><b>${S.stats.streak} 🔥</b><span>jours d'affilée</span></div></div>
      <section class="card flat"><h3>🎯 Défi du jour</h3><p class="muted">5 questions, points doublés — une tentative par jour.</p>
        ${done ? `<p class="ok">✅ Terminé aujourd'hui, bravo !</p>` : `<button class="btn" id="dailyBtn">Relever le défi</button>`}</section>
      <h3 class="sect">Choisis un thème</h3>` +
      window.CATEGORIES.map((c) => `<button class="card flat cat" data-cat="${c.id}"><span class="emoji">${c.emoji}</span><span><b>${esc(c.title)}</b><br><small>${esc(c.desc)}</small></span></button>`).join("") +
      `<button class="card flat cat" data-cat="mix"><span class="emoji">🎲</span><span><b>Mélange</b><br><small>Un peu de tout</small></span></button>`;
    if (!done) $("#dailyBtn").onclick = () => runQuiz({ id: "daily-" + todayKey(), title: "Défi du jour", questions: dailyQuestions(), mult: 2 });
    box.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.cat;
      const pool = id === "mix" ? window.QUESTIONS : window.QUESTIONS.filter((q) => q.c === id);
      const title = id === "mix" ? "Mélange" : window.CATEGORIES.find((c) => c.id === id).title;
      runQuiz({ id: "quiz-" + id, title, questions: shuffle(pool).slice(0, 8), mult: 1 });
    }));
  }
  function runQuiz({ id, title, questions, mult, save, back }) {
    leaveChat();
    let i = 0, score = 0;
    const v = $("#view");
    v.className = "pad";
    function show() {
      const q = questions[i];
      v.innerHTML = `
        <div class="qhead"><button class="link" id="quit">✕ Quitter</button><span>${esc(title)} · ${i + 1}/${questions.length}</span></div>
        <div class="bar"><i style="width:${(i / questions.length) * 100}%"></i></div>
        <div class="card question"><h3>${esc(q.q)}</h3>
          ${q.o.map((o, k) => `<button class="opt" data-k="${k}">${esc(o)}</button>`).join("")}
          <div id="fb"></div>
        </div>`;
      $("#quit").onclick = () => go("learn");
      v.querySelectorAll(".opt").forEach((b) => (b.onclick = () => answer(+b.dataset.k)));
    }
    function answer(k) {
      const q = questions[i];
      const ok = k === q.a;
      if (ok) score++;
      v.querySelectorAll(".opt").forEach((b) => {
        b.disabled = true;
        if (+b.dataset.k === q.a) b.classList.add("good");
        else if (+b.dataset.k === k) b.classList.add("bad");
      });
      $("#fb").innerHTML = `<p class="${ok ? "ok" : "ko"}">${ok ? "✅ Bravo !" : "❌ Pas tout à fait."} ${esc(q.tip || "")}</p>
        <button class="btn" id="next">${i + 1 < questions.length ? "Suivant" : "Voir mon score"}</button>`;
      $("#next").onclick = () => { i++; i < questions.length ? show() : finish(); };
    }
    async function finish() {
      const points = score * 10 * mult;
      v.innerHTML = `<div class="card result"><div class="big">${score === questions.length ? "🏆" : score >= questions.length / 2 ? "👏" : "💪"}</div>
        <h2>${score} / ${questions.length}</h2><p>+${points} points</p><p class="muted" id="saveState">Enregistrement…</p><p id="duelRes"></p>
        <button class="btn" id="again">${back ? esc(back.label) : "Rejouer / autre quiz"}</button><span id="shareBox"></span><button class="btn ghost" id="home">Accueil</button></div>`;
      $("#again").onclick = () => (back ? back.fn() : go("learn"));
      $("#home").onclick = () => go("home");
      const r = save ? await save(score, points) : await db.from("attempts").insert({ quiz_id: id, score, total: questions.length, points });
      const st = $("#saveState");
      if (st) st.textContent = r.error ? (save ? "⚠️ Score non enregistré : " + r.error.message : "⚠️ Score non enregistré (déjà joué aujourd'hui ?)") : "Score enregistré ✔";
      if (r.error) return;
      const dr = $("#duelRes");
      if (dr && r.data && r.data.status === "done") {
        const win = r.data.winner === S.user.id;
        dr.innerHTML = r.data.winner ? (win ? `<b class="ok">🏆 Duel gagné ! ${r.data.mine} – ${r.data.theirs} (+20 pts)</b>` : `<b class="ko">😅 Duel perdu ${r.data.mine} – ${r.data.theirs}. Revanche ?</b>`) : `<b>🤝 Égalité ${r.data.mine} – ${r.data.theirs} (+10 pts)</b>`;
      } else if (dr && r.data && r.data.status === "open") {
        dr.innerHTML = `<span class="muted">⏳ Ton adversaire n'a pas encore joué. Le résultat apparaîtra dans l'onglet Duels.</span>`;
      }
      await loadStats();
      updTop();
      const sb = $("#shareBox");
      if (sb && !save && curGroup()) {
        sb.innerHTML = `<button class="btn ghost" id="share">📣 Partager mon score sur le fil</button>`;
        $("#share").onclick = async (e) => {
          e.target.disabled = true;
          const r2 = await db.from("posts").insert({ group_id: S.gid, content: `I got ${score}/${questions.length} on the “${title}” quiz 🎯` });
          if (r2.error) { e.target.disabled = false; return toast("Partage impossible (social.sql lancé ?)"); }
          toast("Partagé sur le fil 📣"); go("home");
        };
      }
    }
    show();
  }

  // ---------- Amis ----------
  async function fetchLeaderboard() {
    const { data, error } = await db.rpc("leaderboard", { p_group: S.gid });
    if (error) { toast("Classement indisponible."); return []; }
    return data || [];
  }

  const roleLabel = (m) => m.role === "admin" ? "Administrateur" : m.role === "teacher" ? "Professeur" : `Élève · Classe ${m.level || "A"}`;
  function friendsView() {
    const v = $("#view");
    const g = curGroup();
    const forms = `
      <section class="card flat">
        <form id="createForm" class="inline"><input name="name" required minlength="3" maxlength="30" placeholder="Nom du nouveau groupe"><button class="btn">Créer</button></form>
        <form id="joinForm" class="inline"><input name="code" required maxlength="8" placeholder="Code d'invitation" style="text-transform:uppercase"><button class="btn ghost">Rejoindre</button></form>
      </section>`;
    v.innerHTML = `
      ${g ? `<div class="ghead">
        ${S.groups.length > 1 ? `<select id="gsel">${S.groups.map((x) => `<option value="${x.id}" ${x.id === g.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>` : `<h2>${esc(g.name)}</h2>`}
        <button class="pill code" id="copyCode">Code : ${esc(g.code)} 📋</button></div>` : `<p>Crée un groupe et partage son code à tes amis, ou rejoins celui d'un ami.</p>`}
      <section class="card flat"><h3>👥 Membres de HOS</h3>
        <input id="mSearch" type="search" placeholder="🔍 Rechercher un nom ou un domaine" autocomplete="off">
        <div class="mchips" id="mChips"></div>
        <div id="members"><p class="muted">Chargement…</p></div></section>
      <details class="more" ${g ? "" : "open"}><summary>${g ? "Créer / rejoindre un autre groupe" : "Créer ou rejoindre un groupe"}</summary>${forms}</details>`;
    if ($("#gsel")) $("#gsel").onchange = (e) => { S.gid = e.target.value; try { localStorage.setItem("hos_gid", S.gid); } catch (x) {} go("friends"); };
    if ($("#copyCode")) $("#copyCode").onclick = async () => {
      const text = `Rejoins mon groupe House of Success avec le code : ${g.code}`;
      try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(g.code); toast("Code copié !"); } } catch (e) {}
    };
    bindGroupForms();
    let all = [], mine = new Set(), flt = "";
    const draw = () => {
      const box = $("#members"); if (!box) return;
      const q = ($("#mSearch").value || "").toLowerCase().trim();
      const list = all.filter((m) => (!flt || m.field === flt) && (!q || [m.username, m.full_name, m.field].some((x) => (x || "").toLowerCase().includes(q))));
      box.innerHTML = list.length ? list.map((m) => `
        <div class="mem"><span data-prof="${m.id}">${avatar(m.username, 44, m.avatar_url)}</span>
          <div class="mi"><b class="link2" data-prof="${m.id}">${esc(m.username)}</b>${m.full_name ? ` <small class="muted">${esc(m.full_name)}</small>` : ""}
            <div class="muted small">${m.field ? esc(m.field) + " · " : ""}<span class="role ${m.role}">${esc(roleLabel(m))}</span></div></div>
          ${m.id !== S.user.id && mine.has(m.id) ? `<button class="btn small ghost" data-msg="${m.id}">💬</button>` : ""}</div>`).join("") : `<p class="muted">Personne ne correspond.</p>`;
      box.querySelectorAll("[data-prof]").forEach((b) => (b.onclick = () => openProfile(b.dataset.prof)));
      box.querySelectorAll("[data-msg]").forEach((b) => (b.onclick = () => { S.dmWith = b.dataset.msg; S.prev = "friends"; go("dm"); }));
    };
    Promise.all([db.rpc("members"), S.gid ? db.from("group_members").select("user_id").eq("group_id", S.gid) : Promise.resolve({ data: [] })]).then(([r, gm]) => {
      if (S.tab !== "friends" || !$("#members")) return;
      if (r.error) { $("#members").innerHTML = `<p class="ko">Liste indisponible.</p><p class="muted">Lance <code>rules.sql</code> dans Supabase.</p>`; return; }
      all = r.data || []; mine = new Set((gm.data || []).map((x) => x.user_id));
      const fields = [...new Set(all.map((m) => m.field).filter(Boolean))].sort();
      $("#mChips").innerHTML = [["", "Tous"], ...fields.map((f) => [f, f])].map(([k, l]) => `<button class="chip ${k === flt ? "on" : ""}" data-f="${esc(k)}">${esc(l)}</button>`).join("");
      $("#mChips").querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { flt = b.dataset.f; $("#mChips").querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b)); draw(); }));
      $("#mSearch").oninput = draw;
      draw();
    });
  }

  function bindGroupForms() {
    const cf = $("#createForm"), jf = $("#joinForm");
    if (cf) cf.onsubmit = async (e) => {
      e.preventDefault();
      const { data, error } = await db.rpc("create_group", { p_name: new FormData(cf).get("name").trim() });
      if (error) return toast(error.message);
      S.gid = data.id; toast("Groupe créé 🎉");
      await loadGroups(); go("friends");
    };
    if (jf) jf.onsubmit = async (e) => {
      e.preventDefault();
      const { data, error } = await db.rpc("join_group", { p_code: new FormData(jf).get("code").trim().toUpperCase() });
      if (error) return toast(error.message.includes("introuvable") ? "Code introuvable." : error.message);
      S.gid = data; toast("Bienvenue dans le groupe 🎉");
      await loadGroups(); go("friends");
    };
  }

  // ---------- Menu ----------
  function menuView() {
    const g = curGroup();
    $("#view").innerHTML = `
      <section class="card flat profile">
        <div class="cover"></div>
        <div class="pav">${avatar(S.profile.username, 84, S.profile.avatar_url)}</div>
        <h2>${esc(S.profile.username)}</h2><p class="muted">${esc(S.user.email || "")}</p>
        <div class="stats"><div class="stat"><b>${S.stats.points}</b><span>points</span></div><div class="stat"><b>${S.stats.streak} 🔥</b><span>série</span></div></div>
        ${g ? `<p class="muted">Groupe : <b>${esc(g.name)}</b></p>` : ""}
      </section>
      <button class="btn" id="myProfile">👤 Voir et modifier mon profil</button>
      <section class="card flat"><h3>🌓 Apparence</h3>
        <div class="seg" id="themeSeg">${[["auto", "Auto"], ["light", "☀️ Clair"], ["dark", "🌙 Sombre"]].map(([k, l]) => `<button data-th="${k}" class="${getTheme() === k ? "active" : ""}">${l}</button>`).join("")}</div></section>
      ${S.groups.length > 1 ? `<section class="card flat"><h3>Mes groupes</h3>${S.groups.map((x) => `<button class="menurow" data-g="${x.id}">👥 ${esc(x.name)} ${x.id === S.gid ? "✔" : ""}</button>`).join("")}</section>` : ""}
      <section class="card flat"><h3>📲 Installer l'application</h3>
        <p class="muted">Android (Chrome) : menu ⋮ → « Installer l'application ».<br>iPhone (Safari) : Partager → « Sur l'écran d'accueil ».</p></section>
      <button class="btn danger" id="logout">Se déconnecter</button>`;
    root.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => { S.gid = b.dataset.g; try { localStorage.setItem("hos_gid", S.gid); } catch (x) {} toast("Groupe changé"); go("home"); }));
    $("#myProfile").onclick = () => openProfile(S.user.id);
    root.querySelectorAll("[data-th]").forEach((b) => (b.onclick = () => { applyTheme(b.dataset.th); root.querySelectorAll("[data-th]").forEach((x) => x.classList.toggle("active", x === b)); }));
    $("#logout").onclick = async () => { await db.auth.signOut(); };
  }

  // ---------- Messagerie privée ----------
  const UUID = /^[0-9a-f-]{36}$/i;
  async function msgsView() {
    const v = $("#view");
    v.innerHTML = `<div class="chathead"><button class="round dark" id="mBack" aria-label="Retour">${icon("back", 22)}</button><b>Messages</b></div><div class="pad" id="mBody"><p class="muted center">Chargement…</p></div>`;
    $("#mBack").onclick = () => go(S.prev && !["msgs", "dm", "chat"].includes(S.prev) ? S.prev : "home");
    const [mem, dms] = await Promise.all([
      S.gid ? db.from("group_members").select(`user_id,profiles(username${AU()})`).eq("group_id", S.gid) : Promise.resolve({ data: [] }),
      db.from("dms").select("id,sender,recipient,content,read,created_at").order("created_at", { ascending: false }).limit(300)
    ]);
    if (S.tab !== "msgs") return;
    const body = $("#mBody");
    if (dms.error) { body.innerHTML = notReady(dms.error.message).replace("social.sql", "media.sql"); return; }
    const people = {};
    (mem.data || []).forEach((m) => (people[m.user_id] = { name: m.profiles?.username || "Ami", av: m.profiles?.avatar_url }));
    const me = S.user.id;
    const convo = new Map();
    (dms.data || []).forEach((m) => {
      const other = m.sender === me ? m.recipient : m.sender;
      if (!convo.has(other)) convo.set(other, { last: m, unread: 0 });
      if (m.recipient === me && !m.read) convo.get(other).unread++;
    });
    const missing = [...convo.keys()].filter((id) => !people[id]);
    if (missing.length) {
      const r = await db.from("profiles").select("id,username" + AU()).in("id", missing);
      (r.data || []).forEach((p) => (people[p.id] = { name: p.username, av: p.avatar_url }));
    }
    if (S.tab !== "msgs") return;
    const friends = Object.entries(people).filter(([id]) => id !== me);
    body.innerHTML = `
      ${friends.length ? `<div class="mstrip">${friends.map(([id, p]) => `<button data-dm="${id}">${avatar(p.name, 56, p.av)}<small>${esc(p.name)}</small></button>`).join("")}</div>` : ""}
      ${S.gid ? `<button class="mrow" id="grpChat"><span class="av" style="width:52px;height:52px;background:#1877f2;font-size:1.4rem">👥</span><span><b>${esc(curGroup().name)}</b><br><small class="muted">Discussion de groupe</small></span></button>` : ""}
      ${[...convo.entries()].map(([id, c]) => {
        const p = people[id] || { name: "Ami" };
        return `<button class="mrow ${c.unread ? "unread" : ""}" data-dm="${id}">${avatar(p.name, 52, p.av)}<span><b>${esc(p.name)}</b><br><small class="muted">${c.last.sender === me ? "Vous : " : ""}${esc(c.last.content.slice(0, 40))} · ${ago(c.last.created_at)}</small></span>${c.unread ? `<i class="dot">${c.unread}</i>` : ""}</button>`;
      }).join("")}
      ${!convo.size ? `<p class="muted center">Aucune conversation privée. Touche un ami ci-dessus pour lui écrire. 👆</p>` : ""}`;
    body.querySelectorAll("[data-dm]").forEach((b) => (b.onclick = () => { S.dmWith = b.dataset.dm; go("dm"); }));
    const g = $("#grpChat"); if (g) g.onclick = () => go("chat");
  }

  async function dmView() {
    const v = $("#view"), me = S.user.id, other = S.dmWith;
    if (!other || !UUID.test(other)) return go("msgs");
    let name = "Ami", av = null;
    const pr = await db.from("profiles").select("id,username" + AU()).eq("id", other).maybeSingle();
    if (pr.data) { name = pr.data.username; av = pr.data.avatar_url; }
    if (S.tab !== "dm") return;
    v.innerHTML = `<div class="chathead"><button class="round dark" id="dBack" aria-label="Retour">${icon("back", 22)}</button><button class="who" id="dWho">${avatar(name, 36, av)}</button><b>${esc(name)}</b></div>
      <section class="chat"><div id="msgs" class="msgs"><p class="muted">Chargement…</p></div>
      <form id="dmForm" class="inline"><input name="m" maxlength="1000" required autocomplete="off" placeholder="Écris un message…"><button class="btn">Envoyer</button></form></section>`;
    $("#dBack").onclick = () => go(S.prev === "profile" ? "profile" : "msgs");
    $("#dWho").onclick = () => openProfile(other);
    const { data, error } = await db.from("dms").select("id,sender,recipient,content,created_at")
      .or(`and(sender.eq.${me},recipient.eq.${other}),and(sender.eq.${other},recipient.eq.${me})`)
      .order("created_at", { ascending: false }).limit(100);
    const list = $("#msgs");
    if (!list || S.tab !== "dm") return;
    if (error) { list.innerHTML = `<p class="ko">Messages privés indisponibles.</p><p class="muted">${esc(error.message)}</p>`; return; }
    const seen = new Set();
    const line = (m) => {
      if (seen.has(m.id)) return;
      seen.add(m.id);
      const e0 = list.querySelector(".empty"); if (e0) e0.remove();
      const el = document.createElement("div");
      el.className = "msg" + (m.sender === me ? " mine" : "");
      el.innerHTML = `<p>${esc(m.content)}</p><small>${ago(m.created_at)}</small>`;
      list.appendChild(el);
      list.scrollTop = list.scrollHeight;
    };
    list.innerHTML = "";
    if (!(data || []).length) list.innerHTML = `<p class="muted empty">Dis “Hello!” à ${esc(name)} 👋</p>`;
    (data || []).slice().reverse().forEach(line);
    const markRead = () => db.from("dms").update({ read: true }).eq("recipient", me).eq("sender", other).eq("read", false).then(() => { S.unreadDm = 0; });
    markRead();
    leaveChat();
    S.channel = db.channel("dm-" + me)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "dms", filter: `recipient=eq.${me}` }, (p) => {
        if (p.new.sender === other) { line(p.new); markRead(); }
      })
      .subscribe();
    $("#dmForm").onsubmit = async (e) => {
      e.preventDefault();
      const input = e.target.m, content = input.value.trim();
      if (!content) return;
      input.value = "";
      const r = await db.from("dms").insert({ recipient: other, content }).select("id,sender,recipient,content,created_at").single();
      if (r.error) { toast("Message non envoyé."); input.value = content; return; }
      line(r.data);
    };
  }

  // ---------- Discussion de groupe (temps réel) ----------
  function leaveChat() {
    if (S.channel) { db.removeChannel(S.channel); S.channel = null; }
  }
  async function chatView() {
    const box = $("#view");
    const gid = S.gid;
    if (!gid) { box.innerHTML = `<div class="chathead"><button class="round dark" id="chatBack">${icon("back", 22)}</button><b>Discussion</b></div><div class="pad"><p class="muted center">Rejoins d'abord un groupe pour discuter.</p></div>`; $("#chatBack").onclick = () => go("msgs"); return; }
    box.innerHTML = `<div class="chathead"><button class="round dark" id="chatBack" aria-label="Retour">${icon("back", 22)}</button><b>💬 ${esc(curGroup().name)}</b></div>
      <section class="chat"><div id="msgs" class="msgs"><p class="muted">Chargement…</p></div>
      <form id="msgForm" class="inline"><input name="m" maxlength="500" required autocomplete="off" placeholder="Écrivez en anglais 😉"><button class="btn">Envoyer</button></form></section>`;
    $("#chatBack").onclick = () => go("msgs");
    const names = {};
    const { data: members } = await db.from("group_members").select("user_id,profiles(username)").eq("group_id", gid);
    (members || []).forEach((m) => (names[m.user_id] = m.profiles?.username || "?"));
    const { data: msgs } = await db.from("messages").select("id,user_id,content,created_at").eq("group_id", gid).order("created_at", { ascending: false }).limit(50);
    const list = $("#msgs");
    if (!list || S.tab !== "chat" || S.gid !== gid) return;
    const seen = new Set();
    const line = (m) => {
      if (seen.has(m.id)) return;
      seen.add(m.id);
      const mine = m.user_id === S.user.id;
      const el = document.createElement("div");
      el.className = "msg" + (mine ? " mine" : "");
      el.innerHTML = `<small>${mine ? "Moi" : esc(names[m.user_id] || "Ami")}</small><p>${esc(m.content)}</p>`;
      list.appendChild(el);
      list.scrollTop = list.scrollHeight;
    };
    list.innerHTML = "";
    if (!(msgs || []).length) list.innerHTML = `<p class="muted empty">Pas encore de message. Dites “Hello!” 👋</p>`;
    (msgs || []).slice().reverse().forEach(line);
    leaveChat();
    S.channel = db.channel("chat-" + gid)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `group_id=eq.${gid}` }, (p) => {
        const e = list.querySelector(".empty"); if (e) e.remove();
        line(p.new);
      })
      .subscribe();
    $("#msgForm").onsubmit = async (e) => {
      e.preventDefault();
      const input = e.target.m;
      const content = input.value.trim();
      if (!content) return;
      input.value = "";
      const { data, error } = await db.from("messages").insert({ group_id: gid, content }).select("id,user_id,content,created_at").single();
      if (error) { toast("Message non envoyé."); input.value = content; return; }
      const e0 = list.querySelector(".empty"); if (e0) e0.remove();
      line(data); // affichage immédiat ; le doublon éventuel du temps réel est ignoré (seen)
    };
  }

  // ---------- Duels ----------
  async function fetchDuels() {
    if (!S.gid) return [];
    const { data, error } = await db.rpc("my_duels", { p_group: S.gid });
    return error ? [] : data || [];
  }
  const catName = (id) => (id === "mix" ? "Mélange" : (window.CATEGORIES.find((c) => c.id === id) || {}).title || id);

  function runDuel(d) {
    const questions = d.q_ids.map((i) => window.QUESTIONS[i]).filter(Boolean);
    if (questions.length !== d.q_ids.length) { toast("Ce duel utilise des questions qui n'existent plus."); return; }
    const other = d.challenger === S.user.id ? d.opponent_name : d.challenger_name;
    runQuiz({
      id: "duel-" + d.id,
      title: "Duel vs " + other,
      questions,
      mult: 1,
      save: (score) => db.rpc("submit_duel", { p_duel: d.id, p_score: score }),
      back: { label: "Retour aux duels", fn: () => { S.sub = "duel"; go("learn"); } }
    });
  }

  async function duelView(box) {
    const gid = S.gid;
    box.innerHTML = `<p class="muted">Chargement…</p>`;
    const [mem, res] = await Promise.all([
      db.from("group_members").select("user_id,profiles(username)").eq("group_id", gid),
      db.rpc("my_duels", { p_group: gid })
    ]);
    if (!box.isConnected || S.gid !== gid) return;
    if (res.error) {
      box.innerHTML = `<section class="card"><p class="ko">Les duels ne sont pas encore activés sur la base de données.</p><p class="muted">${esc(res.error.message)}</p></section>`;
      return;
    }
    const me = S.user.id;
    const list = res.data || [];
    const friends = (mem.data || []).filter((m) => m.user_id !== me);
    const other = (d) => esc(d.challenger === me ? d.opponent_name : d.challenger_name);
    const todo = list.filter((d) => d.status === "open" && !d.i_played);
    const wait = list.filter((d) => d.status === "open" && d.i_played);
    const done = list.filter((d) => d.status === "done");

    const cats = [...window.CATEGORIES.map((c) => [c.id, `${c.emoji} ${c.title}`]), ["mix", "🎲 Mélange"]];
    const challenge = friends.length
      ? `<section class="card"><h3>⚔️ Défier un ami</h3>
          <form id="duelForm">
            <label>Adversaire<select name="friend">${friends.map((f) => `<option value="${f.user_id}" ${f.user_id === S.duelFriend ? "selected" : ""}>${esc(f.profiles?.username || "Ami")}</option>`).join("")}</select></label>
            <label>Thème<select name="cat">${cats.map(([id, t]) => `<option value="${id}">${esc(t)}</option>`).join("")}</select></label>
            <button class="btn">Lancer le duel (8 questions)</button>
          </form></section>`
      : `<section class="card"><h3>⚔️ Défier un ami</h3><p class="muted">Aucun ami dans ce groupe pour l'instant. Partagez le code d'invitation, puis revenez ici pour lancer un duel.</p></section>`;

    const row = (d, right) => `<div class="duelrow"><span><b>${other(d)}</b><br><small>${esc(catName(d.category))}</small></span>${right}</div>`;
    const todoHtml = todo.length ? `<section class="card"><h3>🎯 À jouer (${todo.length})</h3>${todo.map((d) => row(d, `<button class="btn small" data-play="${d.id}">Jouer</button>`)).join("")}</section>` : "";
    const waitHtml = wait.length ? `<section class="card"><h3>⏳ En attente</h3>${wait.map((d) => row(d, `<small class="muted">Ton score : ${d.my_score}/${d.q_ids.length}<br>${other(d)} n'a pas encore joué</small>`)).join("")}</section>` : "";
    const doneHtml = done.length ? `<section class="card"><h3>🏁 Terminés</h3>${done.map((d) => {
      const tag = d.winner === me ? `<b class="ok">🏆 Gagné</b>` : d.winner ? `<b class="ko">Perdu</b>` : `<b>🤝 Égalité</b>`;
      return row(d, `<span class="right">${tag}<br><small>${d.my_score} – ${d.their_score}</small></span>`);
    }).join("")}</section>` : "";

    box.innerHTML = challenge + todoHtml + waitHtml + doneHtml + (!list.length ? `<p class="muted">Aucun duel pour l'instant. Défiez un ami ci-dessus !</p>` : "");

    box.querySelectorAll("[data-play]").forEach((b) => (b.onclick = () => runDuel(list.find((d) => d.id === b.dataset.play))));
    const form = $("#duelForm");
    if (form) form.onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const cat = f.get("cat");
      const pool = window.QUESTIONS.map((q, i) => [q, i]).filter(([q]) => cat === "mix" || q.c === cat);
      const ids = shuffle(pool).slice(0, 8).map(([, i]) => i);
      form.querySelector("button").disabled = true;
      const { data, error } = await db.rpc("create_duel", { p_group: gid, p_opponent: f.get("friend"), p_category: cat, p_qids: ids });
      if (error) { toast(error.message); form.querySelector("button").disabled = false; return; }
      toast("Duel lancé ! À toi de jouer ⚔️");
      const d = (await fetchDuels()).find((x) => x.id === data);
      if (d) runDuel(d); else duelView(box);
    };
  }

  // ---------- Filet de sécurité : réseau coupé / erreur imprévue ----------
  function netBanner() {
    let b = document.getElementById("netbar");
    if (!navigator.onLine) {
      if (!b) { b = document.createElement("div"); b.id = "netbar"; b.textContent = "📡 Pas de connexion internet"; document.body.appendChild(b); }
    } else if (b) b.remove();
  }
  window.addEventListener("online", netBanner);
  window.addEventListener("offline", netBanner);
  window.addEventListener("unhandledrejection", (e) => {
    e.preventDefault();
    toast(navigator.onLine ? "Oups, un souci. Réessaie." : "Pas de connexion internet.");
  });
  netBanner();

  // ---------- Lancement ----------
  db.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
      leaveChat(); clearInterval(S.poll); clearInterval(S.beat);
      S.booted = false; S.user = null; S.groups = []; S.gid = null; S.tab = "home"; S.sub = "class"; S.classLevel = null; S.stories = [];
      authView();
    } else if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
      // setTimeout évite de bloquer le client Supabase pendant l'événement
      setTimeout(() => boot(session.user), 0);
    }
  });
  db.auth.getSession().then(({ data }) => { if (!data.session) authView(); });
})();

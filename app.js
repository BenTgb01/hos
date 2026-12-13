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
    sub: "quiz",
    channel: null,
    prev: "home",
    duelFriend: null,
    unread: 0,
    duelsTodo: 0,
    poll: null,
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
  const COLORS = ["#4f46e5", "#0891b2", "#16a34a", "#d97706", "#db2777", "#7c3aed", "#dc2626", "#0d9488"];
  const avatar = (name, size = 40) => {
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
    back: '<path d="M15 5l-7 7 7 7"/>'
  };
  const icon = (n, s = 24) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;
  const curGroup = () => S.groups.find((g) => g.id === S.gid) || null;

  // ---------- Authentification ----------
  function authView(mode = "login") {
    const signup = mode === "signup";
    root.innerHTML = `
      <main class="auth">
        <div class="hero"><div class="logo">🏠</div><h1>House of Success</h1><p><b>HOS</b></p><p>Pratiquez l'anglais chaque jour, avec vos amis.</p></div>
        <form id="authForm" class="card">
          <h2>${signup ? "Créer un compte" : "Se connecter"}</h2>
          ${signup ? `<label>Pseudo<input name="username" required minlength="2" maxlength="20" placeholder="Ex : Koffi" autocomplete="nickname"></label>` : ""}
          <label>E-mail<input name="email" type="email" required autocomplete="email" placeholder="vous@exemple.com"></label>
          <label>Mot de passe<input name="password" type="password" required minlength="6" autocomplete="${signup ? "new-password" : "current-password"}" placeholder="6 caractères minimum"></label>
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
            options: { data: { username: f.get("username").trim() } }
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
    S.profile = prof || { id: user.id, username: user.user_metadata?.username || "Moi" };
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
  const TABS = [["home", "home", "Accueil"], ["learn", "learn", "Apprendre"], ["friends", "friends", "Amis"], ["notifs", "bell", "Alertes"], ["menu", "menu", "Menu"]];
  function shell() {
    root.innerHTML = `
      <div class="sticky">
        <header class="top"><strong class="brand">HOS</strong><span class="pill" id="topPts"></span><button class="round" id="chatBtn" aria-label="Discussion">${icon("chat", 22)}</button></header>
        <nav class="tabs">${TABS.map(([id, ic, lb]) => `<button data-tab="${id}" aria-label="${lb}">${icon(ic)}<i class="badge" id="b-${id}" hidden></i><small>${lb}</small></button>`).join("")}</nav>
      </div>
      <main id="view"></main>`;
    root.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => go(b.dataset.tab)));
    $("#chatBtn").onclick = () => { if (S.tab !== "chat") S.prev = S.tab; go("chat"); };
    go(S.tab === "chat" ? "home" : S.tab);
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
  }

  function go(tab) {
    leaveChat();
    S.tab = tab;
    root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    const v = $("#view");
    v.className = tab === "home" || tab === "chat" ? "" : "pad";
    updTop();
    ({ home: feedView, learn: learnView, friends: friendsView, notifs: notifsView, menu: menuView, chat: chatView }[tab])();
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
      <div class="stories">
        <button class="story daily" data-story="daily"><b>🎯</b><span>Défi du jour</span><small>${S.stats.dailyDone ? "Terminé ✅" : "Points x2"}</small></button>
        <button class="story word" data-story="word"><b>📖</b><span>Mot du jour</span><small>${esc(w[0])}</small></button>
        <button class="story" data-story="duel"><b>⚔️</b><span>Duels</span><small>${S.duelsTodo ? S.duelsTodo + " à jouer" : "Défier"}</small></button>
        <button class="story" data-story="rank"><b>🏆</b><span>Classement</span><small>${S.stats.points} pts</small></button>
      </div>
      ${g ? `
      <section class="composer">
        ${avatar(S.profile.username, 40)}
        <form id="postForm"><textarea name="c" rows="2" maxlength="500" required placeholder="Quoi de neuf, ${esc(S.profile.username)} ? Écris en anglais 🇬🇧"></textarea><button class="btn small">Publier</button></form>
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
    if (!g) { $("#toFriends").onclick = () => go("friends"); return; }
    $("#postForm").onsubmit = publishPost;
    $("#feed").onclick = feedClick;
    $("#feed").onsubmit = commentSubmit;
    loadFeed();
  }

  async function loadFeed() {
    const box = $("#feed"), gid = S.gid;
    const { data, error } = await db.from("posts")
      .select("id,user_id,content,created_at,author:profiles!user_id(username),post_likes(user_id),comments(id,user_id,content,created_at,author:profiles!user_id(username))")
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
        <div class="phead">${avatar(name, 40)}<div><b>${esc(name)}</b><small>${ago(p.created_at)}</small></div>
          ${p.user_id === me ? `<button class="link del" data-act="del" aria-label="Supprimer">✕</button>` : ""}</div>
        <p class="ptext">${esc(p.content)}</p>
        ${likes.length || cs.length ? `<div class="pcount"><span>${likes.length ? "👍 " + likes.length : ""}</span><button class="link" data-act="toggle">${cs.length} commentaire${cs.length > 1 ? "s" : ""}</button></div>` : ""}
        <div class="pacts">
          <button data-act="like" class="${liked ? "on" : ""}">👍 J'aime</button>
          <button data-act="comment">💬 Commenter</button>
          ${p.user_id !== me ? `<button data-act="duel">⚔️ Défier</button>` : ""}
        </div>
        ${open ? `<div class="pcomments">
          ${cs.map((c) => `<div class="cm">${avatar(c.author?.username, 28)}<div class="bub"><b>${esc(c.author?.username || "Ami")}</b> <small>${ago(c.created_at)}</small><br>${esc(c.content)}</div></div>`).join("")}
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
    if (!content) return;
    const btn = f.querySelector("button");
    btn.disabled = true;
    const { data, error } = await db.from("posts").insert({ group_id: S.gid, content }).select("id,user_id,content,created_at").single();
    btn.disabled = false;
    if (error) return toast("Publication impossible : " + error.message);
    f.c.value = "";
    S.posts.unshift({ ...data, author: { username: S.profile.username }, post_likes: [], comments: [] });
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

  // ---------- Notifications ----------
  async function notifsView() {
    const v = $("#view");
    v.innerHTML = `<h2>Notifications</h2><p class="muted center">Chargement…</p>`;
    const { data, error } = await db.from("notifications")
      .select("id,type,read,created_at,post_id,actor:profiles!actor_id(username),post:posts(content)")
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
      ? `<div class="notifs">${rows.map((n) => `<button class="notif ${n.read ? "" : "unread"}" data-t="${n.type}">${avatar(n.actor?.username, 44)}<span>${txt(n)}<br><small>${ago(n.created_at)}</small></span></button>`).join("")}</div>`
      : `<p class="muted center">Rien pour l'instant. Publie quelque chose pour animer le groupe ! 🎉</p>`);
    v.querySelectorAll(".notif").forEach((b) => (b.onclick = () => { if (b.dataset.t === "duel") { S.sub = "duel"; go("learn"); } else go("home"); }));
    if (rows.some((n) => !n.read)) {
      await db.from("notifications").update({ read: true }).eq("read", false);
      S.unread = 0; setBadge("notifs", 0);
    }
  }

  // ---------- Apprendre ----------
  function learnView() {
    const v = $("#view");
    v.innerHTML = `
      <div class="seg"><button data-sub="quiz" class="${S.sub !== "duel" ? "active" : ""}">🧠 Quiz</button><button data-sub="duel" class="${S.sub === "duel" ? "active" : ""}">⚔️ Duels</button></div>
      <div id="lbody"></div>`;
    v.querySelectorAll("[data-sub]").forEach((b) => (b.onclick = () => { S.sub = b.dataset.sub; learnView(); }));
    const box = $("#lbody");
    if (S.sub === "duel") {
      if (!curGroup()) box.innerHTML = `<section class="card flat"><p>Les duels se jouent entre amis d'un même groupe.</p><button class="btn" id="g2">Créer ou rejoindre un groupe</button></section>`, ($("#g2").onclick = () => go("friends"));
      else duelView(box);
    } else quizHome(box);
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

  function friendsView() {
    const v = $("#view");
    const g = curGroup();
    const forms = `
      <section class="card flat">
        <h3>${g ? "Autre groupe" : "Commencer"}</h3>
        <form id="createForm" class="inline"><input name="name" required minlength="3" maxlength="30" placeholder="Nom du nouveau groupe"><button class="btn">Créer</button></form>
        <form id="joinForm" class="inline"><input name="code" required maxlength="8" placeholder="Code d'invitation" style="text-transform:uppercase"><button class="btn ghost">Rejoindre</button></form>
      </section>`;
    if (!g) {
      v.innerHTML = `<h2>Mes amis</h2><p>Crée un groupe et partage son code à tes amis, ou rejoins celui d'un ami.</p>` + forms;
      bindGroupForms();
      return;
    }
    v.innerHTML = `
      <div class="ghead">
        ${S.groups.length > 1 ? `<select id="gsel">${S.groups.map((x) => `<option value="${x.id}" ${x.id === g.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>` : `<h2>${esc(g.name)}</h2>`}
        <button class="pill code" id="copyCode">Code : ${esc(g.code)} 📋</button>
      </div>
      <section class="card flat"><h3>🏆 Classement</h3><div id="members"><p class="muted">Chargement…</p></div></section>
      <details class="more"><summary>Créer / rejoindre un autre groupe</summary>${forms}</details>`;
    if ($("#gsel")) $("#gsel").onchange = (e) => { S.gid = e.target.value; try { localStorage.setItem("hos_gid", S.gid); } catch (x) {} go("friends"); };
    $("#copyCode").onclick = async () => {
      const text = `Rejoins mon groupe House of Success avec le code : ${g.code}`;
      try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(g.code); toast("Code copié !"); } } catch (e) {}
    };
    bindGroupForms();
    fetchLeaderboard().then((rows) => {
      const box = $("#members");
      if (!box || S.tab !== "friends") return;
      const medals = ["🥇", "🥈", "🥉"];
      box.innerHTML = rows.length ? `<ol class="rank">` + rows.map((r, i) => `
        <li class="${r.user_id === S.user.id ? "me" : ""}"><span>${medals[i] || i + 1}</span><b>${esc(r.username)}</b>
        <small>${r.week_points} cette semaine</small><em>${r.total_points} pts</em>
        ${r.user_id !== S.user.id ? `<button class="btn small" data-duel="${r.user_id}">⚔️</button>` : ""}</li>`).join("") + `</ol>` : `<p class="muted">Aucun score pour l'instant.</p>`;
      box.querySelectorAll("[data-duel]").forEach((b) => (b.onclick = () => { S.duelFriend = b.dataset.duel; S.sub = "duel"; go("learn"); }));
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
        <div class="pav">${avatar(S.profile.username, 84)}</div>
        <h2>${esc(S.profile.username)}</h2><p class="muted">${esc(S.user.email || "")}</p>
        <div class="stats"><div class="stat"><b>${S.stats.points}</b><span>points</span></div><div class="stat"><b>${S.stats.streak} 🔥</b><span>série</span></div></div>
        ${g ? `<p class="muted">Groupe : <b>${esc(g.name)}</b></p>` : ""}
      </section>
      ${S.groups.length > 1 ? `<section class="card flat"><h3>Mes groupes</h3>${S.groups.map((x) => `<button class="menurow" data-g="${x.id}">👥 ${esc(x.name)} ${x.id === S.gid ? "✔" : ""}</button>`).join("")}</section>` : ""}
      <section class="card flat"><h3>📲 Installer l'application</h3>
        <p class="muted">Android (Chrome) : menu ⋮ → « Installer l'application ».<br>iPhone (Safari) : Partager → « Sur l'écran d'accueil ».</p></section>
      <button class="btn danger" id="logout">Se déconnecter</button>`;
    root.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => { S.gid = b.dataset.g; try { localStorage.setItem("hos_gid", S.gid); } catch (x) {} toast("Groupe changé"); go("home"); }));
    $("#logout").onclick = async () => { await db.auth.signOut(); };
  }

  // ---------- Discussion (temps réel) ----------
  function leaveChat() {
    if (S.channel) { db.removeChannel(S.channel); S.channel = null; }
  }
  async function chatView() {
    const box = $("#view");
    const gid = S.gid;
    if (!gid) { box.innerHTML = `<div class="chathead"><button class="round dark" id="chatBack">${icon("back", 22)}</button><b>Discussion</b></div><div class="pad"><p class="muted center">Rejoins d'abord un groupe pour discuter.</p></div>`; $("#chatBack").onclick = () => go(S.prev); return; }
    box.innerHTML = `<div class="chathead"><button class="round dark" id="chatBack" aria-label="Retour">${icon("back", 22)}</button><b>💬 ${esc(curGroup().name)}</b></div>
      <section class="chat"><div id="msgs" class="msgs"><p class="muted">Chargement…</p></div>
      <form id="msgForm" class="inline"><input name="m" maxlength="500" required autocomplete="off" placeholder="Écrivez en anglais 😉"><button class="btn">Envoyer</button></form></section>`;
    $("#chatBack").onclick = () => go(S.prev);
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

  // ---------- Lancement ----------
  db.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
      leaveChat(); clearInterval(S.poll);
      S.booted = false; S.user = null; S.groups = []; S.gid = null; S.tab = "home"; S.sub = "quiz";
      authView();
    } else if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
      // setTimeout évite de bloquer le client Supabase pendant l'événement
      setTimeout(() => boot(session.user), 0);
    }
  });
  db.auth.getSession().then(({ data }) => { if (!data.session) authView(); });
})();

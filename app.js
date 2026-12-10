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
    sub: "rank",
    channel: null,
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
  function shell() {
    root.innerHTML = `
      <header class="top"><strong>🏠 HOS</strong><span class="pill" id="topPts"></span></header>
      <main id="view"></main>
      <nav class="tabs">
        ${[["home", "🏠", "Accueil"], ["quiz", "🧠", "Quiz"], ["group", "👥", "Groupe"], ["me", "🙂", "Profil"]]
          .map(([id, ic, lb]) => `<button data-tab="${id}"><span>${ic}</span>${lb}</button>`).join("")}
      </nav>`;
    root.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => go(b.dataset.tab)));
    go(S.tab);
  }

  function go(tab) {
    leaveChat();
    S.tab = tab;
    root.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    $("#topPts").textContent = `⭐ ${S.stats.points} pts · 🔥 ${S.stats.streak}`;
    ({ home: homeView, quiz: quizListView, group: groupView, me: profileView }[tab])();
    window.scrollTo(0, 0);
  }

  // ---------- Accueil ----------
  async function homeView() {
    const v = $("#view");
    const w = dailyWord();
    v.innerHTML = `
      <h2>Salut ${esc(S.profile.username)} 👋</h2>
      <div class="stats">
        <div class="stat"><b>${S.stats.points}</b><span>points</span></div>
        <div class="stat"><b>${S.stats.streak} 🔥</b><span>jours d'affilée</span></div>
      </div>
      <section class="card word">
        <small>MOT DU JOUR</small>
        <h3>${esc(w[0])}</h3>
        <p>${esc(w[1])}</p>
        <p class="muted">“${esc(w[2])}”</p>
      </section>
      <section class="card">
        <h3>🎯 Défi du jour</h3>
        <p>5 questions, points doublés — une seule tentative par jour.</p>
        ${S.stats.dailyDone
          ? `<p class="ok">✅ Défi terminé aujourd'hui, bravo ! Revenez demain.</p>`
          : `<button class="btn" id="dailyBtn">Relever le défi</button>`}
      </section>
      <section class="card" id="miniRank"><h3>🏆 Classement du groupe</h3><p class="muted">Chargement…</p></section>`;
    if (!S.stats.dailyDone) $("#dailyBtn").onclick = () => runQuiz({ id: "daily-" + todayKey(), title: "Défi du jour", questions: dailyQuestions(), mult: 2 });
    const box = $("#miniRank");
    if (!curGroup()) { box.innerHTML = `<h3>🏆 Classement</h3><p>Rejoignez ou créez un groupe pour défier vos amis.</p><button class="btn ghost" id="toGroup">Aller dans Groupe</button>`; $("#toGroup").onclick = () => go("group"); return; }
    const rows = await fetchLeaderboard();
    if (S.tab !== "home") return;
    box.innerHTML = `<h3>🏆 ${esc(curGroup().name)}</h3>` + rankHtml(rows.slice(0, 3)) + `<button class="btn ghost" id="more">Voir tout</button>`;
    $("#more").onclick = () => go("group");
  }

  // ---------- Quiz ----------
  function quizListView() {
    $("#view").innerHTML = `<h2>Choisissez un thème</h2>` +
      window.CATEGORIES.map((c) => `
        <button class="card cat" data-cat="${c.id}">
          <span class="emoji">${c.emoji}</span>
          <span><b>${esc(c.title)}</b><br><small>${esc(c.desc)}</small></span>
        </button>`).join("") +
      `<button class="card cat" data-cat="mix"><span class="emoji">🎲</span><span><b>Mélange</b><br><small>Un peu de tout</small></span></button>`;
    root.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => {
      const id = b.dataset.cat;
      const pool = id === "mix" ? window.QUESTIONS : window.QUESTIONS.filter((q) => q.c === id);
      const title = id === "mix" ? "Mélange" : window.CATEGORIES.find((c) => c.id === id).title;
      runQuiz({ id: "quiz-" + id, title, questions: shuffle(pool).slice(0, 8), mult: 1 });
    }));
  }

  function runQuiz({ id, title, questions, mult }) {
    leaveChat();
    let i = 0, score = 0;
    const v = $("#view");
    function show() {
      const q = questions[i];
      v.innerHTML = `
        <div class="qhead"><button class="link" id="quit">✕ Quitter</button><span>${esc(title)} · ${i + 1}/${questions.length}</span></div>
        <div class="bar"><i style="width:${(i / questions.length) * 100}%"></i></div>
        <div class="card question"><h3>${esc(q.q)}</h3>
          ${q.o.map((o, k) => `<button class="opt" data-k="${k}">${esc(o)}</button>`).join("")}
          <div id="fb"></div>
        </div>`;
      $("#quit").onclick = () => go("quiz");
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
        <h2>${score} / ${questions.length}</h2><p>+${points} points</p><p class="muted" id="saveState">Enregistrement…</p>
        <button class="btn" id="again">Rejouer / autre quiz</button><button class="btn ghost" id="home">Accueil</button></div>`;
      $("#again").onclick = () => go("quiz");
      $("#home").onclick = () => go("home");
      const { error } = await db.from("attempts").insert({ quiz_id: id, score, total: questions.length, points });
      $("#saveState").textContent = error ? "⚠️ Score non enregistré (déjà joué aujourd'hui ?)" : "Score enregistré ✔";
      if (!error) { await loadStats(); $("#topPts").textContent = `⭐ ${S.stats.points} pts · 🔥 ${S.stats.streak}`; }
    }
    show();
  }

  // ---------- Groupe ----------
  async function fetchLeaderboard() {
    const { data, error } = await db.rpc("leaderboard", { p_group: S.gid });
    if (error) { toast("Classement indisponible."); return []; }
    return data || [];
  }
  function rankHtml(rows) {
    if (!rows.length) return `<p class="muted">Aucun score pour l'instant. Soyez le premier !</p>`;
    const medals = ["🥇", "🥈", "🥉"];
    return `<ol class="rank">` + rows.map((r, i) => `
      <li class="${r.user_id === S.user.id ? "me" : ""}"><span>${medals[i] || i + 1}</span><b>${esc(r.username)}</b>
      <small>${r.week_points} cette semaine</small><em>${r.total_points} pts</em></li>`).join("") + `</ol>`;
  }

  function groupView() {
    const v = $("#view");
    const g = curGroup();
    const forms = `
      <section class="card">
        <h3>${g ? "Autre groupe" : "Commencer"}</h3>
        <form id="createForm" class="inline"><input name="name" required maxlength="30" placeholder="Nom du nouveau groupe"><button class="btn">Créer</button></form>
        <form id="joinForm" class="inline"><input name="code" required maxlength="8" placeholder="Code d'invitation" style="text-transform:uppercase"><button class="btn ghost">Rejoindre</button></form>
      </section>`;
    if (!g) {
      v.innerHTML = `<h2>Votre groupe</h2><p>Créez un groupe et partagez son code à vos amis, ou rejoignez celui d'un ami.</p>` + forms;
      bindGroupForms();
      return;
    }
    v.innerHTML = `
      <div class="ghead">
        ${S.groups.length > 1 ? `<select id="gsel">${S.groups.map((x) => `<option value="${x.id}" ${x.id === g.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>` : `<h2>${esc(g.name)}</h2>`}
        <button class="pill code" id="copyCode" title="Copier le code">Code : ${esc(g.code)} 📋</button>
      </div>
      <div class="seg"><button data-sub="rank" class="${S.sub === "rank" ? "active" : ""}">🏆 Classement</button><button data-sub="chat" class="${S.sub === "chat" ? "active" : ""}">💬 Discussion</button></div>
      <div id="gbody"></div>
      <details class="more"><summary>Créer / rejoindre un autre groupe</summary>${forms}</details>`;
    if ($("#gsel")) $("#gsel").onchange = (e) => { S.gid = e.target.value; try { localStorage.setItem("hos_gid", S.gid); } catch (x) {} go("group"); };
    $("#copyCode").onclick = async () => {
      const text = `Rejoins mon groupe House of Success avec le code : ${g.code}`;
      try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(g.code); toast("Code copié !"); } } catch (e) {}
    };
    root.querySelectorAll("[data-sub]").forEach((b) => (b.onclick = () => { S.sub = b.dataset.sub; go("group"); }));
    bindGroupForms();
    if (S.sub === "rank") rankView(); else chatView();
  }

  function bindGroupForms() {
    const cf = $("#createForm"), jf = $("#joinForm");
    if (cf) cf.onsubmit = async (e) => {
      e.preventDefault();
      const { data, error } = await db.rpc("create_group", { p_name: new FormData(cf).get("name").trim() });
      if (error) return toast(error.message);
      S.gid = data.id; toast("Groupe créé 🎉");
      await loadGroups(); go("group");
    };
    if (jf) jf.onsubmit = async (e) => {
      e.preventDefault();
      const { data, error } = await db.rpc("join_group", { p_code: new FormData(jf).get("code").trim().toUpperCase() });
      if (error) return toast(error.message.includes("introuvable") ? "Code introuvable." : error.message);
      S.gid = data; toast("Bienvenue dans le groupe 🎉");
      await loadGroups(); go("group");
    };
  }

  async function rankView() {
    const box = $("#gbody");
    box.innerHTML = `<p class="muted">Chargement…</p>`;
    const rows = await fetchLeaderboard();
    if ($("#gbody") !== box) return;
    box.innerHTML = `<section class="card">${rankHtml(rows)}</section>`;
  }

  // ---------- Discussion (temps réel) ----------
  function leaveChat() {
    if (S.channel) { db.removeChannel(S.channel); S.channel = null; }
  }
  async function chatView() {
    const box = $("#gbody");
    const gid = S.gid;
    box.innerHTML = `<section class="card chat"><div id="msgs" class="msgs"><p class="muted">Chargement…</p></div>
      <form id="msgForm" class="inline"><input name="m" maxlength="500" required autocomplete="off" placeholder="Écrivez en anglais 😉"><button class="btn">Envoyer</button></form></section>`;
    const names = {};
    const { data: members } = await db.from("group_members").select("user_id,profiles(username)").eq("group_id", gid);
    (members || []).forEach((m) => (names[m.user_id] = m.profiles?.username || "?"));
    const { data: msgs } = await db.from("messages").select("id,user_id,content,created_at").eq("group_id", gid).order("created_at", { ascending: false }).limit(50);
    const list = $("#msgs");
    if (!list || S.tab !== "group" || S.gid !== gid) return;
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

  // ---------- Profil ----------
  function profileView() {
    $("#view").innerHTML = `
      <h2>Mon profil</h2>
      <section class="card">
        <p><b>${esc(S.profile.username)}</b><br><span class="muted">${esc(S.user.email || "")}</span></p>
        <div class="stats"><div class="stat"><b>${S.stats.points}</b><span>points</span></div><div class="stat"><b>${S.stats.streak} 🔥</b><span>série</span></div></div>
      </section>
      <section class="card"><h3>📲 Installer l'application</h3>
        <p class="muted">Android (Chrome) : menu ⋮ → « Installer l'application ».<br>iPhone (Safari) : Partager → « Sur l'écran d'accueil ».</p></section>
      <button class="btn danger" id="logout">Se déconnecter</button>`;
    $("#logout").onclick = async () => { await db.auth.signOut(); };
  }

  // ---------- Lancement ----------
  db.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
      leaveChat();
      S.booted = false; S.user = null; S.groups = []; S.gid = null; S.tab = "home";
      authView();
    } else if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
      // setTimeout évite de bloquer le client Supabase pendant l'événement
      setTimeout(() => boot(session.user), 0);
    }
  });
  db.auth.getSession().then(({ data }) => { if (!data.session) authView(); });
})();

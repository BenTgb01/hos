# 🏠 House of Success (HOS)

Application web mobile (PWA) pour pratiquer l'anglais entre amis : quiz, défi du jour, mot du jour, classement de groupe et discussion en temps réel.

**Technos :** HTML / CSS / JavaScript · Supabase (comptes + base de données) · GitHub Pages (hébergement gratuit).

```
hos/
├── index.html      → la page unique de l'app
├── style.css       → l'apparence
├── app.js          → toute la logique (connexion, quiz, groupes, chat)
├── questions.js    → les questions et les mots du jour (à compléter !)
├── config.js       → VOS clés Supabase (à remplir)
├── supabase.sql    → la base de données (à coller dans Supabase)
├── manifest.json   → rend l’app installable
├── sw.js           → fonctionnement type « application »
└──           → icônes
```

---

## Étape 1 — Créer le projet Supabase (5 min)

1. Allez sur <https://supabase.com> → **Start your project** → connectez-vous (GitHub possible).
2. **New project** : donnez un nom (ex. `hos`), choisissez un mot de passe de base de données (notez-le), une région proche de vous (ex. *Europe West*), plan **Free**.
3. Attendez 1–2 minutes que le projet soit prêt.

## Étape 2 — Créer les tables

1. Menu de gauche : **SQL Editor** → **New query**.
2. Ouvrez `supabase.sql`, copiez **tout** son contenu, collez-le, cliquez **Run**.
3. Vous devez voir « Success. No rows returned ». ✅

## Étape 3 — Simplifier l'inscription

Par défaut, Supabase exige de confirmer l'e-mail (et limite les e-mails envoyés en gratuit). Pour un groupe d'amis, désactivez-le :

**Authentication → Sign In / Providers → Email → désactivez « Confirm email » → Save.**

## Étape 4 — Relier l'app à Supabase

1. Supabase : **Project Settings → API**.
2. Copiez **Project URL** et la clé **anon public**.
3. Collez-les dans `config.js` à la place de `VOTRE-PROJET` et `VOTRE-CLE-ANON-PUBLIC`.

> 🔒 La clé *anon public* est faite pour être visible dans le code. Vos données sont protégées par les règles de sécurité (RLS) créées à l'étape 2. **Ne mettez JAMAIS la clé `service_role` dans l'application.**

## Étape 5 — Tester sur votre ordinateur (facultatif)

Dans le dossier du projet : `python3 -m http.server 8000` puis ouvrez <http://localhost:8000>.
(Ouvrir `index.html` en double-cliquant ne marche pas : le service worker a besoin d'un serveur.)

## Étape 6 — Publier sur GitHub Pages

1. Créez un compte sur <https://github.com>, puis **New repository** (nom : `hos`, public).
2. **Add file → Upload files** : glissez **tout le contenu** du dossier (y compris ``) → **Commit changes**.
3. **Settings → Pages** → *Source* : **Deploy from a branch** → branche `main`, dossier `/ (root)` → **Save**.
4. Après ~1 minute, votre app est en ligne sur `https://VOTRE-PSEUDO.github.io/hos/`.

## Étape 7 — Autoriser votre site dans Supabase

**Authentication → URL Configuration** → *Site URL* : collez l'adresse GitHub Pages ci-dessus → **Save**.

## Étape 8 — Inviter vos amis

1. Ouvrez l'adresse sur votre téléphone, créez un compte.
2. Onglet **Groupe** → **Créer** un groupe → partagez le **code** à 6 caractères (bouton « Code : XXXXXX »).
3. Vos amis s'inscrivent, puis **Rejoindre** avec le code.
4. Pour installer : Android/Chrome → menu ⋮ → *Installer l'application* ; iPhone/Safari → Partager → *Sur l'écran d'accueil*.

---

## Personnaliser

- **Ajouter des questions** : dans `questions.js`, copiez une ligne `{ c: "vocab", q: "…", o: [4 réponses], a: 0, tip: "…" }` (`a` = numéro de la bonne réponse, en partant de 0).
- **Changer les couleurs** : variables au début de `style.css` (`--brand`).
- **Mettre à jour l'app après modification** : modifiez le fichier sur GitHub, puis changez `CACHE = "hos-v1"` en `v2` dans `sw.js` pour que les téléphones récupèrent la nouvelle version.

## Comment ça marche (résumé)

| Fonction | Où ça se passe |
|---|---|
| Comptes / connexion | Supabase Auth |
| Pseudo | table `profiles` (créée automatiquement à l'inscription) |
| Groupes + code d'invitation | tables `groups`, `group_members` + fonctions `create_group`, `join_group` |
| Scores, série de jours | table `attempts` |
| Classement | fonction `leaderboard` (total + semaine en cours) |
| Discussion | table `messages` + Supabase Realtime |
| Défi du jour | mêmes 5 questions pour tout le monde (choisies selon la date), 1 essai/jour, points ×2 |

## Idées pour la suite

Badges, défis entre deux amis, audio de prononciation (Web Speech API), rappel quotidien, questions stockées dans Supabase pour les modifier sans toucher au code.

## Problèmes fréquents

- **« Configuration manquante »** → `config.js` n'est pas rempli.
- **Inscription impossible / « email rate limit »** → désactivez *Confirm email* (étape 3).
- **Le classement ou le chat ne marchent pas** → `supabase.sql` n'a pas été exécuté en entier : relancez-le.
- **Je ne vois pas mes modifications** → changez la version du cache dans `sw.js`, ou rechargez en vidant le cache.

## ⚔️ Duels entre amis

- Onglet **Groupe → Duels** : choisissez un ami et un thème ; vous jouez chacun de votre côté, sur les mêmes 8 questions.
- Points : 10 par bonne réponse, **+20 pour le gagnant**, +10 chacun en cas d'égalité.
- Le score de l'adversaire reste caché tant que les deux n'ont pas joué.
- Mise en place : coller `duel.sql` dans Supabase > SQL Editor (une seule fois, relançable sans risque).
- ⚠️ Les duels mémorisent les questions par leur position dans `questions.js` : **ajoutez toujours les nouvelles questions à la fin** de la liste, sans en supprimer ni réordonner.


## Mise à jour v3 : style « réseau social léger »
1. Supabase > SQL Editor > New query : collez `duel.sql` (si pas déjà fait) puis Run.
2. Nouvelle requête : collez `social.sql` puis Run.
3. GitHub : envoyez `app.js`, `style.css`, `sw.js` (et `index.html`) en remplaçant les anciens. Ne touchez pas à `config.js`.
4. Rouvrez l'application et rechargez la page.

## Mise à jour v4 : stories, profils, couleurs bleues
1. Supabase > SQL Editor > nouvelle requête : collez `stories.sql` puis Run.
2. GitHub : remplacez `app.js`, `style.css`, `sw.js`, `index.html`, `manifest.json`. Ne touchez pas à `config.js`.


## Mise à jour v5 : thème noir/blanc, photos, messages privés
1. Base de données : `media.sql` (déjà appliqué si Claude est connecté à Supabase).
2. GitHub : remplacez `app.js`, `style.css`, `sw.js`. Ne touchez pas à `config.js`.

## Version 11 : règles de classe, membres, anti-triche
Lancer dans Supabase (une seule fois, déjà fait par Claude) : `rules.sql` (après `classes.sql` et `guests.sql`).
- Inscription avec domaine d'activité ; onglet Membres (annuaire, recherche, filtre par domaine).
- Quiz par thèmes, mot du jour et points retirés.
- Absences : 3 par semestre (réglage `max_absences` dans `app_settings`). À la limite : plus d'accès aux contrôles, note 0.
- Sortir d'un contrôle ou d'un examen = 0. Le professeur peut annuler un zéro (Résultats › Sorties détectées).
- 2 zéros dans un semestre = reprise de l'année à la clôture.

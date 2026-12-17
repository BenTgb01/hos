-- =====================================================================
-- House of Success — CLASSES (A, B, C, G, M), cours, contrôles, examens
-- À lancer APRÈS supabase.sql, social.sql, stories.sql, media.sql. Peut être relancé sans danger.
--
-- Règles :
--  * 5 classes : A (1re année) · B (2e année) · C (3e année / licence) · G (Master 1) · M (Master 2).
--  * Chaque semestre (2 par année) : des cours, 3 contrôles et 1 examen.
--  * Moyenne du semestre = 40 % moyenne des 3 contrôles + 60 % examen (un contrôle ou un examen absent = 0).
--  * Fin d'année : moyenne des 2 semestres >= 50 % -> classe supérieure, sinon on reprend la classe.
--  * Chaque séance a un code. Les bonnes réponses ne quittent jamais le serveur.
--  * Seul le professeur (table "staff") crée et modifie les séances.
-- =====================================================================

-- ---------- Professeurs ----------
create table if not exists public.staff (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role text not null default 'teacher' check (role in ('teacher', 'admin')),
  created_at timestamptz not null default now()
);
alter table public.staff enable row level security;
revoke all on public.staff from anon, authenticated;

create or replace function public.is_teacher()
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from staff where user_id = auth.uid());
$$;

-- ---------- Niveaux des élèves ----------
create table if not exists public.student_levels (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  level text not null default 'A' check (level in ('A', 'B', 'C', 'G', 'M', 'D')),  -- D = diplômé
  updated_at timestamptz not null default now()
);
alter table public.student_levels enable row level security;
revoke all on public.student_levels from anon, authenticated;

create table if not exists public.class_state (
  level text primary key check (level in ('A', 'B', 'C', 'G', 'M')),
  cohort int not null default 1
);
insert into public.class_state (level) values ('A'), ('B'), ('C'), ('G'), ('M') on conflict do nothing;
alter table public.class_state enable row level security;
revoke all on public.class_state from anon, authenticated;

create table if not exists public.class_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  level text not null, cohort int not null, year_avg int not null, passed boolean not null,
  closed_at timestamptz not null default now()
);
alter table public.class_history enable row level security;
revoke all on public.class_history from anon, authenticated;

-- ---------- Séances ----------
create table if not exists public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  level text not null check (level in ('A', 'B', 'C', 'G', 'M')),
  cohort int not null default 1,
  semester smallint not null check (semester in (1, 2)),
  kind text not null check (kind in ('course', 'control', 'exam')),
  seq smallint not null default 1 check (seq between 1 and 20),
  title text not null check (char_length(title) between 3 and 80),
  description text not null default '' check (char_length(description) <= 300),
  starts_at timestamptz,
  duration_min int not null default 60 check (duration_min between 5 and 240),
  presenter text not null default 'teacher' check (presenter in ('teacher', 'ai')),
  meet_url text check (meet_url is null or meet_url ~ '^https://[^ ]+$'),
  steps jsonb not null default '[]',
  questions jsonb not null default '[]',   -- sans les bonnes réponses
  published boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists one_control_exam_slot
  on public.class_sessions (level, cohort, semester, kind, seq) where kind in ('control', 'exam');
alter table public.class_sessions enable row level security;
revoke all on public.class_sessions from anon, authenticated;

create table if not exists public.session_secrets (
  session_id uuid primary key references public.class_sessions(id) on delete cascade,
  code text not null,
  answers jsonb not null default '[]'
);
alter table public.session_secrets enable row level security;
revoke all on public.session_secrets from anon, authenticated;

create table if not exists public.session_attempts (
  session_id uuid not null references public.class_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  score int, total int,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  primary key (session_id, user_id)
);
alter table public.session_attempts enable row level security;
revoke all on public.session_attempts from anon, authenticated;

-- ---------- Outils internes ----------
create or replace function public.my_level()
returns text language sql security definer stable set search_path = public as $$
  select coalesce((select level from student_levels where user_id = auth.uid()), 'A');
$$;

create or replace function public.level_next(p text)
returns text language sql immutable as $$
  select case p when 'A' then 'B' when 'B' then 'C' when 'C' then 'G' when 'G' then 'M' else 'D' end;
$$;

-- Moyenne d'un semestre (en %), pour un élève
create or replace function public.sem_pct(p_user uuid, p_level text, p_cohort int, p_sem int)
returns int language sql security definer stable set search_path = public as $$
  select round(
    0.4 * (select coalesce(sum(100.0 * a.score / nullif(a.total, 0)), 0) / 3
           from class_sessions s join session_attempts a on a.session_id = s.id and a.user_id = p_user
           where s.level = p_level and s.cohort = p_cohort and s.semester = p_sem
             and s.kind = 'control' and s.published and a.submitted_at is not null)
  + 0.6 * (select coalesce(max(100.0 * a.score / nullif(a.total, 0)), 0)
           from class_sessions s join session_attempts a on a.session_id = s.id and a.user_id = p_user
           where s.level = p_level and s.cohort = p_cohort and s.semester = p_sem
             and s.kind = 'exam' and s.published and a.submitted_at is not null)
  )::int;
$$;

-- ---------- Vue d'ensemble d'une classe ----------
create or replace function public.class_overview(p_level text default null)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare
  me text := public.my_level();
  staffer boolean := public.is_teacher();
  lv text := coalesce(p_level, me);
  coh int;
  can_view boolean;
  rows jsonb;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if lv not in ('A', 'B', 'C', 'G', 'M') then lv := case when me = 'D' then 'M' else me end; end if;
  select cohort into coh from class_state where level = lv;
  can_view := staffer or lv = me;
  if can_view then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'semester', s.semester, 'kind', s.kind, 'seq', s.seq, 'title', s.title,
        'description', s.description, 'starts_at', s.starts_at, 'duration_min', s.duration_min,
        'presenter', s.presenter, 'meet_url', s.meet_url, 'published', s.published,
        'done', a.submitted_at is not null or (s.kind = 'course' and a.user_id is not null),
        'score', a.score, 'total', a.total,
        'code', case when staffer then sc.code end
      ) order by s.semester, case s.kind when 'course' then 1 when 'control' then 2 else 3 end, s.seq, s.starts_at), '[]')
    into rows
    from class_sessions s
    left join session_attempts a on a.session_id = s.id and a.user_id = auth.uid()
    left join session_secrets sc on sc.session_id = s.id
    where s.level = lv and s.cohort = coh and (s.published or staffer);
  else
    rows := '[]';
  end if;
  return jsonb_build_object('level', lv, 'cohort', coh, 'my_level', me, 'is_teacher', staffer,
    'can_view', can_view, 'now', now(), 'sessions', rows);
end $$;

-- ---------- Mes résultats ----------
create or replace function public.my_results()
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare
  me text := public.my_level();
  coh int;
  out jsonb := '{}';
  sem int;
  part jsonb;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if me = 'D' then return jsonb_build_object('level', 'D'); end if;
  select cohort into coh from class_state where level = me;
  for sem in 1..2 loop
    select jsonb_build_object(
      'controls', coalesce((select jsonb_agg(jsonb_build_object('seq', s.seq,
              'pct', case when a.submitted_at is not null then round(100.0 * a.score / nullif(a.total, 0)) end) order by s.seq)
            from class_sessions s left join session_attempts a on a.session_id = s.id and a.user_id = auth.uid()
            where s.level = me and s.cohort = coh and s.semester = sem and s.kind = 'control' and s.published), '[]'),
      'exam', (select case when a.submitted_at is not null then round(100.0 * a.score / nullif(a.total, 0)) end
            from class_sessions s left join session_attempts a on a.session_id = s.id and a.user_id = auth.uid()
            where s.level = me and s.cohort = coh and s.semester = sem and s.kind = 'exam' and s.published limit 1),
      'avg', public.sem_pct(auth.uid(), me, coh, sem)) into part;
    out := out || jsonb_build_object('s' || sem, part);
  end loop;
  return out || jsonb_build_object('level', me, 'cohort', coh,
    'year', round((public.sem_pct(auth.uid(), me, coh, 1) + public.sem_pct(auth.uid(), me, coh, 2)) / 2.0));
end $$;

-- ---------- Ouvrir une séance (avec le code) ----------
create or replace function public.open_session(p_session uuid, p_code text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s class_sessions%rowtype;
  sc session_secrets%rowtype;
  staffer boolean := public.is_teacher();
  me text := public.my_level();
  coh int;
  ends timestamptz;
  att session_attempts%rowtype;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into s from class_sessions where id = p_session;
  if not found then raise exception 'Séance introuvable'; end if;
  select * into sc from session_secrets where session_id = s.id;
  if not staffer then
    select cohort into coh from class_state where level = s.level;
    if not s.published or s.level <> me or s.cohort <> coh then raise exception 'Cette séance n''est pas pour ta classe'; end if;
    if s.starts_at is null or now() < s.starts_at - interval '5 minutes' then raise exception 'Cette séance n''a pas encore commencé'; end if;
    if upper(trim(coalesce(p_code, ''))) <> upper(sc.code) then raise exception 'Code incorrect'; end if;
  end if;
  ends := case when s.starts_at is null then null else s.starts_at + make_interval(mins => s.duration_min) end;
  if not staffer and s.kind in ('control', 'exam') then
    if now() > ends + interval '2 minutes' then raise exception 'Cette séance est terminée'; end if;
    select * into att from session_attempts where session_id = s.id and user_id = auth.uid();
    if found and att.submitted_at is not null then raise exception 'Tu as déjà passé cette épreuve'; end if;
    insert into session_attempts (session_id, user_id) values (s.id, auth.uid()) on conflict do nothing;
  elsif not staffer then
    insert into session_attempts (session_id, user_id, score, total, submitted_at)
      values (s.id, auth.uid(), null, 0, now()) on conflict do nothing;   -- présence au cours
  end if;
  return jsonb_build_object('id', s.id, 'title', s.title, 'kind', s.kind, 'presenter', s.presenter,
    'meet_url', s.meet_url, 'steps', s.steps, 'duration_min', s.duration_min, 'ends_at', ends,
    'questions', case when s.kind = 'course' and not staffer then '[]'::jsonb else s.questions end,
    'preview', staffer);
end $$;

-- ---------- Rendre une épreuve (corrigée sur le serveur) ----------
create or replace function public.submit_session(p_session uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s class_sessions%rowtype;
  key jsonb;
  att session_attempts%rowtype;
  sc int := 0; tot int; i int;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into s from class_sessions where id = p_session and kind in ('control', 'exam');
  if not found then raise exception 'Séance introuvable'; end if;
  select * into att from session_attempts where session_id = s.id and user_id = auth.uid() for update;
  if not found then raise exception 'Ouvre d''abord la séance avec son code'; end if;
  if att.submitted_at is not null then raise exception 'Tu as déjà rendu cette épreuve'; end if;
  if now() > s.starts_at + make_interval(mins => s.duration_min) + interval '2 minutes' then
    raise exception 'Temps écoulé'; end if;
  select answers into key from session_secrets where session_id = s.id;
  tot := jsonb_array_length(key);
  for i in 0..tot - 1 loop
    if jsonb_typeof(p_answers) = 'array' and (p_answers -> i) = (key -> i) then sc := sc + 1; end if;
  end loop;
  update session_attempts set score = sc, total = tot, submitted_at = now()
    where session_id = s.id and user_id = auth.uid();
  return jsonb_build_object('score', sc, 'total', tot, 'pct', round(100.0 * sc / greatest(tot, 1)));
end $$;

-- ---------- Professeur : créer / modifier / supprimer ----------
create or replace function public.save_session(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  sid uuid := nullif(p ->> 'id', '')::uuid;
  lv text := p ->> 'level';
  coh int;
  qs jsonb := coalesce(p -> 'questions', '[]');
  pub jsonb; ans jsonb; v_code text;
begin
  if not public.is_teacher() then raise exception 'Réservé au professeur'; end if;
  if jsonb_array_length(qs) > 50 or jsonb_array_length(coalesce(p -> 'steps', '[]')) > 60 then
    raise exception 'Trop de questions ou d''étapes'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('q', left(x ->> 'q', 300), 'o', x -> 'o')), '[]'),
         coalesce(jsonb_agg(coalesce((x ->> 'a')::int, 0)), '[]')
    into pub, ans from jsonb_array_elements(qs) x;
  if exists (select 1 from jsonb_array_elements(qs) x
             where jsonb_typeof(x -> 'o') <> 'array' or jsonb_array_length(x -> 'o') not between 2 and 5
                or coalesce((x ->> 'a')::int, 0) not between 0 and jsonb_array_length(x -> 'o') - 1) then
    raise exception 'Chaque question doit avoir 2 à 5 réponses dont une bonne'; end if;
  v_code := upper(nullif(trim(coalesce(p ->> 'code', '')), ''));
  if v_code is null then v_code := upper(substr(md5(random()::text), 1, 6)); end if;
  if sid is null then
    select cohort into coh from class_state where level = lv;
    insert into class_sessions (level, cohort, semester, kind, seq, title, description, starts_at, duration_min,
        presenter, meet_url, steps, questions, published)
      values (lv, coh, (p ->> 'semester')::int, p ->> 'kind', coalesce((p ->> 'seq')::int, 1), p ->> 'title',
        coalesce(p ->> 'description', ''), nullif(p ->> 'starts_at', '')::timestamptz,
        coalesce((p ->> 'duration_min')::int, 60), coalesce(p ->> 'presenter', 'teacher'),
        nullif(p ->> 'meet_url', ''), coalesce(p -> 'steps', '[]'), pub, coalesce((p ->> 'published')::boolean, false))
      returning id into sid;
    insert into session_secrets (session_id, code, answers) values (sid, v_code, ans);
  else
    update class_sessions set semester = (p ->> 'semester')::int, kind = p ->> 'kind',
        seq = coalesce((p ->> 'seq')::int, 1), title = p ->> 'title', description = coalesce(p ->> 'description', ''),
        starts_at = nullif(p ->> 'starts_at', '')::timestamptz, duration_min = coalesce((p ->> 'duration_min')::int, 60),
        presenter = coalesce(p ->> 'presenter', 'teacher'), meet_url = nullif(p ->> 'meet_url', ''),
        steps = coalesce(p -> 'steps', '[]'), questions = pub, published = coalesce((p ->> 'published')::boolean, false)
      where id = sid;
    if not found then raise exception 'Séance introuvable'; end if;
    update session_secrets set code = coalesce(nullif(upper(trim(coalesce(p ->> 'code', ''))), ''), session_secrets.code),
        answers = ans where session_id = sid;
  end if;
  return sid;
end $$;

create or replace function public.session_admin(p_id uuid)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare s class_sessions%rowtype; sc session_secrets%rowtype; qs jsonb;
begin
  if not public.is_teacher() then raise exception 'Réservé au professeur'; end if;
  select * into s from class_sessions where id = p_id;
  if not found then raise exception 'Séance introuvable'; end if;
  select * into sc from session_secrets where session_id = p_id;
  select coalesce(jsonb_agg(jsonb_build_object('q', x ->> 'q', 'o', x -> 'o', 'a', coalesce(sc.answers -> (ord::int - 1), '0'::jsonb)) order by ord), '[]')
    into qs from jsonb_array_elements(s.questions) with ordinality as t(x, ord);
  return to_jsonb(s) || jsonb_build_object('code', sc.code, 'questions', qs);
end $$;

create or replace function public.delete_session(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_teacher() then raise exception 'Réservé au professeur'; end if;
  delete from class_sessions where id = p_id;
end $$;

-- ---------- Professeur : résultats de la classe ----------
create or replace function public.class_results(p_level text)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare coh int;
begin
  if not public.is_teacher() then raise exception 'Réservé au professeur'; end if;
  select cohort into coh from class_state where level = p_level;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', p.id, 'username', p.username,
      's1', public.sem_pct(p.id, p_level, coh, 1), 's2', public.sem_pct(p.id, p_level, coh, 2),
      'year', round((public.sem_pct(p.id, p_level, coh, 1) + public.sem_pct(p.id, p_level, coh, 2)) / 2.0)) order by p.username)
    from profiles p
    where not exists (select 1 from staff st where st.user_id = p.id)
      and coalesce((select level from student_levels l where l.user_id = p.id), 'A') = p_level), '[]');
end $$;

-- ---------- Professeur : clôturer l'année d'une classe ----------
create or replace function public.close_year(p_level text, p_pass int default 50)
returns jsonb language plpgsql security definer set search_path = public as $$
declare coh int; r record; yr int; ok boolean; promoted int := 0; repeated int := 0; newid uuid;
begin
  if not public.is_teacher() then raise exception 'Réservé au professeur'; end if;
  if p_level not in ('A', 'B', 'C', 'G', 'M') then raise exception 'Classe inconnue'; end if;
  select cohort into coh from class_state where level = p_level for update;
  for r in
    select p.id from profiles p
    where not exists (select 1 from staff st where st.user_id = p.id)
      and coalesce((select level from student_levels l where l.user_id = p.id), 'A') = p_level
  loop
    yr := round((public.sem_pct(r.id, p_level, coh, 1) + public.sem_pct(r.id, p_level, coh, 2)) / 2.0);
    ok := yr >= p_pass;
    insert into class_history (user_id, level, cohort, year_avg, passed) values (r.id, p_level, coh, yr, ok);
    if ok then
      insert into student_levels (user_id, level) values (r.id, public.level_next(p_level))
        on conflict (user_id) do update set level = excluded.level, updated_at = now();
      promoted := promoted + 1;
    else
      repeated := repeated + 1;
    end if;
  end loop;
  update class_state set cohort = coh + 1 where level = p_level;
  -- les séances de l'année terminée sont recopiées en brouillon pour la nouvelle année
  for r in select id from class_sessions where level = p_level and cohort = coh loop
    insert into class_sessions (level, cohort, semester, kind, seq, title, description, starts_at, duration_min,
        presenter, meet_url, steps, questions, published)
      select level, coh + 1, semester, kind, seq, title, description, null, duration_min, presenter, meet_url,
             steps, questions, false from class_sessions where id = r.id returning id into newid;
    insert into session_secrets (session_id, code, answers)
      select newid, upper(substr(md5(random()::text), 1, 6)), answers from session_secrets where session_id = r.id;
  end loop;
  return jsonb_build_object('promoted', promoted, 'repeated', repeated, 'new_cohort', coh + 1);
end $$;

-- ---------- Droits ----------
revoke execute on function public.is_teacher(), public.my_level(), public.level_next(text),
  public.sem_pct(uuid, text, int, int), public.class_overview(text), public.my_results(),
  public.open_session(uuid, text), public.submit_session(uuid, jsonb), public.save_session(jsonb),
  public.session_admin(uuid), public.delete_session(uuid), public.class_results(text),
  public.close_year(text, int) from public, anon;
grant execute on function public.is_teacher(), public.my_level(), public.class_overview(text), public.my_results(),
  public.open_session(uuid, text), public.submit_session(uuid, jsonb), public.save_session(jsonb),
  public.session_admin(uuid), public.delete_session(uuid), public.class_results(text),
  public.close_year(text, int) to authenticated;

notify pgrst, 'reload schema';

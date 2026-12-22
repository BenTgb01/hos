-- =====================================================================
-- HOS — domaine d'activité, absences, zéros, anti-triche.
-- À lancer APRÈS classes.sql et guests.sql. Peut être relancé sans danger.
-- =====================================================================

-- ---------- Profil : domaine d'activité et nom ----------
alter table public.profiles add column if not exists field text check (field is null or char_length(field) <= 40);
alter table public.profiles add column if not exists full_name text check (full_name is null or char_length(full_name) <= 60);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, field, full_name)
  values (new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), split_part(new.email, '@', 1)),
    left(nullif(trim(new.raw_user_meta_data->>'field'), ''), 40),
    left(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), 60));
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------- Réglages, excuses, suivi des épreuves ----------
create table if not exists public.app_settings (key text primary key, value text not null);
insert into public.app_settings (key, value) values ('max_absences', '3') on conflict (key) do nothing;
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

create table if not exists public.session_excuses (
  session_id uuid not null references public.class_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (session_id, user_id)
);
alter table public.session_excuses enable row level security;
revoke all on public.session_excuses from anon, authenticated;

alter table public.session_attempts add column if not exists last_beat timestamptz;
alter table public.session_attempts add column if not exists cheated boolean not null default false;
alter table public.session_attempts add column if not exists cheat_reason text;
alter table public.session_attempts add column if not exists cheat_at timestamptz;

-- ---------- Calculs ----------
create or replace function public.max_abs()
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select value::int from app_settings where key = 'max_absences'), 3);
$$;

-- Cours manqués (terminés, sans entrée avec le code, non excusés, depuis l'arrivée de l'élève)
create or replace function public.absences(p_user uuid, p_level text, p_cohort int, p_sem int)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from class_sessions s
  where s.level = p_level and s.cohort = p_cohort and s.semester = p_sem
    and s.kind = 'course' and s.published and s.starts_at is not null
    and s.starts_at + make_interval(mins => s.duration_min) < now()
    and s.starts_at >= coalesce((select created_at from auth.users where id = p_user), '-infinity')
    and not exists (select 1 from session_attempts a where a.session_id = s.id and a.user_id = p_user)
    and not exists (select 1 from session_excuses e where e.session_id = s.id and e.user_id = p_user);
$$;

-- Contrôles terminés avec 0 % (non rendu, absent, triche ou vraie note de 0), non excusés
create or replace function public.zeros(p_user uuid, p_level text, p_cohort int, p_sem int)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from class_sessions s
  left join session_attempts a on a.session_id = s.id and a.user_id = p_user
  where s.level = p_level and s.cohort = p_cohort and s.semester = p_sem
    and s.kind = 'control' and s.published and s.starts_at is not null
    and s.starts_at + make_interval(mins => s.duration_min) + interval '2 minutes' < now()
    and s.starts_at >= coalesce((select created_at from auth.users where id = p_user), '-infinity')
    and not exists (select 1 from session_excuses e where e.session_id = s.id and e.user_id = p_user)
    and coalesce(case when a.submitted_at is not null then 100.0 * a.score / nullif(a.total, 0) end, 0) = 0;
$$;

-- Moyenne du semestre : un contrôle excusé n'est pas compté
create or replace function public.sem_pct(p_user uuid, p_level text, p_cohort int, p_sem int)
returns int language sql security definer stable set search_path = public as $$
  select round(
    0.4 * (select coalesce(sum(100.0 * a.score / nullif(a.total, 0)), 0)
                  / greatest(3 - (select count(*) from class_sessions x join session_excuses e on e.session_id = x.id and e.user_id = p_user
                                  where x.level = p_level and x.cohort = p_cohort and x.semester = p_sem and x.kind = 'control' and x.published), 1)
           from class_sessions s join session_attempts a on a.session_id = s.id and a.user_id = p_user
           where s.level = p_level and s.cohort = p_cohort and s.semester = p_sem
             and s.kind = 'control' and s.published and a.submitted_at is not null)
  + 0.6 * (select coalesce(max(100.0 * a.score / nullif(a.total, 0)), 0)
           from class_sessions s join session_attempts a on a.session_id = s.id and a.user_id = p_user
           where s.level = p_level and s.cohort = p_cohort and s.semester = p_sem
             and s.kind = 'exam' and s.published and a.submitted_at is not null)
  )::int;
$$;

-- ---------- Mes résultats (avec absences et zéros) ----------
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
      'abs', public.absences(auth.uid(), me, coh, sem),
      'zeros', public.zeros(auth.uid(), me, coh, sem),
      'avg', public.sem_pct(auth.uid(), me, coh, sem)) into part;
    out := out || jsonb_build_object('s' || sem, part);
  end loop;
  return out || jsonb_build_object('level', me, 'cohort', coh, 'max_abs', public.max_abs(),
    'year', round((public.sem_pct(auth.uid(), me, coh, 1) + public.sem_pct(auth.uid(), me, coh, 2)) / 2.0));
end $$;

-- ---------- Ouvrir une séance : contrôle refusé si trop d'absences ----------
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
    if s.kind = 'control' and public.absences(auth.uid(), s.level, s.cohort, s.semester) >= public.max_abs()
       and not exists (select 1 from session_excuses e where e.session_id = s.id and e.user_id = auth.uid()) then
      raise exception 'Accès refusé : trop d''absences. Ta note sera 0.';
    end if;
  end if;
  ends := case when s.starts_at is null then null else s.starts_at + make_interval(mins => s.duration_min) end;
  if not staffer and s.kind in ('control', 'exam') then
    if now() > ends + interval '2 minutes' then raise exception 'Cette séance est terminée'; end if;
    select * into att from session_attempts where session_id = s.id and user_id = auth.uid();
    if found and att.submitted_at is not null then raise exception 'Tu as déjà passé cette épreuve'; end if;
    if found and att.last_beat is not null and now() - att.last_beat > interval '45 seconds' then
      update session_attempts set score = 0, total = jsonb_array_length((select answers from session_secrets where session_id = s.id)),
        submitted_at = now(), cheated = true, cheat_reason = 'épreuve quittée puis rouverte', cheat_at = now()
        where session_id = s.id and user_id = auth.uid();
      raise exception 'Tu as quitté l''épreuve : note 0.';
    end if;
    insert into session_attempts (session_id, user_id, last_beat) values (s.id, auth.uid(), now()) on conflict do nothing;
    update session_attempts set last_beat = now() where session_id = s.id and user_id = auth.uid() and submitted_at is null;
  elsif not staffer then
    insert into session_attempts (session_id, user_id, score, total, submitted_at)
      values (s.id, auth.uid(), null, 0, now()) on conflict do nothing;
  end if;
  return jsonb_build_object('id', s.id, 'title', s.title, 'kind', s.kind, 'presenter', s.presenter,
    'meet_url', s.meet_url, 'steps', s.steps, 'duration_min', s.duration_min, 'ends_at', ends,
    'questions', case when s.kind = 'course' and not staffer then '[]'::jsonb else s.questions end,
    'preview', staffer);
end $$;

-- ---------- Signal de présence pendant une épreuve ----------
create or replace function public.exam_beat(p_session uuid)
returns text language plpgsql security definer set search_path = public as $$
declare att session_attempts%rowtype;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select * into att from session_attempts where session_id = p_session and user_id = auth.uid() for update;
  if not found or att.submitted_at is not null then return 'closed'; end if;
  if att.last_beat is not null and now() - att.last_beat > interval '45 seconds' then
    update session_attempts set score = 0, total = jsonb_array_length((select answers from session_secrets where session_id = p_session)),
      submitted_at = now(), cheated = true, cheat_reason = 'plus de signal', cheat_at = now()
      where session_id = p_session and user_id = auth.uid();
    return 'cheat';
  end if;
  update session_attempts set last_beat = now() where session_id = p_session and user_id = auth.uid();
  return 'ok';
end $$;

-- ---------- Sortie détectée : zéro immédiat ----------
create or replace function public.exam_cheat(p_session uuid, p_reason text default 'sortie')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  update session_attempts set score = 0,
      total = jsonb_array_length((select answers from session_secrets where session_id = p_session)),
      submitted_at = now(), cheated = true, cheat_reason = left(coalesce(p_reason, 'sortie'), 80), cheat_at = now()
    where session_id = p_session and user_id = auth.uid() and submitted_at is null
      and exists (select 1 from class_sessions s where s.id = p_session and s.kind in ('control', 'exam'));
end $$;

-- Un rendu après une longue absence de signal devient un zéro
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
  select answers into key from session_secrets where session_id = s.id;
  tot := jsonb_array_length(key);
  if att.last_beat is not null and now() - att.last_beat > interval '45 seconds' then
    update session_attempts set score = 0, total = tot, submitted_at = now(), cheated = true,
      cheat_reason = 'plus de signal', cheat_at = now() where session_id = s.id and user_id = auth.uid();
    return jsonb_build_object('score', 0, 'total', tot, 'pct', 0, 'cheated', true);
  end if;
  if now() > s.starts_at + make_interval(mins => s.duration_min) + interval '2 minutes' then
    raise exception 'Temps écoulé'; end if;
  for i in 0..tot - 1 loop
    if jsonb_typeof(p_answers) = 'array' and (p_answers -> i) = (key -> i) then sc := sc + 1; end if;
  end loop;
  update session_attempts set score = sc, total = tot, submitted_at = now()
    where session_id = s.id and user_id = auth.uid();
  return jsonb_build_object('score', sc, 'total', tot, 'pct', round(100.0 * sc / greatest(tot, 1)));
end $$;

-- ---------- Professeur : suivi, sorties détectées, excuses ----------
create or replace function public.class_results(p_level text)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare coh int;
begin
  if not public.is_teacher() then raise exception 'Réservé au professeur'; end if;
  select cohort into coh from class_state where level = p_level;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', p.id, 'username', p.username,
      's1', public.sem_pct(p.id, p_level, coh, 1), 's2', public.sem_pct(p.id, p_level, coh, 2),
      'year', round((public.sem_pct(p.id, p_level, coh, 1) + public.sem_pct(p.id, p_level, coh, 2)) / 2.0),
      'abs1', public.absences(p.id, p_level, coh, 1), 'abs2', public.absences(p.id, p_level, coh, 2),
      'z1', public.zeros(p.id, p_level, coh, 1), 'z2', public.zeros(p.id, p_level, coh, 2)) order by p.username)
    from profiles p
    where not exists (select 1 from staff st where st.user_id = p.id)
      and coalesce((select level from student_levels l where l.user_id = p.id), 'A') = p_level), '[]');
end $$;

create or replace function public.class_cheats(p_level text)
returns jsonb language plpgsql security definer stable set search_path = public as $$
declare coh int;
begin
  if not public.is_teacher() then raise exception 'Réservé au professeur'; end if;
  select cohort into coh from class_state where level = p_level;
  return coalesce((select jsonb_agg(jsonb_build_object('session_id', s.id, 'user_id', a.user_id, 'username', p.username,
      'title', s.title, 'reason', a.cheat_reason, 'at', a.cheat_at) order by a.cheat_at desc)
    from session_attempts a join class_sessions s on s.id = a.session_id join profiles p on p.id = a.user_id
    where a.cheated and s.level = p_level and s.cohort = coh
      and not exists (select 1 from session_excuses e where e.session_id = a.session_id and e.user_id = a.user_id)), '[]');
end $$;

-- Annuler un zéro ou excuser une absence (le professeur décide)
create or replace function public.excuse_student(p_session uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_teacher() then raise exception 'Réservé au professeur'; end if;
  insert into session_excuses (session_id, user_id) values (p_session, p_user) on conflict do nothing;
  delete from session_attempts a using class_sessions s
    where a.session_id = p_session and a.user_id = p_user and s.id = a.session_id and s.kind in ('control', 'exam') and a.cheated;
end $$;

-- ---------- Fin d'année : 2 zéros dans un semestre = on reprend l'année ----------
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
    ok := yr >= p_pass and public.zeros(r.id, p_level, coh, 1) < 2 and public.zeros(r.id, p_level, coh, 2) < 2;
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
revoke execute on function public.max_abs(), public.absences(uuid, text, int, int), public.zeros(uuid, text, int, int),
  public.exam_beat(uuid), public.exam_cheat(uuid, text), public.class_cheats(text), public.excuse_student(uuid, uuid)
  from public, anon;
grant execute on function public.exam_beat(uuid), public.exam_cheat(uuid, text), public.class_cheats(text),
  public.excuse_student(uuid, uuid) to authenticated;
revoke execute on function public.open_session(uuid, text), public.submit_session(uuid, jsonb), public.my_results(),
  public.class_results(text), public.close_year(text, int), public.sem_pct(uuid, text, int, int) from public, anon;
grant execute on function public.open_session(uuid, text), public.submit_session(uuid, jsonb), public.my_results(),
  public.class_results(text), public.close_year(text, int) to authenticated;

notify pgrst, 'reload schema';

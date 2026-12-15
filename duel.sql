-- =====================================================================
-- House of Success — DUELS entre amis
-- À coller UNE fois dans Supabase > SQL Editor > New query > Run.
-- Peut être relancé sans danger (aucune erreur "already exists").
-- =====================================================================

create table if not exists public.duels (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  challenger uuid not null references public.profiles(id) on delete cascade,
  opponent uuid not null references public.profiles(id) on delete cascade,
  category text not null,
  q_ids int[] not null,
  challenger_score int,
  opponent_score int,
  status text not null default 'open' check (status in ('open', 'done')),
  winner uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (challenger <> opponent),
  check (array_length(q_ids, 1) between 3 and 12)
);
create index if not exists duels_group_idx on public.duels (group_id, created_at desc);

-- Aucun accès direct à la table : tout passe par les 3 fonctions ci-dessous.
alter table public.duels enable row level security;

-- ---------- Lancer un duel ----------
create or replace function public.create_duel(p_group uuid, p_opponent uuid, p_category text, p_qids int[])
returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if p_opponent = auth.uid() then raise exception 'Choisissez un ami'; end if;
  if not exists (select 1 from group_members where group_id = p_group and user_id = auth.uid())
     or not exists (select 1 from group_members where group_id = p_group and user_id = p_opponent) then
    raise exception 'Vous devez être dans le même groupe';
  end if;
  insert into duels (group_id, challenger, opponent, category, q_ids)
  values (p_group, auth.uid(), p_opponent, coalesce(nullif(trim(p_category), ''), 'mix'), p_qids)
  returning id into new_id;
  return new_id;
end $$;

-- ---------- Mes duels dans un groupe ----------
create or replace function public.my_duels(p_group uuid)
returns table (
  id uuid, category text, q_ids int[], status text, created_at timestamptz,
  challenger uuid, challenger_name text, opponent uuid, opponent_name text,
  my_score int, their_score int, i_played boolean, winner uuid
)
language plpgsql security definer stable set search_path = public as $$
begin
  if not is_member(p_group) then raise exception 'Accès refusé'; end if;
  return query
    select d.id, d.category, d.q_ids, d.status, d.created_at,
           d.challenger, pc.username, d.opponent, po.username,
           case when d.challenger = auth.uid() then d.challenger_score else d.opponent_score end,
           case when d.status = 'done'
                then (case when d.challenger = auth.uid() then d.opponent_score else d.challenger_score end)
                else null end,
           (case when d.challenger = auth.uid() then d.challenger_score else d.opponent_score end) is not null,
           d.winner
    from duels d
    join profiles pc on pc.id = d.challenger
    join profiles po on po.id = d.opponent
    where d.group_id = p_group and auth.uid() in (d.challenger, d.opponent)
    order by d.created_at desc
    limit 30;
end $$;

-- ---------- Envoyer son score ----------
-- 10 points par bonne réponse ; +20 points pour le gagnant, +10 chacun en cas d'égalité.
create or replace function public.submit_duel(p_duel uuid, p_score int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.duels;
  me uuid := auth.uid();
  n int;
  is_ch boolean;
  w uuid;
begin
  if me is null then raise exception 'Non connecté'; end if;
  select * into d from duels where id = p_duel for update;
  if not found then raise exception 'Duel introuvable'; end if;
  if me <> d.challenger and me <> d.opponent then raise exception 'Duel introuvable'; end if;

  n := array_length(d.q_ids, 1);
  if p_score is null or p_score < 0 or p_score > n then raise exception 'Score invalide'; end if;

  is_ch := (me = d.challenger);
  if (is_ch and d.challenger_score is not null) or ((not is_ch) and d.opponent_score is not null) then
    raise exception 'Vous avez déjà joué ce duel';
  end if;

  if is_ch then
    update duels set challenger_score = p_score where id = p_duel;
  else
    update duels set opponent_score = p_score where id = p_duel;
  end if;

  insert into attempts (user_id, quiz_id, score, total, points)
  values (me, 'duel-' || p_duel::text, p_score, n, p_score * 10);

  select * into d from duels where id = p_duel;

  if d.challenger_score is not null and d.opponent_score is not null then
    if d.challenger_score > d.opponent_score then w := d.challenger;
    elsif d.opponent_score > d.challenger_score then w := d.opponent;
    else w := null;
    end if;

    update duels set status = 'done', winner = w where id = p_duel;

    if w is not null then
      insert into attempts (user_id, quiz_id, score, total, points)
      values (w, 'duel-bonus-' || p_duel::text, 0, 1, 20);
    else
      insert into attempts (user_id, quiz_id, score, total, points)
      select u, 'duel-bonus-' || p_duel::text, 0, 1, 10
      from unnest(array[d.challenger, d.opponent]) as u;
    end if;

    return jsonb_build_object(
      'status', 'done',
      'winner', w,
      'mine',   case when is_ch then d.challenger_score else d.opponent_score end,
      'theirs', case when is_ch then d.opponent_score else d.challenger_score end
    );
  end if;

  return jsonb_build_object('status', 'open');
end $$;

-- ---------- Droits d'exécution : utilisateurs connectés uniquement ----------
revoke execute on function public.create_duel(uuid, uuid, text, int[]) from public, anon;
revoke execute on function public.my_duels(uuid) from public, anon;
revoke execute on function public.submit_duel(uuid, int) from public, anon;
grant execute on function public.create_duel(uuid, uuid, text, int[]) to authenticated;
grant execute on function public.my_duels(uuid) to authenticated;
grant execute on function public.submit_duel(uuid, int) to authenticated;

-- Rafraîchit la liste des fonctions connues par l'API
notify pgrst, 'reload schema';

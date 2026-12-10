-- =====================================================================
-- House of Success — schéma de base de données Supabase
-- À coller en UNE seule fois dans Supabase > SQL Editor > New query > Run
-- =====================================================================

-- ---------- TABLES ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (char_length(username) between 2 and 20),
  created_at timestamptz not null default now()
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 30),
  code text not null unique,
  owner uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id uuid references public.groups(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  quiz_id text not null,
  score int not null check (score >= 0),
  total int not null check (total > 0),
  points int not null check (points >= 0 and points <= 200),
  created_at timestamptz not null default now()
);
-- Un seul défi du jour par personne et par jour
create unique index if not exists one_daily_per_day
  on public.attempts (user_id, quiz_id) where quiz_id like 'daily-%';

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists messages_group_idx on public.messages (group_id, created_at desc);

-- ---------- PROFIL AUTOMATIQUE À L'INSCRIPTION ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username)
  values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), split_part(new.email, '@', 1)));
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- FONCTIONS ----------
-- Vérifie qu'un utilisateur appartient à un groupe (évite les boucles dans les règles de sécurité)
create or replace function public.is_member(p_group uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from group_members where group_id = p_group and user_id = auth.uid());
$$;

create or replace function public.create_group(p_name text)
returns public.groups language plpgsql security definer set search_path = public as $$
declare g public.groups; c text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  loop
    c := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    exit when not exists (select 1 from groups where code = c);
  end loop;
  insert into groups (name, code, owner) values (trim(p_name), c, auth.uid()) returning * into g;
  insert into group_members (group_id, user_id) values (g.id, auth.uid());
  return g;
end $$;

create or replace function public.join_group(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  select id into gid from groups where code = upper(trim(p_code));
  if gid is null then raise exception 'Code introuvable'; end if;
  insert into group_members (group_id, user_id) values (gid, auth.uid()) on conflict do nothing;
  return gid;
end $$;

create or replace function public.leaderboard(p_group uuid)
returns table (user_id uuid, username text, total_points bigint, week_points bigint)
language plpgsql security definer stable set search_path = public as $$
begin
  if not is_member(p_group) then raise exception 'Accès refusé'; end if;
  return query
    select p.id, p.username,
           coalesce(sum(a.points), 0)::bigint,
           coalesce(sum(a.points) filter (where a.created_at >= date_trunc('week', now())), 0)::bigint
    from group_members m
    join profiles p on p.id = m.user_id
    left join attempts a on a.user_id = p.id
    where m.group_id = p_group
    group by p.id, p.username
    order by 3 desc, 2;
end $$;

-- ---------- SÉCURITÉ (Row Level Security) ----------
alter table public.profiles      enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.attempts      enable row level security;
alter table public.messages      enable row level security;

-- profiles : visibles par les membres connectés, modifiables par soi-même
create policy "profiles_select" on public.profiles for select to authenticated using (true);
create policy "profiles_update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- groups : visibles uniquement par leurs membres (création/adhésion via les fonctions ci-dessus)
create policy "groups_select" on public.groups for select to authenticated using (public.is_member(id));

-- group_members : on voit les membres de ses groupes ; on peut quitter un groupe
create policy "members_select" on public.group_members for select to authenticated using (public.is_member(group_id));
create policy "members_delete_self" on public.group_members for delete to authenticated using (user_id = auth.uid());

-- attempts : chacun voit et crée ses propres scores
create policy "attempts_select" on public.attempts for select to authenticated using (user_id = auth.uid());
create policy "attempts_insert" on public.attempts for insert to authenticated with check (user_id = auth.uid());

-- messages : lecture/écriture réservées aux membres du groupe
create policy "messages_select" on public.messages for select to authenticated using (public.is_member(group_id));
create policy "messages_insert" on public.messages for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(group_id));

-- Droits d'exécution des fonctions : réservés aux utilisateurs connectés
revoke execute on function public.create_group(text), public.join_group(text), public.leaderboard(uuid) from public, anon;
grant  execute on function public.create_group(text), public.join_group(text), public.leaderboard(uuid), public.is_member(uuid) to authenticated;

-- ---------- TEMPS RÉEL pour la discussion ----------
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;

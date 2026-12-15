-- =====================================================================
-- House of Success — FIL D'ACTUALITÉ (publications, J'aime, commentaires, notifications)
-- À coller UNE fois dans Supabase > SQL Editor > New query > Run.
-- Peut être relancé sans danger. À lancer APRÈS supabase.sql (et de préférence après duel.sql).
-- =====================================================================

-- ---------- TABLES ----------
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists posts_group_idx on public.posts (group_id, created_at desc);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists comments_post_idx on public.comments (post_id, created_at);

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('like', 'comment', 'duel')),
  post_id uuid references public.posts(id) on delete cascade,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------- FONCTION : puis-je voir cette publication ? ----------
create or replace function public.can_see_post(p_post uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from posts p
    join group_members m on m.group_id = p.group_id
    where p.id = p_post and m.user_id = auth.uid()
  );
$$;

-- ---------- SÉCURITÉ (Row Level Security) ----------
alter table public.posts         enable row level security;
alter table public.post_likes    enable row level security;
alter table public.comments      enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "posts_select" on public.posts;
drop policy if exists "posts_insert" on public.posts;
drop policy if exists "posts_delete" on public.posts;
create policy "posts_select" on public.posts for select to authenticated using (public.is_member(group_id));
create policy "posts_insert" on public.posts for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(group_id));
create policy "posts_delete" on public.posts for delete to authenticated using (user_id = auth.uid());

drop policy if exists "likes_select" on public.post_likes;
drop policy if exists "likes_insert" on public.post_likes;
drop policy if exists "likes_delete" on public.post_likes;
create policy "likes_select" on public.post_likes for select to authenticated using (public.can_see_post(post_id));
create policy "likes_insert" on public.post_likes for insert to authenticated
  with check (user_id = auth.uid() and public.can_see_post(post_id));
create policy "likes_delete" on public.post_likes for delete to authenticated using (user_id = auth.uid());

drop policy if exists "comments_select" on public.comments;
drop policy if exists "comments_insert" on public.comments;
drop policy if exists "comments_delete" on public.comments;
create policy "comments_select" on public.comments for select to authenticated using (public.can_see_post(post_id));
create policy "comments_insert" on public.comments for insert to authenticated
  with check (user_id = auth.uid() and public.can_see_post(post_id));
create policy "comments_delete" on public.comments for delete to authenticated using (user_id = auth.uid());

drop policy if exists "notifs_select" on public.notifications;
drop policy if exists "notifs_update" on public.notifications;
create policy "notifs_select" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "notifs_update" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Notifications : on peut seulement les marquer comme lues (jamais en créer ni les modifier autrement)
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read) on public.notifications to authenticated;

revoke all on public.posts, public.post_likes, public.comments from anon;
grant select, insert, delete on public.posts, public.post_likes, public.comments to authenticated;

revoke execute on function public.can_see_post(uuid) from public, anon;
grant execute on function public.can_see_post(uuid) to authenticated;

-- ---------- NOTIFICATIONS AUTOMATIQUES ----------
create or replace function public.notify_like() returns trigger
language plpgsql security definer set search_path = public as $$
declare author uuid;
begin
  select user_id into author from posts where id = new.post_id;
  if author is not null and author <> new.user_id then
    insert into notifications (user_id, actor_id, type, post_id) values (author, new.user_id, 'like', new.post_id);
  end if;
  return new;
end $$;

create or replace function public.notify_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare author uuid;
begin
  select user_id into author from posts where id = new.post_id;
  if author is not null and author <> new.user_id then
    insert into notifications (user_id, actor_id, type, post_id) values (author, new.user_id, 'comment', new.post_id);
  end if;
  return new;
end $$;

create or replace function public.notify_duel() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, actor_id, type) values (new.opponent, new.challenger, 'duel');
  return new;
end $$;

drop trigger if exists trg_notify_like on public.post_likes;
create trigger trg_notify_like after insert on public.post_likes
  for each row execute function public.notify_like();

drop trigger if exists trg_notify_comment on public.comments;
create trigger trg_notify_comment after insert on public.comments
  for each row execute function public.notify_comment();

-- Notification de duel : seulement si la table des duels existe (duel.sql)
do $$ begin
  if to_regclass('public.duels') is not null then
    drop trigger if exists trg_notify_duel on public.duels;
    create trigger trg_notify_duel after insert on public.duels
      for each row execute function public.notify_duel();
  end if;
end $$;

-- Rafraîchit la liste connue par l'API
notify pgrst, 'reload schema';

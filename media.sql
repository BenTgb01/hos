-- =====================================================================
-- House of Success — PHOTOS (profil, stories, publications) + MESSAGES PRIVÉS
-- À coller dans Supabase > SQL Editor > New query > Run. Peut être relancé sans danger.
-- À lancer APRÈS supabase.sql, social.sql et stories.sql.
-- =====================================================================

-- ---------- Colonnes photo ----------
alter table public.profiles add column if not exists avatar_url text;
alter table public.posts    add column if not exists image_url text;
alter table public.stories  add column if not exists image_url text;

-- Une photo doit venir du stockage de ce projet (dossier public "media")
do $$ begin
  alter table public.profiles drop constraint if exists profiles_avatar_url_chk;
  alter table public.profiles add constraint profiles_avatar_url_chk
    check (avatar_url is null or avatar_url ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/media/');
  alter table public.posts drop constraint if exists posts_image_url_chk;
  alter table public.posts add constraint posts_image_url_chk
    check (image_url is null or image_url ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/media/');
  alter table public.stories drop constraint if exists stories_image_url_chk;
  alter table public.stories add constraint stories_image_url_chk
    check (image_url is null or image_url ~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/media/');
end $$;

-- Texte facultatif quand il y a une photo
alter table public.posts   drop constraint if exists posts_content_check;
alter table public.posts   add constraint posts_content_check
  check (char_length(content) <= 500 and (image_url is not null or char_length(content) >= 1));
alter table public.stories drop constraint if exists stories_content_check;
alter table public.stories add constraint stories_content_check
  check (char_length(content) <= 200 and (image_url is not null or char_length(content) >= 1));

-- ---------- Stockage des photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 20971520, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update set public = true, file_size_limit = 20971520,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'];

drop policy if exists "media_insert_own" on storage.objects;
drop policy if exists "media_delete_own" on storage.objects;
drop policy if exists "media_select" on storage.objects;
create policy "media_select" on storage.objects for select to authenticated
  using (bucket_id = 'media');
create policy "media_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Messages privés ----------
create table if not exists public.dms (
  id bigint generated always as identity primary key,
  sender uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recipient uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 1000),
  read boolean not null default false,
  created_at timestamptz not null default now(),
  check (sender <> recipient)
);
create index if not exists dms_recipient_idx on public.dms (recipient, created_at desc);
create index if not exists dms_sender_idx on public.dms (sender, created_at desc);

-- Deux personnes peuvent s'écrire seulement si elles sont dans un même groupe
create or replace function public.shares_group(p_other uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from group_members a join group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = p_other
  );
$$;
revoke execute on function public.shares_group(uuid) from public, anon;
grant execute on function public.shares_group(uuid) to authenticated;

alter table public.dms enable row level security;
drop policy if exists "dms_select" on public.dms;
drop policy if exists "dms_insert" on public.dms;
drop policy if exists "dms_update" on public.dms;
create policy "dms_select" on public.dms for select to authenticated
  using (sender = auth.uid() or recipient = auth.uid());
create policy "dms_insert" on public.dms for insert to authenticated
  with check (sender = auth.uid() and public.shares_group(recipient));
create policy "dms_update" on public.dms for update to authenticated
  using (recipient = auth.uid()) with check (recipient = auth.uid());

revoke all on public.dms from anon, authenticated;
grant select, insert on public.dms to authenticated;
grant update (read) on public.dms to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.dms;
exception when duplicate_object then null; end $$;

notify pgrst, 'reload schema';

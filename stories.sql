-- =====================================================================
-- House of Success — STORIES (24 h) + BIO DE PROFIL
-- À coller dans Supabase > SQL Editor > New query > Run. Peut être relancé sans danger.
-- À lancer APRÈS supabase.sql.
-- =====================================================================

-- Bio de profil (150 caractères max)
alter table public.profiles add column if not exists bio text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_bio_len') then
    alter table public.profiles add constraint profiles_bio_len check (bio is null or char_length(bio) <= 150);
  end if;
end $$;

-- Stories : texte + couleur de fond, visibles 24 h par les membres du groupe
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 200),
  bg smallint not null default 0 check (bg between 0 and 7),
  created_at timestamptz not null default now()
);
create index if not exists stories_group_idx on public.stories (group_id, created_at desc);

alter table public.stories enable row level security;
drop policy if exists "stories_select" on public.stories;
drop policy if exists "stories_insert" on public.stories;
drop policy if exists "stories_delete" on public.stories;
create policy "stories_select" on public.stories for select to authenticated
  using (public.is_member(group_id) and created_at > now() - interval '24 hours');
create policy "stories_insert" on public.stories for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(group_id));
create policy "stories_delete" on public.stories for delete to authenticated using (user_id = auth.uid());

revoke all on public.stories from anon;
grant select, insert, delete on public.stories to authenticated;

notify pgrst, 'reload schema';

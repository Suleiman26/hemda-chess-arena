-- Added after the first version: tracks, photos, duels.
alter table public.profiles add column tracks text[] not null default '{}'
  check (tracks <@ array['כימיה', 'פיזיקה', 'פיזיקה מחקרית', 'מוח']::text[] and cardinality(tracks) <= 2);
-- other players see only name, grade and photo
alter table public.players add column grade text not null default '';
alter table public.players add column avatar_path text;
alter table public.players drop column school;
alter table public.games add column kind text not null default 'event' check (kind in ('event', 'admin', 'duel'));

-- photos: private bucket, visible to approved users only; everyone writes only their own folder
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 400000, array['image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
create policy "approved see avatars" on storage.objects for select to authenticated using (bucket_id = 'avatars' and public.is_approved());
create policy "own avatar upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.is_approved() and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own avatar update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own or admin avatar delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- duels
create table public.challenges (
  id bigint generated always as identity primary key,
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  base_seconds int not null check (base_seconds between 60 and 1800),
  increment_seconds int not null default 0 check (increment_seconds between 0 and 30),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  game_id bigint references public.games (id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (from_id <> to_id)
);
alter table public.challenges enable row level security;
create policy "own challenges" on public.challenges for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid() or public.is_admin());
alter publication supabase_realtime add table public.challenges;

-- Chess arena: accounts, events, games and moves.
-- Clients only read (through RLS). Every change goes through the functions below
-- (security definer, checking auth.uid()) or through the edge functions.

create extension if not exists pg_cron;

-- ---------- people ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (length(full_name) between 2 and 80),
  phone text not null check (length(phone) between 7 and 20),
  email text not null,
  school text not null check (length(school) between 2 and 80),
  grade text not null check (length(grade) between 1 and 20),
  teacher text not null check (length(teacher) between 2 and 80),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  is_admin boolean not null default false,
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

-- what other players may see about someone (no phone, no email)
create table public.players (
  id uuid primary key references public.profiles (id) on delete cascade,
  full_name text not null,
  school text not null
);

-- ---------- events ----------
create table public.events (
  id bigint generated always as identity primary key,
  title text not null check (length(title) between 2 and 80),
  description text not null default '' check (length(description) <= 1000),
  base_seconds int not null check (base_seconds between 30 and 3600),
  increment_seconds int not null default 0 check (increment_seconds between 0 and 60),
  duration_minutes int not null default 30 check (duration_minutes between 5 and 300),
  registration text not null default 'open' check (registration in ('open', 'approval')),
  starts_at timestamptz,
  status text not null default 'open' check (status in ('draft', 'open', 'running', 'finished')),
  started_at timestamptz,
  ends_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.event_players (
  event_id bigint not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'approved' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  rating numeric not null default 1200,
  games int not null default 0,
  wins int not null default 0,
  draws int not null default 0,
  losses int not null default 0,
  whites int not null default 0,
  blacks int not null default 0,
  active boolean not null default true, -- wants new opponents
  current_game bigint,
  last_opponent uuid,
  free_since timestamptz not null default now(),
  seen_at timestamptz,
  joined_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- ---------- games ----------
create table public.games (
  id bigint generated always as identity primary key,
  event_id bigint references public.events (id) on delete set null,
  white_id uuid not null references public.profiles (id),
  black_id uuid not null references public.profiles (id),
  base_ms int not null,
  inc_ms int not null,
  status text not null default 'active' check (status in ('active', 'finished', 'aborted')),
  result text check (result in ('1-0', '0-1', '1/2-1/2')),
  termination text,
  fen text not null default 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  ply int not null default 0,
  san_moves text[] not null default '{}',
  white_ms int not null,
  black_ms int not null,
  last_move_at timestamptz,
  draw_offer text check (draw_offer in ('w', 'b')),
  white_rating numeric,
  black_rating numeric,
  white_delta numeric,
  black_delta numeric,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (white_id <> black_id)
);
create index games_event_idx on public.games (event_id);
create index games_active_idx on public.games (status) where status = 'active';
create index games_white_idx on public.games (white_id);
create index games_black_idx on public.games (black_id);

-- every move of every game, as played
create table public.moves (
  id bigint generated always as identity primary key,
  game_id bigint not null references public.games (id) on delete cascade,
  ply int not null,
  san text not null,
  uci text not null,
  fen_after text not null,
  white_ms int not null,
  black_ms int not null,
  played_at timestamptz not null default now(),
  unique (game_id, ply)
);

-- ---------- who is who ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;
create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select status = 'approved' from public.profiles where id = auth.uid()), false)
$$;

-- ---------- read rules ----------
alter table public.profiles enable row level security;
alter table public.players enable row level security;
alter table public.events enable row level security;
alter table public.event_players enable row level security;
alter table public.games enable row level security;
alter table public.moves enable row level security;

create policy "own profile or admin" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy "approved players see names" on public.players for select to authenticated
  using (public.is_approved());
create policy "approved see events" on public.events for select to authenticated
  using (public.is_admin() or (public.is_approved() and status <> 'draft'));
create policy "approved see event players" on public.event_players for select to authenticated
  using (public.is_admin() or public.is_approved());
create policy "approved see games" on public.games for select to authenticated
  using (public.is_admin() or public.is_approved());
create policy "approved see moves" on public.moves for select to authenticated
  using (public.is_admin() or public.is_approved());
-- no insert / update / delete policies: clients cannot write directly

-- live updates for the board, the standings and the event list
alter publication supabase_realtime add table public.games, public.event_players, public.events;

-- Shared game reviews (applied live as migration "shared_game_reviews"):
-- one review per game, saved by the first player who runs it; everyone sees that one.
-- The engine runs at a fixed depth with an emptied hash per position, so any device gets the same result.
create table if not exists public.game_reviews (
  game_id bigint primary key references public.games(id) on delete cascade,
  version int not null,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
-- see the live database for the policy and public.save_review(p_game, p_version, p_data)

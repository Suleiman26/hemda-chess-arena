-- Arena scoring instead of rating (applied live as migration "arena_points"):
-- win 2, draw 1, loss 0; 2nd win in a row 3, 3rd and later 4. Pairing by closest points.
-- Ties: longest win streak, most wins, fewest losses (done in the client sort).
-- Also: username = full name (migration "username_and_track_rename"), track "מ״ח".
-- The function bodies are the live ones; see finish_game and pair_event in the database.
alter table public.event_players add column if not exists points int not null default 0;
alter table public.event_players add column if not exists streak int not null default 0;
alter table public.event_players add column if not exists best_streak int not null default 0;
alter table public.games add column if not exists white_points int;
alter table public.games add column if not exists black_points int;

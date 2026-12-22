-- All database functions (game logic, pairing, duels, player and organiser actions),
-- exported from the live database. Tables: 001_schema.sql and 004_more_tables.sql.

CREATE OR REPLACE FUNCTION public.admin_clear_avatar(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_admin();
  update public.players set avatar_path = null where id = p_user;
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_create_game(p_white uuid, p_black uuid, p_base integer, p_inc integer)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare gid bigint;
begin
  perform public.require_admin();
  if p_base not between 30 and 3600 or p_inc not between 0 and 60 then raise exception 'bad time'; end if;
  if (select count(*) from public.profiles where id in (p_white, p_black) and status = 'approved') <> 2 then
    raise exception 'players not approved';
  end if;
  insert into public.games (kind, white_id, black_id, base_ms, inc_ms, white_ms, black_ms)
    values ('admin', p_white, p_black, p_base * 1000, p_inc * 1000, p_base * 1000, p_base * 1000)
    returning id into gid;
  return gid;
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_decide_registration(p_event bigint, p_user uuid, p_approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_admin();
  update public.event_players set status = (case when p_approve then 'approved' else 'rejected' end),
    free_since = now() where event_id = p_event and user_id = p_user;
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_delete_event(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_admin();
  delete from public.events where id = p_id and status in ('draft', 'open');
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_end_event(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_admin();
  update public.events set ends_at = least(ends_at, now()) where id = p_id and status = 'running';
  perform public.sweep();
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_save_event(p_id bigint, p_title text, p_description text, p_base integer, p_inc integer, p_minutes integer, p_registration text, p_starts_at timestamp with time zone, p_status text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rid bigint;
begin
  perform public.require_admin();
  if p_status not in ('draft', 'open') then raise exception 'bad status'; end if;
  if p_id is null then
    insert into public.events (title, description, base_seconds, increment_seconds, duration_minutes, registration, starts_at, status)
      values (p_title, coalesce(p_description, ''), p_base, p_inc, p_minutes, p_registration, p_starts_at, p_status)
      returning id into rid;
  else
    update public.events set title = p_title, description = coalesce(p_description, ''), base_seconds = p_base,
      increment_seconds = p_inc, duration_minutes = p_minutes, registration = p_registration, starts_at = p_starts_at,
      status = (case when status in ('draft', 'open') then p_status else status end)
      where id = p_id returning id into rid;
  end if;
  return rid;
end $function$
;

CREATE OR REPLACE FUNCTION public.admin_start_event(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_admin();
  update public.events set status = 'running', started_at = now(),
    ends_at = now() + make_interval(mins => duration_minutes)
    where id = p_id and status in ('draft', 'open');
  update public.event_players set free_since = now() - interval '5 seconds', active = true
    where event_id = p_id and status = 'approved';
  perform public.pair_event(p_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.answer_challenge(p_id bigint, p_accept boolean)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved(); c public.challenges; gid bigint; w boolean;
begin
  select * into c from public.challenges where id = p_id for update;
  if not found or c.to_id <> me then raise exception 'not yours'; end if;
  if c.status <> 'pending' or c.created_at < now() - interval '5 minutes' then
    update public.challenges set status = 'expired', decided_at = now() where id = p_id and status = 'pending';
    return null;
  end if;
  if not p_accept then
    update public.challenges set status = 'declined', decided_at = now() where id = p_id;
    return null;
  end if;
  w := random() < 0.5;
  insert into public.games (event_id, kind, white_id, black_id, base_ms, inc_ms, white_ms, black_ms)
    values (null, 'duel', (case when w then c.from_id else c.to_id end), (case when w then c.to_id else c.from_id end),
      c.base_seconds * 1000, c.increment_seconds * 1000, c.base_seconds * 1000, c.base_seconds * 1000)
    returning id into gid;
  update public.challenges set status = 'accepted', decided_at = now(), game_id = gid where id = p_id;
  return gid;
end $function$
;

CREATE OR REPLACE FUNCTION public.apply_move(p_game bigint, p_user uuid, p_ply integer, p_uci text, p_san text, p_fen text, p_end_result text, p_end_term text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  g public.games;
  side text;
  wms numeric; bms numeric; elapsed numeric;
begin
  select * into g from public.games where id = p_game for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_game'); end if;
  if g.status <> 'active' then return jsonb_build_object('ok', false, 'error', 'over'); end if;
  side := (case when g.ply % 2 = 0 then 'w' else 'b' end);
  if (side = 'w' and p_user <> g.white_id) or (side = 'b' and p_user <> g.black_id) then
    return jsonb_build_object('ok', false, 'error', 'not_your_turn');
  end if;
  if g.ply <> p_ply then return jsonb_build_object('ok', false, 'error', 'stale'); end if;
  wms := g.white_ms; bms := g.black_ms;
  if g.ply >= 2 then
    elapsed := extract(epoch from (now() - g.last_move_at)) * 1000;
    if side = 'w' then wms := wms - elapsed; else bms := bms - elapsed; end if;
    if (side = 'w' and wms <= 0) or (side = 'b' and bms <= 0) then
      perform public.finish_game(p_game, (case when side = 'w' then '0-1' else '1-0' end), 'timeout');
      return jsonb_build_object('ok', false, 'error', 'timeout');
    end if;
    if side = 'w' then wms := wms + g.inc_ms; else bms := bms + g.inc_ms; end if;
  end if;
  update public.games set fen = p_fen, ply = ply + 1, san_moves = san_moves || p_san,
    white_ms = round(wms), black_ms = round(bms), last_move_at = now(), draw_offer = null
    where id = p_game;
  insert into public.moves (game_id, ply, san, uci, fen_after, white_ms, black_ms)
    values (p_game, g.ply, p_san, p_uci, p_fen, round(wms), round(bms));
  if p_end_result is not null then
    perform public.finish_game(p_game, p_end_result, p_end_term);
  end if;
  return jsonb_build_object('ok', true, 'white_ms', round(wms), 'black_ms', round(bms), 'now', now());
end $function$
;

CREATE OR REPLACE FUNCTION public.cancel_challenge(p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved();
begin
  update public.challenges set status = 'cancelled', decided_at = now() where id = p_id and from_id = me and status = 'pending';
end $function$
;

CREATE OR REPLACE FUNCTION public.check_game(p_game bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_approved();
  perform public.check_game_internal(p_game);
end $function$
;

CREATE OR REPLACE FUNCTION public.check_game_internal(p_game bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  g public.games;
  wait interval;
  left_ms numeric;
begin
  select * into g from public.games where id = p_game;
  if not found or g.status <> 'active' then return; end if;
  wait := (case g.kind when 'event' then interval '30 seconds' when 'duel' then interval '1 minute' else interval '5 minutes' end);
  if g.ply = 0 and g.created_at < now() - wait then
    perform public.finish_game(p_game, null, 'white did not move');
    update public.event_players set active = false where event_id = g.event_id and user_id = g.white_id;
  elsif g.ply = 1 and g.last_move_at < now() - wait then
    perform public.finish_game(p_game, null, 'black did not move');
    update public.event_players set active = false where event_id = g.event_id and user_id = g.black_id;
  elsif g.ply >= 2 then
    left_ms := (case when g.ply % 2 = 0 then g.white_ms else g.black_ms end)
      - extract(epoch from (now() - g.last_move_at)) * 1000;
    if left_ms <= 0 then
      perform public.finish_game(p_game, (case when g.ply % 2 = 0 then '0-1' else '1-0' end), 'timeout');
    end if;
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.decline_draw(p_game bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved(); g public.games; theirs text;
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'active' or me not in (g.white_id, g.black_id) then return; end if;
  theirs := (case when me = g.white_id then 'b' else 'w' end);
  if g.draw_offer = theirs then
    update public.games set draw_offer = null where id = p_game;
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.finish_game(p_game bigint, p_result text, p_term text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  g public.games;
  rw numeric; rb numeric; ew numeric; sw numeric; dw numeric; db numeric;
  k constant numeric := 32;
begin
  select * into g from public.games where id = p_game for update;
  if not found or g.status <> 'active' then return; end if;
  if p_result is null then
    update public.games set status = 'aborted', termination = p_term, ended_at = now(), draw_offer = null where id = p_game;
  else
    if g.event_id is not null then
      select rating into rw from public.event_players where event_id = g.event_id and user_id = g.white_id for update;
      select rating into rb from public.event_players where event_id = g.event_id and user_id = g.black_id for update;
      ew := 1 / (1 + power(10, (rb - rw) / 400));
      sw := (case p_result when '1-0' then 1 when '0-1' then 0 else 0.5 end);
      dw := round(k * (sw - ew), 1);
      db := -dw;
      update public.event_players set rating = rating + dw, games = games + 1,
        wins = wins + (sw = 1)::int, draws = draws + (sw = 0.5)::int, losses = losses + (sw = 0)::int
        where event_id = g.event_id and user_id = g.white_id;
      update public.event_players set rating = rating + db, games = games + 1,
        wins = wins + (sw = 0)::int, draws = draws + (sw = 0.5)::int, losses = losses + (sw = 1)::int
        where event_id = g.event_id and user_id = g.black_id;
    end if;
    update public.games set status = 'finished', result = p_result, termination = p_term, ended_at = now(),
      draw_offer = null, white_rating = rw, black_rating = rb, white_delta = dw, black_delta = db
      where id = p_game;
  end if;
  if g.event_id is not null then
    update public.event_players set current_game = null, free_since = now()
      where event_id = g.event_id and user_id in (g.white_id, g.black_id) and current_game = p_game;
    perform public.pair_event(g.event_id);
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$function$
;

CREATE OR REPLACE FUNCTION public.is_approved()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select status = 'approved' from public.profiles where id = auth.uid()), false)
$function$
;

CREATE OR REPLACE FUNCTION public.join_event(p_event bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved(); e public.events; st text;
begin
  select * into e from public.events where id = p_event;
  if not found or e.status not in ('open', 'running') then raise exception 'closed'; end if;
  st := (case when e.registration = 'open' then 'approved' else 'pending' end);
  insert into public.event_players (event_id, user_id, status) values (p_event, me, st)
    on conflict (event_id, user_id) do update set status =
      (case when public.event_players.status = 'withdrawn' then excluded.status else public.event_players.status end);
  return (select status from public.event_players where event_id = p_event and user_id = me);
end $function$
;

CREATE OR REPLACE FUNCTION public.leave_event(p_event bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved();
begin
  update public.event_players set status = 'withdrawn', active = false where event_id = p_event and user_id = me;
end $function$
;

CREATE OR REPLACE FUNCTION public.offer_draw(p_game bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved(); g public.games; mine text;
begin
  select * into g from public.games where id = p_game for update;
  if g.status <> 'active' or me not in (g.white_id, g.black_id) or g.ply < 2 then return; end if;
  mine := (case when me = g.white_id then 'w' else 'b' end);
  if g.draw_offer is not null and g.draw_offer <> mine then
    perform public.finish_game(p_game, '1/2-1/2', 'agreement');
  else
    update public.games set draw_offer = mine where id = p_game;
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.pair_event(p_event bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  e public.events;
  p public.event_players;
  q public.event_players;
  pw boolean;
  gid bigint;
begin
  select * into e from public.events where id = p_event for update;
  if not found or e.status <> 'running' or now() >= e.ends_at then return; end if;
  loop
    select ep.* into p from public.event_players ep
      join public.event_presence pr on pr.event_id = ep.event_id and pr.user_id = ep.user_id
      where ep.event_id = p_event and ep.status = 'approved' and ep.active and ep.current_game is null
        and pr.seen_at > now() - interval '40 seconds' and ep.free_since <= now() - interval '2 seconds'
      order by ep.free_since, random() limit 1;
    exit when not found;
    select ep.* into q from public.event_players ep
      join public.event_presence pr on pr.event_id = ep.event_id and pr.user_id = ep.user_id
      where ep.event_id = p_event and ep.status = 'approved' and ep.active and ep.current_game is null
        and pr.seen_at > now() - interval '40 seconds' and ep.free_since <= now() - interval '2 seconds'
        and ep.user_id <> p.user_id
      order by abs(ep.rating - p.rating)
        + (case when ep.user_id = p.last_opponent or ep.last_opponent = p.user_id then 1000 else 0 end),
        random()
      limit 1;
    exit when not found;
    if (q.user_id = p.last_opponent or q.last_opponent = p.user_id) and p.free_since > now() - interval '15 seconds' then
      exit;
    end if;
    pw := (p.whites - p.blacks) < (q.whites - q.blacks)
      or ((p.whites - p.blacks) = (q.whites - q.blacks) and random() < 0.5);
    insert into public.games (event_id, white_id, black_id, base_ms, inc_ms, white_ms, black_ms)
      values (p_event,
        (case when pw then p.user_id else q.user_id end),
        (case when pw then q.user_id else p.user_id end),
        e.base_seconds * 1000, e.increment_seconds * 1000, e.base_seconds * 1000, e.base_seconds * 1000)
      returning id into gid;
    update public.event_players set current_game = gid, last_opponent = q.user_id,
      whites = whites + pw::int, blacks = blacks + (not pw)::int
      where event_id = p_event and user_id = p.user_id;
    update public.event_players set current_game = gid, last_opponent = p.user_id,
      whites = whites + (not pw)::int, blacks = blacks + pw::int
      where event_id = p_event and user_id = q.user_id;
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.ping(p_event bigint DEFAULT NULL::bigint)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved();
begin
  if p_event is not null and exists (select 1 from public.event_players where event_id = p_event and user_id = me) then
    insert into public.event_presence (event_id, user_id, seen_at) values (p_event, me, now())
      on conflict (event_id, user_id) do update set seen_at = now();
    perform public.pair_event(p_event);
  end if;
  return now();
end $function$
;

CREATE OR REPLACE FUNCTION public.require_admin()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  return auth.uid();
end $function$
;

CREATE OR REPLACE FUNCTION public.require_approved()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_approved() then raise exception 'not approved'; end if;
  return auth.uid();
end $function$
;

CREATE OR REPLACE FUNCTION public.resign(p_game bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved(); g public.games;
begin
  select * into g from public.games where id = p_game;
  if g.status <> 'active' or me not in (g.white_id, g.black_id) then return; end if;
  if g.ply < 2 then
    perform public.finish_game(p_game, null, 'aborted');
  else
    perform public.finish_game(p_game, (case when me = g.white_id then '0-1' else '1-0' end), 'resign');
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.send_challenge(p_to uuid, p_base integer, p_inc integer)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved(); cid bigint;
begin
  if p_to = me then raise exception 'self'; end if;
  if not exists (select 1 from public.profiles where id = p_to and status = 'approved') then raise exception 'no player'; end if;
  if p_base not between 60 and 1800 or p_inc not between 0 and 30 then raise exception 'bad time'; end if;
  -- no flooding: one open challenge per pair, at most 3 open at a time
  if exists (select 1 from public.challenges where status = 'pending' and created_at > now() - interval '5 minutes'
      and ((from_id = me and to_id = p_to) or (from_id = p_to and to_id = me))) then raise exception 'already'; end if;
  if (select count(*) from public.challenges where from_id = me and status = 'pending' and created_at > now() - interval '5 minutes') >= 3 then
    raise exception 'too many';
  end if;
  insert into public.challenges (from_id, to_id, base_seconds, increment_seconds) values (me, p_to, p_base, p_inc) returning id into cid;
  return cid;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_active(p_event bigint, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved();
begin
  update public.event_players set active = p_active, free_since = (case when p_active then now() else free_since end)
    where event_id = p_event and user_id = me;
  insert into public.event_presence (event_id, user_id, seen_at) values (p_event, me, now())
    on conflict (event_id, user_id) do update set seen_at = now();
  if p_active then perform public.pair_event(p_event); end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_my_avatar(p_path text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.require_approved();
begin
  if p_path is not null and split_part(p_path, '/', 1) <> me::text then raise exception 'bad path'; end if;
  update public.players set avatar_path = p_path where id = me;
end $function$
;

CREATE OR REPLACE FUNCTION public.sweep()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
  for r in select id from public.games where status = 'active' loop
    perform public.check_game_internal(r.id);
  end loop;
  update public.challenges set status = 'expired', decided_at = now()
    where status = 'pending' and created_at < now() - interval '5 minutes';
  for r in select id, ends_at from public.events where status = 'running' loop
    if now() >= r.ends_at then
      if not exists (select 1 from public.games where event_id = r.id and status = 'active') then
        update public.events set status = 'finished', finished_at = now() where id = r.id;
      end if;
    else
      perform public.pair_event(r.id);
    end if;
  end loop;
end $function$
;

select cron.schedule('arena-sweep', '3 seconds', 'select public.sweep()');

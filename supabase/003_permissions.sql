-- Server-only functions are not callable from the browser; player and organiser
-- actions only by signed-in users (each checks approval / organiser inside).
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef loop
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;
grant execute on function public.is_admin(), public.is_approved(), public.require_approved(), public.require_admin(),
  public.ping(bigint), public.join_event(bigint), public.leave_event(bigint), public.set_active(bigint, boolean),
  public.resign(bigint), public.offer_draw(bigint), public.decline_draw(bigint), public.check_game(bigint),
  public.admin_save_event(bigint, text, text, int, int, int, text, timestamptz, text), public.admin_delete_event(bigint),
  public.admin_start_event(bigint), public.admin_end_event(bigint), public.admin_decide_registration(bigint, uuid, boolean),
  public.admin_create_game(uuid, uuid, int, int)
  to authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;

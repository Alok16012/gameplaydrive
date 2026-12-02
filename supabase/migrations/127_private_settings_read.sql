-- 127: Players can no longer read the house's settings.
--
-- app_settings had the policy "anyone signed in reads settings" (using true): any player could select every row —
-- outcome_control (who is on force win / force loss, and the global mode), each game's RTP and outcome mode,
-- the crash log with other users' ids, the partnership numbers of every account, the agents' payment rows.
-- get_outcome_control() and get_outcome_mode(user, game) were also callable by any player, for any user id.
--
-- Now:
--   * A signed-in account reads only the rows the app itself needs in the browser (bots_auto, jili_games); the
--     Super Admin still reads everything. Everything else was already read through /api routes or definer functions.
--   * Game settings for the player app come from game_settings_public(): the same object as app_settings.games
--     without each game's rtp and outcome_mode.
--   * get_outcome_control / get_outcome_mode are for the server and the database's own functions only. (Every
--     function that calls them is SECURITY DEFINER, so the games are not affected; my_outcome_mode stays for
--     browsers still on an older build.)

begin;

create or replace function public.game_settings_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(g.key, case when jsonb_typeof(g.value) = 'object' then g.value - 'rtp' - 'outcome_mode' else g.value end), '{}'::jsonb)
    from app_settings s, jsonb_each(case when jsonb_typeof(s.value) = 'object' then s.value else '{}'::jsonb end) g
   where s.key = 'games';
$$;
revoke execute on function public.game_settings_public() from public, anon;
grant execute on function public.game_settings_public() to authenticated;

drop policy if exists "anyone signed in reads settings" on public.app_settings;
drop policy if exists "signed in reads public settings" on public.app_settings;
create policy "signed in reads public settings" on public.app_settings for select to authenticated
  using (key in ('bots_auto', 'jili_games') or public.is_superadmin());

revoke execute on function public.get_outcome_control() from public, anon, authenticated;
revoke execute on function public.get_outcome_mode(uuid, text) from public, anon, authenticated;
grant execute on function public.get_outcome_control() to service_role;
grant execute on function public.get_outcome_mode(uuid, text) to service_role;

commit;
notify pgrst, 'reload schema';

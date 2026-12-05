-- Explicit table privileges. Newer hosted Supabase projects no longer grant public-schema
-- tables to anon/authenticated by default, so RLS alone left leaders with "permission denied".
-- anon gets nothing: team members read only through the security-definer RPCs.

grant usage on schema public to anon, authenticated;

grant select on public.leaders to authenticated;
grant update (display_name) on public.leaders to authenticated;

grant select, insert, update, delete on public.scores to authenticated;

-- column default for scores.share_slug runs as the inserting role
grant execute on function public.random_slug(int) to authenticated;

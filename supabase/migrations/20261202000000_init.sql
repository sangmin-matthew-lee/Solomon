-- Solomon Phase 1 schema.
-- Leaders log in; team members are anonymous and read published songs only through
-- the security-definer functions below (never the tables directly).

create extension if not exists pgcrypto with schema extensions;

create or replace function public.random_slug(len int default 12)
returns text
language sql
volatile
set search_path = ''
as $$
  select substr(translate(encode(extensions.gen_random_bytes(len), 'base64'), '+/=', '-_'), 1, len);
$$;

-- one row per leader -------------------------------------------------------------------
create table public.leaders (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  team_slug text not null unique default public.random_slug(10),
  created_at timestamptz not null default now()
);

alter table public.leaders enable row level security;

create policy "leader reads own row" on public.leaders
  for select to authenticated using (id = (select auth.uid()));
create policy "leader updates own row" on public.leaders
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.leaders (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- scores -------------------------------------------------------------------------------
create table public.scores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.leaders (id) on delete cascade,
  title text not null,
  -- stays the same across edits and re-imports
  share_slug text not null unique default public.random_slug(12),
  -- leader can unshare; the link then shows "not available"
  is_shared boolean not null default true,
  -- working copy: { score, settings } and the id-injected MusicXML Verovio renders
  draft jsonb not null,
  draft_xml text not null,
  draft_updated_at timestamptz not null default now(),
  -- what team members see; null until the first publish
  published jsonb,
  published_xml text,
  published_at timestamptz,
  original_path text,
  original_filename text,
  created_at timestamptz not null default now()
);

create index scores_owner_idx on public.scores (owner_id);

-- server clock decides "has unpublished changes" (draft_updated_at vs published_at)
create or replace function public.touch_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.draft is distinct from old.draft or new.draft_xml is distinct from old.draft_xml then
    new.draft_updated_at = now();
  end if;
  return new;
end;
$$;

create trigger scores_touch_draft
  before update on public.scores
  for each row execute function public.touch_draft();

alter table public.scores enable row level security;

create policy "owner selects" on public.scores
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "owner inserts" on public.scores
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "owner updates" on public.scores
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner deletes" on public.scores
  for delete to authenticated using (owner_id = (select auth.uid()));

-- publish: copy the draft to the published columns ----------------------------------------
create or replace function public.publish_score(score_id uuid)
returns timestamptz
language sql
security invoker
set search_path = ''
as $$
  update public.scores
     set published = draft, published_xml = draft_xml, published_at = now()
   where id = score_id and owner_id = (select auth.uid())
  returning published_at;
$$;

-- anonymous read paths ----------------------------------------------------------------
create or replace function public.get_shared_score(slug text)
returns table (title text, model jsonb, xml text, published_at timestamptz, team_slug text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(s.published #>> '{score,title}', s.title), s.published, s.published_xml, s.published_at, l.team_slug
    from public.scores s
    join public.leaders l on l.id = s.owner_id
   where s.share_slug = slug and s.is_shared and s.published is not null;
$$;

create or replace function public.get_team(slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', l.display_name,
    'songs', coalesce((
      select jsonb_agg(jsonb_build_object('title', coalesce(s.published #>> '{score,title}', s.title), 'slug', s.share_slug, 'published_at', s.published_at)
                       order by coalesce(s.published #>> '{score,title}', s.title))
        from public.scores s
       where s.owner_id = l.id and s.is_shared and s.published is not null
    ), '[]'::jsonb))
    from public.leaders l
   where l.team_slug = slug;
$$;

revoke all on function public.get_shared_score(text) from public;
revoke all on function public.get_team(text) from public;
grant execute on function public.get_shared_score(text) to anon, authenticated;
grant execute on function public.get_team(text) to anon, authenticated;
revoke all on function public.publish_score(uuid) from public, anon;
grant execute on function public.publish_score(uuid) to authenticated;

-- storage: original uploads under originals/<owner id>/... ---------------------------------
insert into storage.buckets (id, name, public)
values ('originals', 'originals', false)
on conflict (id) do nothing;

create policy "leader manages own originals" on storage.objects
  for all to authenticated
  using (bucket_id = 'originals' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'originals' and (storage.foldername(name))[1] = (select auth.uid())::text);

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.touch_draft() from public, anon, authenticated;

-- Phase 2: original PDF (leader only) and proofreading checklist.

alter table public.scores
  add column pdf_path text,
  -- { "checked": [measure indices], "flagged": [checked measures edited afterwards] }
  add column proof jsonb not null default '{"checked": [], "flagged": []}'::jsonb;

insert into storage.buckets (id, name, public)
values ('pdfs', 'pdfs', false)
on conflict (id) do nothing;

-- PDFs live under pdfs/<owner id>/<score id>/…; never readable by team members.
create policy "leader manages own pdfs" on storage.objects
  for all to authenticated
  using (bucket_id = 'pdfs' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'pdfs' and (storage.foldername(name))[1] = (select auth.uid())::text);

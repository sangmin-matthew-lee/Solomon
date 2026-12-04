import type { Score, ScoreSettings } from '../model/types';
import { supabase } from './supabase';

export interface StoredModel {
  score: Score;
  settings: ScoreSettings;
}

export interface ScoreRow {
  id: string;
  title: string;
  share_slug: string;
  is_shared: boolean;
  draft: StoredModel;
  draft_xml: string;
  draft_updated_at: string;
  published_at: string | null;
  original_filename: string | null;
  created_at: string;
  pdf_path: string | null;
  proof: Proof;
}

/** Proofreading checklist (leader only): checked measures, and checked measures edited afterwards. */
export interface Proof {
  checked: number[];
  flagged: number[];
}

export interface ScoreListItem {
  id: string;
  title: string;
  share_slug: string;
  is_shared: boolean;
  draft_updated_at: string;
  published_at: string | null;
}

export interface SharedScore {
  title: string;
  model: StoredModel;
  xml: string;
  published_at: string;
  team_slug: string;
}

export interface Team {
  name: string;
  songs: { title: string; slug: string; published_at: string }[];
}

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const hasUnpublishedChanges = (s: Pick<ScoreListItem, 'draft_updated_at' | 'published_at'>) =>
  !s.published_at || new Date(s.draft_updated_at) > new Date(s.published_at);

export async function listScores(): Promise<ScoreListItem[]> {
  return check(
    await supabase
      .from('scores')
      .select('id,title,share_slug,is_shared,draft_updated_at,published_at')
      .order('draft_updated_at', { ascending: false }),
  ) as ScoreListItem[];
}

export async function getScore(id: string): Promise<ScoreRow> {
  return check(
    await supabase
      .from('scores')
      .select('id,title,share_slug,is_shared,draft,draft_xml,draft_updated_at,published_at,original_filename,created_at,pdf_path,proof')
      .eq('id', id)
      .single(),
  ) as ScoreRow;
}

async function uploadOriginal(scoreId: string, file: File): Promise<string> {
  const { data: u } = await supabase.auth.getUser();
  const path = `${u.user!.id}/${scoreId}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_')}`;
  check(await supabase.storage.from('originals').upload(path, file, { upsert: false }));
  return path;
}

export async function createScore(model: StoredModel, xml: string, file: File): Promise<string> {
  const row = check(
    await supabase
      .from('scores')
      .insert({ title: model.score.title, draft: model, draft_xml: xml, original_filename: file.name })
      .select('id')
      .single(),
  ) as { id: string };
  try {
    const path = await uploadOriginal(row.id, file);
    await supabase.from('scores').update({ original_path: path }).eq('id', row.id);
  } catch (e) {
    console.warn('original upload failed', e); // the score itself is saved; the original is only a backup
  }
  return row.id;
}

export async function saveDraft(id: string, title: string, model: StoredModel, xml?: string, proof?: Proof) {
  const patch: Record<string, unknown> = { title, draft: { ...model, score: { ...model.score, title } } };
  if (xml !== undefined) patch.draft_xml = xml;
  if (proof !== undefined) patch.proof = proof;
  check(await supabase.from('scores').update(patch).eq('id', id));
}

export async function replaceOriginal(id: string, model: StoredModel, xml: string, file: File) {
  const path = await uploadOriginal(id, file).catch(() => null);
  check(
    await supabase
      .from('scores')
      .update({
        draft: model,
        draft_xml: xml,
        original_filename: file.name,
        ...(path ? { original_path: path } : {}),
      })
      .eq('id', id),
  );
}

export async function publishScore(id: string): Promise<string> {
  return check(await supabase.rpc('publish_score', { score_id: id })) as string;
}

export async function setShared(id: string, shared: boolean) {
  check(await supabase.from('scores').update({ is_shared: shared }).eq('id', id));
}

/** "Posted" = members can open it: published at least once and shared. */
export const isPosted = (s: Pick<ScoreListItem, 'published_at' | 'is_shared'>) => !!s.published_at && s.is_shared;

/** on: publish the saved draft if it is ahead of the published version, then share; off: stop sharing */
export async function postScore(s: ScoreListItem, on: boolean) {
  if (!on) return setShared(s.id, false);
  if (hasUnpublishedChanges(s)) await publishScore(s.id);
  if (!s.is_shared) await setShared(s.id, true);
}

export async function deleteScore(id: string) {
  const { data: u } = await supabase.auth.getUser();
  const folder = `${u.user!.id}/${id}`;
  for (const bucket of ['originals', 'pdfs']) {
    const files = await supabase.storage.from(bucket).list(folder);
    if (files.data?.length) await supabase.storage.from(bucket).remove(files.data.map((f) => `${folder}/${f.name}`));
  }
  check(await supabase.from('scores').delete().eq('id', id));
}

export async function getSharedScore(slug: string): Promise<SharedScore | null> {
  const rows = check(await supabase.rpc('get_shared_score', { slug })) as SharedScore[];
  return rows[0] ?? null;
}

export async function getTeam(slug: string): Promise<Team | null> {
  return check(await supabase.rpc('get_team', { slug })) as Team | null;
}

export async function getMyLeader(): Promise<{ display_name: string; team_slug: string } | null> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return null;
  return check(await supabase.from('leaders').select('display_name,team_slug').eq('id', u.user.id).maybeSingle()) as {
    display_name: string;
    team_slug: string;
  } | null;
}

export async function updateDisplayName(name: string) {
  const { data: u } = await supabase.auth.getUser();
  check(await supabase.from('leaders').update({ display_name: name }).eq('id', u.user!.id));
}

// --- original PDF (leader only) ------------------------------------------------------------

export async function uploadPdf(scoreId: string, file: File): Promise<string> {
  const { data: u } = await supabase.auth.getUser();
  const path = `${u.user!.id}/${scoreId}/${Date.now()}.pdf`;
  check(await supabase.storage.from('pdfs').upload(path, file, { contentType: 'application/pdf' }));
  const old = (check(await supabase.from('scores').select('pdf_path').eq('id', scoreId).single()) as { pdf_path: string | null }).pdf_path;
  check(await supabase.from('scores').update({ pdf_path: path }).eq('id', scoreId));
  if (old) await supabase.storage.from('pdfs').remove([old]);
  return path;
}

export async function downloadPdf(path: string): Promise<ArrayBuffer> {
  const blob = check(await supabase.storage.from('pdfs').download(path)) as Blob;
  return blob.arrayBuffer();
}

export async function removePdf(scoreId: string, path: string) {
  await supabase.storage.from('pdfs').remove([path]);
  check(await supabase.from('scores').update({ pdf_path: null }).eq('id', scoreId));
}

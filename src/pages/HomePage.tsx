import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteScore, getMyLeader, hasUnpublishedChanges, isPosted, listScores, postScore, publishScore, updateDisplayName, type ScoreListItem } from '../data/api';
import { supabase } from '../data/supabase';
import { useI18n } from '../i18n';
import { LangToggle } from '../App';
import { CopyLink, teamUrl } from '../components/CopyLink';

export function HomePage() {
  const { t } = useI18n();
  const [scores, setScores] = useState<ScoreListItem[] | null>(null);
  const [leader, setLeader] = useState<{ display_name: string; team_slug: string } | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    listScores().then(setScores).catch((e) => setError(String(e)));
    getMyLeader()
      .then((l) => {
        setLeader(l);
        setName(l?.display_name ?? '');
      })
      .catch((e) => setError(String(e)));
  }, []);

  const reload = () => listScores().then(setScores);
  const message = (e: unknown) => String(e instanceof Error ? e.message : e);

  const withBusy = async (ids: string[], work: () => Promise<unknown>) => {
    setBusy((b) => new Set([...b, ...ids]));
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(message(e));
    } finally {
      await reload().catch((e) => setError(message(e)));
      setBusy((b) => new Set([...b].filter((id) => !ids.includes(id))));
    }
  };

  const toggleSelected = (id: string) =>
    setSelected((sel) => {
      const next = new Set(sel);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // ids of deleted scores may linger in `selected`; only rows still listed count
  const chosen = (scores ?? []).filter((s) => selected.has(s.id));
  const allSelected = !!scores?.length && chosen.length === scores.length;

  const deleteSelected = () => {
    if (!chosen.length) return;
    const titles = chosen.map((s) => `• ${s.title}`).join('\n');
    if (!window.confirm(`${t('home.deleteConfirm', { n: chosen.length })}\n\n${titles}`)) return;
    void withBusy(
      chosen.map((s) => s.id),
      async () => {
        // one at a time so a failure stops with the rest intact
        for (const s of chosen) await deleteScore(s.id);
      },
    );
  };

  const status = (s: ScoreListItem) => {
    if (!s.published_at) return t('home.status.draft');
    if (!s.is_shared) return t('home.status.unshared');
    return hasUnpublishedChanges(s) ? t('home.status.changes') : t('home.status.published');
  };

  return (
    <div className="page">
      <div className="title-row">
        <h1>Solomon</h1>
        <LangToggle />
        <button className="link" onClick={() => supabase.auth.signOut()}>
          {t('logout')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {leader && (
        <section className="card stack">
          <label>
            {t('home.displayName')}
            <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== leader.display_name && updateDisplayName(name)} />
          </label>
          <div>
            {t('home.teamLink')}: <CopyLink url={teamUrl(leader.team_slug)} />
          </div>
        </section>
      )}
      <div className="title-row">
        <h2>{t('home.title')}</h2>
        <Link className="button" to="/practice?from=%2F">
          {t('practice.button')}
        </Link>
        <Link className="button" to="/new-song">
          {t('home.newSong')}
        </Link>
        <Link className="button primary" to="/new">
          {t('home.upload')}
        </Link>
      </div>
      {scores === null ? (
        <p>{t('common.loading')}</p>
      ) : scores.length === 0 ? (
        <p className="muted">{t('home.empty')}</p>
      ) : (
        <>
          <div className="bulk-bar">
            <label className="inline">
              <input
                type="checkbox"
                className="select-box"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(scores.map((s) => s.id)))}
              />
              {t('home.selectAll')}
            </label>
            <button className="danger" disabled={chosen.length === 0 || busy.size > 0} onClick={deleteSelected}>
              {t('home.deleteSelected', { n: chosen.length })}
            </button>
          </div>
          <ul className="song-list">
            {scores.map((s) => {
              const posted = isPosted(s);
              return (
                <li key={s.id} className={busy.has(s.id) ? 'busy' : ''}>
                  <input
                    type="checkbox"
                    className="select-box"
                    aria-label={t('home.select', { title: s.title })}
                    checked={selected.has(s.id)}
                    onChange={() => toggleSelected(s.id)}
                  />
                  <span className="song-title">
                    <Link to={`/edit/${s.id}`}>{s.title}</Link> <span className="badge">{status(s)}</span>
                  </span>
                  {posted && hasUnpublishedChanges(s) && (
                    <button
                      className="compact"
                      disabled={busy.has(s.id)}
                      onClick={() => withBusy([s.id], () => publishScore(s.id))}
                      title={t('editor.publishHint')}
                    >
                      {t('home.publishChanges')}
                    </button>
                  )}
                  <label className="switch" title={t('home.postHint')}>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={t('home.post', { title: s.title })}
                      checked={posted}
                      disabled={busy.has(s.id)}
                      onChange={() => withBusy([s.id], () => postScore(s, !posted))}
                    />
                    <span>{posted ? t('home.posted') : t('home.notPosted')}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

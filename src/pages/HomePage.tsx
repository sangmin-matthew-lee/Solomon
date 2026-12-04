import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { deleteScore, getMyLeader, hasUnpublishedChanges, listScores, publishScore, setShared, updateDisplayName, type ScoreListItem } from '../data/api';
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

  const withBusy = async (ids: string[], work: () => Promise<unknown>) => {
    setBusy((b) => new Set([...b, ...ids]));
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(String(e));
    } finally {
      await reload().catch((e) => setError(String(e)));
      setBusy((b) => new Set([...b].filter((id) => !ids.includes(id))));
    }
  };

  const isPosted = (s: ScoreListItem) => !!s.published_at && s.is_shared;

  /** on = publish the saved draft (if it has unpublished changes) and share; off = stop sharing */
  const togglePosted = (s: ScoreListItem) =>
    withBusy([s.id], async () => {
      if (isPosted(s)) return setShared(s.id, false);
      if (hasUnpublishedChanges(s)) await publishScore(s.id);
      if (!s.is_shared) await setShared(s.id, true);
    });

  const publishChanges = (s: ScoreListItem) => withBusy([s.id], () => publishScore(s.id));

  const toggleSelected = (id: string) =>
    setSelected((sel) => {
      const next = new Set(sel);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const deleteSelected = () => {
    const ids = [...selected].filter((id) => scores?.some((s) => s.id === id));
    if (!ids.length) return;
    const titles = scores!.filter((s) => selected.has(s.id)).map((s) => `• ${s.title}`).join('\n');
    if (!window.confirm(`${t('home.deleteConfirm', { n: ids.length })}\n\n${titles}`)) return;
    void withBusy(ids, async () => {
      // one at a time so a failure stops with the rest intact
      for (const id of ids) {
        await deleteScore(id);
        setSelected((sel) => {
          const next = new Set(sel);
          next.delete(id);
          return next;
        });
      }
    });
  };

  const allSelected = !!scores?.length && scores.every((s) => selected.has(s.id));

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
            <label>
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(scores.map((s) => s.id)))}
              />
              {t('home.selectAll')}
            </label>
            <button className="danger" disabled={selected.size === 0 || busy.size > 0} onClick={deleteSelected}>
              {t('home.deleteSelected', { n: selected.size })}
            </button>
          </div>
          <ul className="song-list">
            {scores.map((s) => (
              <li key={s.id} className={busy.has(s.id) ? 'busy' : ''}>
                <input
                  type="checkbox"
                  aria-label={t('home.select', { title: s.title })}
                  checked={selected.has(s.id)}
                  onChange={() => toggleSelected(s.id)}
                />
                <span className="song-title">
                  <Link to={`/edit/${s.id}`}>{s.title}</Link> <span className="badge">{status(s)}</span>
                </span>
                {isPosted(s) && hasUnpublishedChanges(s) && (
                  <button className="small" disabled={busy.has(s.id)} onClick={() => publishChanges(s)} title={t('editor.publishHint')}>
                    {t('home.publishChanges')}
                  </button>
                )}
                <label className="switch" title={t('home.postHint')}>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={t('home.post', { title: s.title })}
                    checked={isPosted(s)}
                    disabled={busy.has(s.id)}
                    onChange={() => togglePosted(s)}
                  />
                  <span>{isPosted(s) ? t('home.posted') : t('home.notPosted')}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

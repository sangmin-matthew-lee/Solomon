import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getMyLeader, hasUnpublishedChanges, listScores, updateDisplayName, type ScoreListItem } from '../data/api';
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

  useEffect(() => {
    listScores().then(setScores).catch((e) => setError(String(e)));
    getMyLeader()
      .then((l) => {
        setLeader(l);
        setName(l?.display_name ?? '');
      })
      .catch((e) => setError(String(e)));
  }, []);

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
        <ul className="song-list">
          {scores.map((s) => (
            <li key={s.id}>
              <Link to={`/edit/${s.id}`}>{s.title}</Link> <span className="badge">{status(s)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

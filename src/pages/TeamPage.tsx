import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getTeam, type Team } from '../data/api';
import { useI18n } from '../i18n';
import { LangToggle } from '../App';

export function TeamPage() {
  const { slug = '' } = useParams();
  const { t } = useI18n();
  const [team, setTeam] = useState<Team | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getTeam(slug).then(setTeam).catch((e) => setError(String(e)));
  }, [slug]);

  if (error) return <div className="page error">{t('common.error')}: {error}</div>;
  if (team === undefined) return <div className="page">{t('common.loading')}</div>;
  if (team === null) return <div className="page">{t('team.notfound')}</div>;
  return (
    <div className="page">
      <div className="title-row">
        <h1>{t('team.title', { name: team.name || 'Solomon' })}</h1>
        <LangToggle />
      </div>
      <Link className="button primary practice-link" to={`/practice?from=${encodeURIComponent(`/t/${slug}`)}`}>
        {t('practice.button')}
      </Link>
      {team.songs.length === 0 ? (
        <p className="muted">{t('team.empty')}</p>
      ) : (
        <ul className="song-list songs-only">
          {team.songs.map((s) => (
            <li key={s.slug}>
              <Link to={`/s/${s.slug}`}>{s.title}</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

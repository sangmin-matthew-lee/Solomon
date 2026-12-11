import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getSharedScore, type SharedScore } from '../data/api';
import { useI18n } from '../i18n';
import { Player } from '../components/Player';
import { LangToggle } from '../App';

export function SharedPlayerPage() {
  const { slug = '' } = useParams();
  const { t } = useI18n();
  const [data, setData] = useState<SharedScore | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSharedScore(slug)
      .then((d) => {
        setData(d);
        if (d) document.title = `${d.title} · Solomon`;
      })
      .catch((e) => setError(String(e)));
  }, [slug]);

  if (error) return <div className="page error">{t('common.error')}: {error}</div>;
  if (data === undefined) return <div className="page">{t('common.loading')}</div>;
  if (data === null)
    return (
      <div className="page">
        <h1>{t('notfound.title')}</h1>
        <p>{t('notfound.body')}</p>
      </div>
    );

  return (
    <Player
      key={slug}
      model={data.model}
      xml={data.xml}
      storageKey={`solomon.prefs.${slug}`}
      header={
        <div className="title-row">
          <h1>{data.title}</h1>
          <Link to={`/t/${data.team_slug}`}>{t('player.team')}</Link>
          <Link to={`/practice?from=${encodeURIComponent(`/s/${slug}`)}`}>{t('practice.button')}</Link>
          <LangToggle />
        </div>
      }
    />
  );
}

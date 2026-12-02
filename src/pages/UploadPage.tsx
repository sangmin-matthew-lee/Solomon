import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createScore } from '../data/api';
import { ImportError } from '../import/parseMusicXml';
import { readScoreFile } from '../import/readScoreFile';
import { defaultSettings } from '../model/voices';
import { useI18n, type MsgKey } from '../i18n';

export function importErrorMessage(e: unknown, t: (k: MsgKey) => string) {
  if (e instanceof ImportError) return t(`import.error.${e.message}` as MsgKey);
  return `${t('common.error')}: ${String(e)}`;
}

export function UploadPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { score, renderXml } = await readScoreFile(file);
      const id = await createScore({ score, settings: defaultSettings(score) }, renderXml, file);
      navigate(`/edit/${id}?new=1`);
    } catch (e) {
      setError(importErrorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page narrow">
      <p>
        <Link to="/">← Solomon</Link>
      </p>
      <h1>{t('upload.title')}</h1>
      <label className="file-pick">
        {t('upload.pick')}
        <input type="file" accept=".xml,.musicxml,.mxl,.mscz,.mscx,.nwc,.nwctxt" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      <p className="muted">{t('upload.musescoreHint')}</p>
      {busy && <p>{t('upload.importing')}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createScore } from '../data/api';
import { parseMusicXml } from '../import/parseMusicXml';
import { newSongXml, type NewSongOptions } from '../edit/newSong';
import { defaultSettings } from '../model/voices';
import { keyName } from '../model/pitch';
import { useI18n } from '../i18n';

const KEYS = Array.from({ length: 15 }, (_, i) => i - 7);
const TIMES: [number, number][] = [
  [4, 4],
  [3, 4],
  [2, 4],
  [6, 8],
  [2, 2],
  [12, 8],
  [9, 8],
];

export function NewSongPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [o, setO] = useState<NewSongOptions>({ title: '', composer: '', voicing: 'satb', fifths: 0, beats: 4, beatType: 4, measures: 16, tempo: 80 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<NewSongOptions>) => setO((x) => ({ ...x, ...p }));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const xml = newSongXml({ ...o, title: o.title.trim() || t('newsong.untitled') });
      const { score, renderXml } = parseMusicXml(xml);
      const file = new File([xml], `${score.title}.musicxml`, { type: 'application/vnd.recordare.musicxml+xml' });
      const id = await createScore({ score, settings: defaultSettings(score) }, renderXml, file);
      navigate(`/edit/${id}?input=1`);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };

  return (
    <div className="page narrow">
      <p>
        <Link to="/">← Solomon</Link>
      </p>
      <h1>{t('newsong.title')}</h1>
      <form className="stack" onSubmit={create}>
        <label>
          {t('editor.title')}
          <input value={o.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('newsong.untitled')} />
        </label>
        <label>
          {t('newsong.composer')}
          <input value={o.composer} onChange={(e) => set({ composer: e.target.value })} />
        </label>
        <fieldset className="stack">
          <legend>{t('newsong.voicing')}</legend>
          <label className="inline">
            <input type="radio" checked={o.voicing === 'satb'} onChange={() => set({ voicing: 'satb' })} /> {t('newsong.satb')}
          </label>
          <label className="inline">
            <input type="radio" checked={o.voicing === 'melody'} onChange={() => set({ voicing: 'melody' })} /> {t('newsong.melody')}
          </label>
        </fieldset>
        <label>
          {t('newsong.key')}
          <select value={o.fifths} onChange={(e) => set({ fifths: Number(e.target.value) })}>
            {KEYS.map((f) => (
              <option key={f} value={f}>
                {keyName(f)} / {keyName(f, 'minor')}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('newsong.time')}
          <select value={`${o.beats}/${o.beatType}`} onChange={(e) => set({ beats: Number(e.target.value.split('/')[0]), beatType: Number(e.target.value.split('/')[1]) })}>
            {TIMES.map(([b, bt]) => (
              <option key={`${b}/${bt}`} value={`${b}/${bt}`}>
                {b}/{bt}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('newsong.measures')}
          <input type="number" min={1} max={300} value={o.measures} onChange={(e) => set({ measures: Math.max(1, Math.min(300, Number(e.target.value) || 1)) })} />
        </label>
        <label>
          {t('key.tempo')}
          <input type="number" min={30} max={240} value={o.tempo} onChange={(e) => set({ tempo: Math.max(30, Math.min(240, Number(e.target.value) || 80)) })} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>
          {t('newsong.create')}
        </button>
      </form>
    </div>
  );
}

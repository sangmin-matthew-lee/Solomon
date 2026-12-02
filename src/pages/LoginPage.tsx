import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../data/supabase';
import { useSession } from '../data/useSession';
import { useI18n } from '../i18n';
import { LangToggle } from '../App';

export function LoginPage() {
  const { t } = useI18n();
  const session = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (session) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    setFailed(!!error);
  };

  return (
    <div className="page narrow">
      <div className="title-row">
        <h1>Solomon</h1>
        <LangToggle />
      </div>
      <h2>{t('login.title')}</h2>
      <form onSubmit={submit} className="stack">
        <label>
          {t('login.email')}
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          {t('login.password')}
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {failed && <p className="error">{t('login.failed')}</p>}
        <button className="primary" disabled={busy}>
          {t('login.submit')}
        </button>
      </form>
      <p className="muted">{t('login.memberHint')}</p>
    </div>
  );
}

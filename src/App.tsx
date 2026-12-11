import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useI18n } from './i18n';
import { supabaseConfigured } from './data/supabase';
import { useSession } from './data/useSession';
import { SharedPlayerPage } from './pages/SharedPlayerPage';
import { TeamPage } from './pages/TeamPage';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { UploadPage } from './pages/UploadPage';
import { EditorPage } from './pages/EditorPage';
import { NewSongPage } from './pages/NewSongPage';
import { PracticePage } from './pages/PracticePage';

export function LangToggle() {
  const { lang, setLang, t } = useI18n();
  return (
    <button className="link" onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}>
      {t('lang.toggle')}
    </button>
  );
}

function RequireLeader({ children }: { children: ReactNode }) {
  const session = useSession();
  const { t } = useI18n();
  if (session === undefined) return <div className="page">{t('common.loading')}</div>;
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  const { t } = useI18n();
  if (!supabaseConfigured) {
    return (
      <div className="page">
        <h1>Solomon</h1>
        <p className="error">{t('config.missing')}</p>
      </div>
    );
  }
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/s/:slug" element={<SharedPlayerPage />} />
        <Route path="/t/:slug" element={<TeamPage />} />
        <Route path="/practice" element={<PracticePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <RequireLeader>
              <HomePage />
            </RequireLeader>
          }
        />
        <Route
          path="/new"
          element={
            <RequireLeader>
              <UploadPage />
            </RequireLeader>
          }
        />
        <Route
          path="/new-song"
          element={
            <RequireLeader>
              <NewSongPage />
            </RequireLeader>
          }
        />
        <Route
          path="/edit/:id"
          element={
            <RequireLeader>
              <EditorPage />
            </RequireLeader>
          }
        />
        <Route
          path="*"
          element={
            <div className="page">
              <h1>404</h1>
              <Link to="/">Solomon</Link>
            </div>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}

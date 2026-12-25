import { useEffect, useState } from 'react';
import { testConnection } from './lib/firebase';
import type { AppSettings, UserProfile } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { UserDashboard } from './components/UserDashboard';
import { AdminAuthModal } from './components/AdminAuthModal';
import { AdminPanel } from './components/AdminPanel';

const DEFAULT_SETTINGS: AppSettings = {
  allowSelfRegister: true,
  allowNameChange: true,
  allowMobileChange: true,
  allowMessageDelete: true,
  allowAvatarChange: true,
};

function PremkoriApp() {
  // Tokens stay strictly in React memory (never persisted in localStorage)
  const [userToken, setUserToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);

  useEffect(() => {
    testConnection().catch(() => {});

    fetch('/api/config/public')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.settings) setSettings(data.settings);
      })
      .catch(() => {});
  }, []);

  const handleUserLogin = async (userId: string, password: string) => {
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoginError(data.error || 'Sign-in failed.');
        return;
      }
      setUserToken(data.token);
      setCurrentUser(data.user);
      if (data.settings) setSettings(data.settings);
    } catch {
      setLoginError('Could not connect to server.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleUserRegister = async (payload: {
    userId: string;
    password: string;
    name: string;
    username: string;
    mobile: string;
  }) => {
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoginError(data.error || 'Could not create account.');
        return;
      }
      setUserToken(data.token);
      setCurrentUser(data.user);
      if (data.settings) setSettings(data.settings);
    } catch {
      setLoginError('Could not connect to server.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleUserLogout = () => {
    if (userToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${userToken}` },
      }).catch(() => {});
    }
    setUserToken(null);
    setCurrentUser(null);
    setLoginError(null);
  };

  if (adminToken) {
    return (
      <AdminPanel
        token={adminToken}
        onExit={() => setAdminToken(null)}
      />
    );
  }

  return (
    <>
      {userToken && currentUser ? (
        <UserDashboard
          token={userToken}
          user={currentUser}
          settings={settings}
          onUserUpdated={setCurrentUser}
          onSettingsUpdated={setSettings}
          onLogout={handleUserLogout}
        />
      ) : (
        <LoginView
          allowSelfRegister={settings.allowSelfRegister}
          onLogin={handleUserLogin}
          onRegister={handleUserRegister}
          onOpenAdmin={() => setAdminModalOpen(true)}
          error={loginError}
          loading={loggingIn}
        />
      )}

      {!userToken && adminModalOpen && (
        <AdminAuthModal
          onSuccess={(token) => {
            setAdminModalOpen(false);
            setAdminToken(token);
          }}
          onClose={() => setAdminModalOpen(false)}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PremkoriApp />
    </ErrorBoundary>
  );
}

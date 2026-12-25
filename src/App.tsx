import { useEffect, useState } from 'react';
import { testConnection } from './lib/firebase';
import type { AppSettings, UserProfile } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PremkoriLogoIcon } from './components/BrandMark';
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

const USER_SESSION_KEY = 'premkori_user_session';

function readSavedUserToken(): string | null {
  try {
    const val = window.localStorage.getItem(USER_SESSION_KEY);
    if (val && val.trim()) return val.trim();
  } catch {
    // fallback to sessionStorage if localStorage is restricted
  }
  try {
    const val = window.sessionStorage.getItem(USER_SESSION_KEY);
    if (val && val.trim()) return val.trim();
  } catch {
    // ignore
  }
  return null;
}

function saveUserToken(token: string) {
  try {
    window.localStorage.setItem(USER_SESSION_KEY, token);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.setItem(USER_SESSION_KEY, token);
  } catch {
    // ignore
  }
}

function clearUserToken() {
  try {
    window.localStorage.removeItem(USER_SESSION_KEY);
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(USER_SESSION_KEY);
  } catch {
    // ignore
  }
}

function PremkoriApp() {
  const [userToken, setUserToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [restoringSession, setRestoringSession] = useState(true);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [adminModalOpen, setAdminModalOpen] = useState(false);
  // Admin token stays strictly in React memory (never persisted across reloads)
  const [adminToken, setAdminToken] = useState<string | null>(null);

  useEffect(() => {
    testConnection().catch(() => {});

    fetch('/api/config/public')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.settings) setSettings(data.settings);
      })
      .catch(() => {});

    // Automatically restore user session until explicit logout
    const saved = readSavedUserToken();
    let cancelled = false;

    const tryRestore = async (attempt: number) => {
      try {
        const res = await fetch('/api/me', {
          credentials: 'include',
          cache: 'no-store',
          headers: saved ? { Authorization: `Bearer ${saved}` } : undefined,
        });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          clearUserToken();
          setRestoringSession(false);
          return;
        }
        if (!res.ok) {
          // Transient error — retry once without wiping the saved session
          if (attempt < 1) {
            setTimeout(() => tryRestore(attempt + 1), 800);
          } else {
            setRestoringSession(false);
          }
          return;
        }
        const data = await res.json();
        const resolvedToken = String(data.token || saved || '');
        if (resolvedToken && data.user) {
          saveUserToken(resolvedToken);
          setUserToken(resolvedToken);
          setCurrentUser(data.user);
          if (data.settings) setSettings(data.settings);
        }
        setRestoringSession(false);
      } catch {
        if (cancelled) return;
        if (attempt < 1) {
          setTimeout(() => tryRestore(attempt + 1), 800);
        } else {
          setRestoringSession(false);
        }
      }
    };

    tryRestore(0);
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUserLogin = async (userId: string, password: string) => {
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoginError(data.error || 'Sign-in failed.');
        return;
      }
      saveUserToken(data.token);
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
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoginError(data.error || 'Could not create account.');
        return;
      }
      saveUserToken(data.token);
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
    const tokenToRevoke = userToken || readSavedUserToken();
    if (tokenToRevoke) {
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {});
    }
    clearUserToken();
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

  if (restoringSession) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#F4F6F4] gap-3">
        <PremkoriLogoIcon size={48} />
        <p className="font-display text-sm font-semibold tracking-tight text-[#37423C]">PREMKORI</p>
      </div>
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

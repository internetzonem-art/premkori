import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Phone, User } from 'lucide-react';
import { LOGIN_BACKDROP_IMAGE, PREMKORI_LOGO_IMAGE } from '../types';
import { PremkoriLogoIcon } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginViewProps {
  allowSelfRegister: boolean;
  onLogin: (userId: string, password: string) => Promise<void>;
  onRegister: (payload: {
    userId: string;
    password: string;
    name: string;
    username: string;
    mobile: string;
  }) => Promise<void>;
  onOpenAdmin: () => void;
  error: string | null;
  loading: boolean;
}

export function LoginView({
  allowSelfRegister,
  onLogin,
  onRegister,
  onOpenAdmin,
  error,
  loading,
}: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [mobile, setMobile] = useState('');
  const [showPass, setShowPass] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!userId.trim() || !password) return;
    if (mode === 'register' && allowSelfRegister) {
      await onRegister({
        userId: userId.trim(),
        password,
        name: name.trim() || userId.trim(),
        username: username.trim().replace(/^@+/, '').toLowerCase() || userId.trim().toLowerCase(),
        mobile: mobile.trim(),
      });
    } else {
      await onLogin(userId.trim(), password);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F4] flex flex-col justify-between">
      {/* Main Split Grid */}
      <main className="flex-1 grid lg:grid-cols-12 items-stretch min-h-[calc(100vh-44px)]">
        {/* Left Calm Panel */}
        <section className="hidden lg:flex lg:col-span-7 relative overflow-hidden bg-[#183324]">
          <img
            src={LOGIN_BACKDROP_IMAGE}
            alt="Minimalist sunlit interior"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0D2116]/85 via-[#0D2116]/35 to-[#0D2116]/15" />

          <div className="relative z-10 flex flex-col justify-between p-12 xl:p-16 w-full">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <PremkoriLogoIcon size={40} />
                <span className="font-display text-2xl font-bold tracking-tight text-white">
                  PREMKORI
                </span>
              </div>
              <PWAInstallButton />
            </div>

            <div className="max-w-xl">
              <h1
                className="font-display text-4xl xl:text-5xl font-bold text-white leading-[1.1] tracking-tight mb-5"
                style={{ textWrap: 'balance' }}
              >
                Private 1-to-1 calls, voice notes, photos, and chat.
              </h1>
              <p className="text-base text-white/80 leading-relaxed max-w-md mb-8">
                Create your own account and connect strictly with people who know your @username.
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white/75">
                <span>1-to-1 Video &amp; Voice</span>
                <span aria-hidden="true">·</span>
                <span>Photo, Video &amp; Voice Chat</span>
                <span aria-hidden="true">·</span>
                <span>Username Search Only</span>
              </div>
            </div>
          </div>
        </section>

        {/* Right Sign-In / Create Account Column */}
        <section className="lg:col-span-5 flex flex-col justify-center items-center px-6 py-10 sm:px-10 bg-white lg:border-l border-[#E2E8E3]">
          <div className="w-full max-w-sm">
            {/* Logo Emblem Header */}
            <div className="flex flex-col items-center text-center mb-6">
              <div className="h-20 w-20 rounded-2xl overflow-hidden border border-[#E2E8E3] bg-white mb-4 flex items-center justify-center shadow-xs">
                <img
                  src={PREMKORI_LOGO_IMAGE}
                  alt="PREMKORI green chat bubble with video icon"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              </div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#111816]">
                PREMKORI
              </h2>
              <p className="text-sm text-[#56635C] mt-1">
                {mode === 'register'
                  ? 'Create your private ID to start chatting.'
                  : 'Sign in with your User ID and password.'}
              </p>
              <div className="mt-3 lg:hidden">
                <PWAInstallButton compact />
              </div>
            </div>

            {/* Segmented Switch: Sign In / Create Account */}
            {allowSelfRegister && (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF3EF] mb-5">
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-[#111816] shadow-xs'
                      : 'text-[#56635C] hover:text-[#111816]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-[#111816] shadow-xs'
                      : 'text-[#56635C] hover:text-[#111816]'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="auth-userid"
                  className="block text-xs font-medium text-[#37423C] mb-1.5"
                >
                  User ID
                </label>
                <div className="relative">
                  <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                  <input
                    id="auth-userid"
                    type="text"
                    autoComplete="username"
                    required
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    placeholder={mode === 'register' ? 'Choose a User ID (e.g. rahul01)' : 'Enter your User ID'}
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm text-[#111816] placeholder:text-[#8A968F] focus:outline-none focus:border-[#16A34A] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              {mode === 'register' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="auth-name" className="block text-xs font-medium text-[#37423C] mb-1.5">
                        Display Name
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                        className="w-full h-11 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm text-[#111816] placeholder:text-[#8A968F] focus:outline-none focus:border-[#16A34A] focus:bg-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="auth-username" className="block text-xs font-medium text-[#37423C] mb-1.5">
                        Username
                      </label>
                      <input
                        id="auth-username"
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value.replace(/^@+/, ''))}
                        placeholder="unique_id"
                        className="w-full h-11 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono text-[#111816] placeholder:text-[#8A968F] focus:outline-none focus:border-[#16A34A] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-mobile" className="block text-xs font-medium text-[#37423C] mb-1.5">
                      Mobile Number (optional)
                    </label>
                    <div className="relative">
                      <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                      <input
                        id="auth-mobile"
                        type="tel"
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono text-[#111816] placeholder:text-[#8A968F] focus:outline-none focus:border-[#16A34A] focus:bg-white"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-[#37423C] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                  <input
                    id="auth-password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    required
                    minLength={mode === 'register' ? 4 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'Create password (min 4 chars)' : 'Enter your password'}
                    className="w-full h-11 pl-10 pr-11 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm text-[#111816] placeholder:text-[#8A968F] focus:outline-none focus:border-[#16A34A] focus:bg-white transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((s) => !s)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center rounded-lg text-[#738079] hover:text-[#111816] transition-colors cursor-pointer"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B]"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !userId.trim() || !password}
                className="w-full h-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {loading
                  ? mode === 'register'
                    ? 'Creating account...'
                    : 'Signing in...'
                  : mode === 'register'
                    ? 'Create My PREMKORI ID'
                    : 'Sign In to PREMKORI'}
              </button>
            </form>
          </div>
        </section>
      </main>

      {/* Minimal footer: NO "Admin Login" label — just a tiny discreet lock mark visible only before login */}
      <footer className="h-[44px] px-5 bg-white border-t border-[#E2E8E3] flex items-center justify-between text-[11px] text-[#8A968F]">
        <span className="whitespace-nowrap">PREMKORI</span>
        <button
          type="button"
          onClick={onOpenAdmin}
          aria-label="Private access"
          className="h-6 px-2 rounded-md inline-flex items-center justify-center text-[#B5C0B9] hover:text-[#56635C] hover:bg-[#F4F6F4] transition-colors cursor-pointer"
        >
          <span className="text-[11px] leading-none tracking-wider">•</span>
        </button>
      </footer>
    </div>
  );
}

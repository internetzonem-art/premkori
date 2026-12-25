import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Mail, Shield, X } from 'lucide-react';

interface AdminAuthModalProps {
  onSuccess: (token: string) => void;
  onClose: () => void;
}

export function AdminAuthModal({ onSuccess, onClose }: AdminAuthModalProps) {
  const [checking, setChecking] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [usesEnvEmail, setUsesEnvEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setNeedsSetup(Boolean(data.needsSetup));
        setUsesEnvEmail(Boolean(data.usesEnvEmail));
      })
      .catch(() => {
        if (active) setError('Unable to reach server.');
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsSetup) {
      if (passcode.length < 6) {
        setError('Please choose at least 6 characters for your admin passcode.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('Passcodes do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const body = needsSetup ? { passcode } : { email: email.trim(), passcode };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Access denied.');
        return;
      }
      onSuccess(data.token);
    } catch {
      setError('Connection failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Admin access"
    >
      <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E2E8E3] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8E3]">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#16A34A]" />
            <h2 className="font-display text-base font-bold text-[#111816]">
              {needsSetup ? 'Set Admin Passcode' : 'Private Admin Access'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin dialog"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-[#56635C] hover:bg-[#EEF3EF] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {checking ? (
            <p className="text-sm text-[#56635C] text-center py-6">Checking access...</p>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <p className="text-xs text-[#56635C] leading-relaxed">
                {needsSetup
                  ? 'First-time setup: create a private admin passcode to lock the PREMKORI control panel. It is stored securely on the server.'
                  : 'Enter your private administrator credentials to open the control panel.'}
              </p>

              {!needsSetup && usesEnvEmail && (
                <div>
                  <label htmlFor="admin-email" className="block text-xs font-medium text-[#37423C] mb-1.5">
                    Admin Email
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                    <input
                      id="admin-email"
                      type="email"
                      required
                      autoComplete="off"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter private admin email"
                      className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm text-[#111816] focus:outline-none focus:border-[#16A34A] focus:bg-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="admin-passcode" className="block text-xs font-medium text-[#37423C] mb-1.5">
                  {needsSetup ? 'New Admin Passcode' : 'Admin Passcode'}
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                  <input
                    id="admin-passcode"
                    type={showPass ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder={needsSetup ? 'Minimum 6 characters' : 'Enter passcode'}
                    className="w-full h-10 pl-9 pr-10 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm text-[#111816] focus:outline-none focus:border-[#16A34A] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center text-[#738079] hover:text-[#111816] cursor-pointer"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {needsSetup && (
                <div>
                  <label htmlFor="admin-passcode-confirm" className="block text-xs font-medium text-[#37423C] mb-1.5">
                    Confirm Passcode
                  </label>
                  <input
                    id="admin-passcode-confirm"
                    type={showPass ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    placeholder="Re-enter passcode"
                    className="w-full h-10 px-3.5 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm text-[#111816] focus:outline-none focus:border-[#16A34A] focus:bg-white"
                  />
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 rounded-xl bg-[#111816] hover:bg-[#1E2B25] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {submitting
                  ? 'Verifying...'
                  : needsSetup
                    ? 'Save & Open Admin Panel'
                    : 'Unlock Admin Panel'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

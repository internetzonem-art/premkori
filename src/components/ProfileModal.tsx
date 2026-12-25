import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Check, Music, Phone, Play, Square, Trash2, Upload, User, X } from 'lucide-react';
import { PRESET_AVATARS, type AppSettings, type UserProfile } from '../types';
import {
  BUILTIN_RINGTONES,
  resolveEffectiveRingtone,
  startRingtoneLoop,
  type RingtoneHandle,
} from '../lib/ringtones';
import { Avatar } from './Avatar';

interface ProfileModalProps {
  token: string;
  user: UserProfile;
  settings: AppSettings;
  onSave: (updates: {
    name?: string;
    mobile?: string;
    username?: string;
    avatarUrl?: string;
    ringtone?: string;
  }) => Promise<void>;
  onClose: () => void;
}

export function ProfileModal({ token, user, settings, onSave, onClose }: ProfileModalProps) {
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username);
  const [mobile, setMobile] = useState(user.mobile || '');
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || '');
  const [ringtone, setRingtone] = useState(
    resolveEffectiveRingtone(user.ringtone, settings.defaultRingtone),
  );
  const [customRingtoneName, setCustomRingtoneName] = useState<string | null>(
    user.ringtone?.startsWith('custom:') ? 'Custom uploaded ringtone' : null,
  );
  const [uploadingTone, setUploadingTone] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const toneInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<RingtoneHandle | null>(null);

  useEffect(() => {
    return () => {
      previewRef.current?.stop();
    };
  }, []);

  const stopPreview = () => {
    previewRef.current?.stop();
    previewRef.current = null;
    setPreviewing(false);
  };

  const handleTogglePreview = () => {
    if (previewing) {
      stopPreview();
      return;
    }
    setPreviewing(true);
    previewRef.current = startRingtoneLoop(ringtone, token, () => {
      setError('Tap again or check browser sound settings to preview.');
      stopPreview();
    });
  };

  const handleRingtoneUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError('Ringtone file must be 8 MB or smaller.');
      return;
    }
    stopPreview();
    setUploadingTone(true);
    setError(null);
    try {
      const mime = file.type || 'audio/mpeg';
      const res = await fetch('/api/ringtones/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': mime,
          'X-Media-Mime': mime,
          'X-Media-Name': file.name,
        },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not upload ringtone.');
        return;
      }
      setRingtone(data.ringtoneId);
      setCustomRingtoneName(data.originalName || file.name);
    } finally {
      setUploadingTone(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        setAvatarUrl(compressed);
        setError(null);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    stopPreview();
    setError(null);
    setSavedNotice(false);
    setSaving(true);
    try {
      const payload: {
        name?: string;
        mobile?: string;
        username?: string;
        avatarUrl?: string;
        ringtone?: string;
      } = {};
      if (settings.allowNameChange) payload.name = name.trim();
      if (settings.allowMobileChange) payload.mobile = mobile.trim();
      payload.username = username.trim().replace(/^@+/, '').toLowerCase();
      if (settings.allowAvatarChange) payload.avatarUrl = avatarUrl;
      payload.ringtone = ringtone;
      await onSave(payload);
      setSavedNotice(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit profile"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8E3] shadow-xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E3]">
          <div>
            <h2 className="font-display text-lg font-bold text-[#111816]">Your Profile &amp; Sound</h2>
            <p className="text-xs text-[#56635C]">ID: {user.userId}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Close profile"
            className="h-9 w-9 rounded-lg flex items-center justify-center text-[#56635C] hover:text-[#111816] hover:bg-[#EEF3EF] transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
          {/* Avatar Editor */}
          <div className="flex flex-col items-center gap-3">
            <Avatar name={name || user.name} src={avatarUrl} size="xl" />
            {settings.allowAvatarChange ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4DDD6] bg-[#F8FAF8] hover:bg-[#EEF3EF] text-xs font-medium text-[#111816] transition-colors cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Upload DP</span>
                </button>
                {PRESET_AVATARS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setAvatarUrl(preset.url)}
                    title={`Use ${preset.label}`}
                    className={`h-8 w-8 rounded-full overflow-hidden border transition-all cursor-pointer ${
                      avatarUrl === preset.url
                        ? 'border-[#16A34A] ring-2 ring-[#16A34A]/30'
                        : 'border-[#D4DDD6] hover:border-[#16A34A]'
                    }`}
                  >
                    <img
                      src={preset.url}
                      alt={preset.label}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    aria-label="Remove profile photo"
                    className="h-8 w-8 rounded-lg flex items-center justify-center text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#738079]">Photo changes are locked by admin.</p>
            )}
          </div>

          {/* Display Name */}
          <div>
            <label htmlFor="profile-name" className="block text-xs font-medium text-[#37423C] mb-1.5">
              Display Name
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
              <input
                id="profile-name"
                type="text"
                value={name}
                disabled={!settings.allowNameChange}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                required
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] disabled:opacity-60 text-sm text-[#111816] focus:outline-none focus:border-[#16A34A] focus:bg-white transition-colors"
              />
            </div>
          </div>

          {/* Username */}
          <div>
            <label htmlFor="profile-username" className="block text-xs font-medium text-[#37423C] mb-1.5">
              Username
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[#738079] font-mono">@</span>
              <input
                id="profile-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/^@+/, ''))}
                maxLength={32}
                required
                className="w-full h-11 pl-8 pr-3.5 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm text-[#111816] font-mono focus:outline-none focus:border-[#16A34A] focus:bg-white transition-colors"
              />
            </div>
          </div>

          {/* Mobile Number */}
          <div>
            <label htmlFor="profile-mobile" className="block text-xs font-medium text-[#37423C] mb-1.5">
              Mobile Number
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
              <input
                id="profile-mobile"
                type="tel"
                value={mobile}
                disabled={!settings.allowMobileChange}
                onChange={(e) => setMobile(e.target.value)}
                maxLength={24}
                placeholder="+91 98765 43210"
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] disabled:opacity-60 text-sm text-[#111816] font-mono tabular-nums focus:outline-none focus:border-[#16A34A] focus:bg-white transition-colors"
              />
            </div>
          </div>

          {/* Ringtone Selector */}
          <div className="pt-2 border-t border-[#EEF2EE] space-y-2.5">
            <div className="flex items-center justify-between">
              <label htmlFor="profile-ringtone" className="flex items-center gap-1.5 text-xs font-semibold text-[#111816]">
                <Music className="h-3.5 w-3.5 text-[#16A34A]" />
                <span>Incoming Call Ringtone</span>
              </label>
              <button
                type="button"
                onClick={handleTogglePreview}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#16A34A] hover:underline cursor-pointer"
              >
                {previewing ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}
                <span>{previewing ? 'Stop' : 'Preview'}</span>
              </button>
            </div>
            <select
              id="profile-ringtone"
              value={ringtone}
              onChange={(e) => {
                stopPreview();
                setRingtone(e.target.value);
              }}
              className="w-full h-11 px-3.5 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm text-[#111816] focus:outline-none focus:border-[#16A34A] focus:bg-white"
            >
              {BUILTIN_RINGTONES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
              {ringtone.startsWith('custom:') && (
                <option value={ringtone}>{customRingtoneName || 'Custom Uploaded Ringtone'}</option>
              )}
            </select>
            <input
              ref={toneInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={handleRingtoneUpload}
            />
            <button
              type="button"
              disabled={uploadingTone}
              onClick={() => toneInputRef.current?.click()}
              className="w-full h-9 rounded-xl border border-dashed border-[#C7D3CA] hover:border-[#16A34A] bg-[#F8FAF8] hover:bg-[#F0FDF4] text-xs font-medium text-[#37423C] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{uploadingTone ? 'Uploading audio...' : 'Upload custom ringtone (MP3 / WAV / OGG)'}</span>
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B]">
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] px-3.5 py-2.5 text-xs text-[#166534] flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5" />
              <span>Profile and ringtone saved.</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                stopPreview();
                onClose();
              }}
              className="px-4 py-2.5 rounded-xl text-sm font-medium text-[#56635C] hover:text-[#111816] hover:bg-[#EEF3EF] transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

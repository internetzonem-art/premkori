import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  Ban,
  Check,
  CloudUpload,
  Copy,
  Edit3,
  Eye,
  Film,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Music,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  ActivityEntry,
  AdminChatMessage,
  AdminConversationSummary,
  AdminDashboardStats,
  AppSettings,
  CallLog,
  UserProfile,
} from '../types';
import {
  eventLabel,
  formatClockTime,
  formatDuration,
  formatLastSeen,
  formatShortDateTime,
} from '../lib/format';
import {
  auth,
  signInAdminWithGoogle,
  signOutAdminFirebase,
  syncSnapshotToFirestore,
} from '../lib/firebase';
import {
  BUILTIN_RINGTONES,
  DEFAULT_RINGTONE_ID,
  startRingtoneLoop,
  type RingtoneHandle,
} from '../lib/ringtones';
import { PremkoriLogoIcon } from './BrandMark';
import { Avatar } from './Avatar';
import { SecureMedia } from './SecureMedia';

interface AdminPanelProps {
  token: string;
  onExit: () => void;
}

type AdminSection = 'overview' | 'users' | 'chats' | 'media' | 'deleted' | 'calls' | 'activity' | 'settings';

export function AdminPanel({ token, onExit }: AdminPanelProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<AdminDashboardStats>({
    totalUsers: 0,
    onlineUsers: 0,
    activeUsers: 0,
    totalMessages: 0,
    deletedMessages: 0,
    totalCalls: 0,
    videoCalls: 0,
    voiceCalls: 0,
  });
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [conversations, setConversations] = useState<AdminConversationSummary[]>([]);
  const [messages, setMessages] = useState<AdminChatMessage[]>([]);
  const [deletedMessages, setDeletedMessages] = useState<AdminChatMessage[]>([]);
  const [mediaGallery, setMediaGallery] = useState<AdminChatMessage[]>([]);
  const [mediaFilter, setMediaFilter] = useState<'all' | 'image' | 'video' | 'audio'>('all');
  const [calls, setCalls] = useState<CallLog[]>([]);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    allowSelfRegister: true,
    allowNameChange: true,
    allowMobileChange: true,
    allowMessageDelete: true,
    allowAvatarChange: true,
    defaultRingtone: DEFAULT_RINGTONE_ID,
  });

  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [activityFilter, setActivityFilter] = useState('all');
  const [activitySearch, setActivitySearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [previewingTone, setPreviewingTone] = useState(false);
  const [uploadingTone, setUploadingTone] = useState(false);
  const [customToneName, setCustomToneName] = useState<string | null>(null);
  const adminToneInputRef = useRef<HTMLInputElement | null>(null);
  const adminPreviewRef = useRef<RingtoneHandle | null>(null);

  // Create User Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [newUserId, setNewUserId] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newName, setNewName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newMobile, setNewMobile] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [createdCreds, setCreatedCreds] = useState<{ userId: string; password: string } | null>(null);

  // Edit User Modal State
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editPassword, setEditPassword] = useState('');

  // Admin Password & Cloud Sync
  const [newAdminPass, setNewAdminPass] = useState('');
  const [cloudUserActive, setCloudUserActive] = useState(Boolean(auth.currentUser));
  const [syncingCloud, setSyncingCloud] = useState(false);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    }),
    [token],
  );

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const loadOverview = useCallback(async () => {
    const res = await fetch('/api/admin/overview', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      onExit();
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setStats(data.stats);
      setUsers(data.users || []);
      setConversations(data.conversations || []);
      setMessages(data.messages || []);
      setDeletedMessages(data.deletedMessages || []);
      setMediaGallery(data.mediaGallery || []);
      setCalls(data.calls || []);
      setActivities(data.activities || []);
      if (data.settings) setSettings(data.settings);
    }
    setLoading(false);
  }, [token, onExit]);

  useEffect(() => {
    loadOverview();
    return () => {
      adminPreviewRef.current?.stop();
    };
  }, [loadOverview]);

  // Real-time WebSocket updates for Admin Panel
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
    };
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'presence:update') {
          setUsers((prev) =>
            prev.map((u) =>
              u.userId === data.userId
                ? { ...u, isOnline: Boolean(data.isOnline), lastSeen: String(data.lastSeen || u.lastSeen) }
                : u,
            ),
          );
          setStats((prev) => ({
            ...prev,
            onlineUsers: Math.max(0, prev.onlineUsers + (data.isOnline ? 1 : -1)),
          }));
        } else if (data.type === 'admin:activity' && data.activity) {
          setActivities((prev) => [data.activity as ActivityEntry, ...prev].slice(0, 300));
        } else if (data.type === 'admin:message_new' && data.message) {
          const msg = data.message as AdminChatMessage;
          setMessages((prev) => (prev.some((m) => m.messageId === msg.messageId) ? prev : [...prev, msg]));
          if (msg.originalMediaId && msg.originalMediaType && msg.originalMediaType !== 'text') {
            setMediaGallery((prev) => (prev.some((m) => m.messageId === msg.messageId) ? prev : [msg, ...prev]));
          }
          setStats((prev) => ({ ...prev, totalMessages: prev.totalMessages + 1 }));
          loadOverview();
        } else if (data.type === 'admin:message_edited' && data.message) {
          const msg = data.message as AdminChatMessage;
          setMessages((prev) => prev.map((m) => (m.messageId === msg.messageId ? msg : m)));
        } else if (data.type === 'admin:message_deleted' && data.message) {
          const msg = data.message as AdminChatMessage;
          setMessages((prev) => prev.map((m) => (m.messageId === msg.messageId ? msg : m)));
          setDeletedMessages((prev) =>
            prev.some((m) => m.messageId === msg.messageId) ? prev : [msg, ...prev],
          );
          setStats((prev) => ({ ...prev, deletedMessages: prev.deletedMessages + 1 }));
        } else if (data.type === 'admin:call_updated' && data.call) {
          const incoming = data.call as CallLog;
          setCalls((prev) => {
            const exists = prev.some((c) => c.callId === incoming.callId);
            if (exists) return prev.map((c) => (c.callId === incoming.callId ? incoming : c));
            return [incoming, ...prev];
          });
        } else if (data.type === 'user:updated' && data.user) {
          const updated = data.user as UserProfile;
          setUsers((prev) => prev.map((u) => (u.userId === updated.userId ? updated : u)));
        }
      } catch {
        // ignore malformed packet
      }
    };
    return () => ws.close();
  }, [token, loadOverview]);

  const userMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of users) map.set(u.userId, u);
    return map;
  }, [users]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        userId: newUserId.trim(),
        password: newPassword,
        name: newName.trim() || newUserId.trim(),
        username: newUsername.trim() || newUserId.trim(),
        mobile: newMobile.trim(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFormError(data.error || 'Could not create user.');
      return;
    }
    setCreatedCreds({ userId: newUserId.trim(), password: newPassword });
    setNewUserId('');
    setNewPassword('');
    setNewName('');
    setNewUsername('');
    setNewMobile('');
    await loadOverview();
    flash('User account created.');
  };

  const openEditUser = (u: UserProfile) => {
    setEditingUser(u);
    setEditName(u.name);
    setEditUsername(u.username);
    setEditMobile(u.mobile || '');
    setEditPassword('');
    setFormError(null);
  };

  const handleUpdateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setFormError(null);
    const res = await fetch(`/api/admin/users/${encodeURIComponent(editingUser.userId)}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({
        name: editName.trim(),
        username: editUsername.trim(),
        mobile: editMobile.trim(),
        newPassword: editPassword || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFormError(data.error || 'Could not update user.');
      return;
    }
    setEditingUser(null);
    await loadOverview();
    flash(`Updated ${editingUser.userId}.`);
  };

  const handleToggleUserStatus = async (u: UserProfile) => {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(u.userId)}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    if (res.ok) {
      await loadOverview();
      flash(u.isActive ? `Suspended ${u.userId}.` : `Activated ${u.userId}.`);
    }
  };

  const handleDeleteUser = async (u: UserProfile) => {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(u.userId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      await loadOverview();
      flash(`Deleted ${u.userId}.`);
    }
  };

  const handleToggleSetting = async (key: keyof AppSettings) => {
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ [key]: next[key] }),
    });
    if (res.ok) {
      flash('User control policy updated.');
    }
  };

  const handleSetDefaultRingtone = async (toneId: string) => {
    adminPreviewRef.current?.stop();
    setPreviewingTone(false);
    setSettings((prev) => ({ ...prev, defaultRingtone: toneId }));
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ defaultRingtone: toneId }),
    });
    if (res.ok) {
      flash('Default app ringtone updated.');
    } else {
      flash('Could not save ringtone setting.');
    }
  };

  const handleAdminRingtoneUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      flash('Ringtone must be 8 MB or smaller.');
      return;
    }
    setUploadingTone(true);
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
        flash(data.error || 'Could not upload ringtone.');
        return;
      }
      setCustomToneName(data.originalName || file.name);
      await handleSetDefaultRingtone(data.ringtoneId);
    } finally {
      setUploadingTone(false);
    }
  };

  const toggleAdminTonePreview = () => {
    if (previewingTone) {
      adminPreviewRef.current?.stop();
      adminPreviewRef.current = null;
      setPreviewingTone(false);
      return;
    }
    setPreviewingTone(true);
    adminPreviewRef.current = startRingtoneLoop(
      settings.defaultRingtone || DEFAULT_RINGTONE_ID,
      token,
      () => {
        setPreviewingTone(false);
        flash('Browser blocked preview audio — click again.');
      },
    );
  };

  const handleChangeAdminPass = async (e: FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/change-password', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ passcode: newAdminPass }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      flash(data.error || 'Failed to update passcode.');
      return;
    }
    setNewAdminPass('');
    flash('Admin passcode updated.');
  };

  const handleCloudConnect = async () => {
    try {
      await signInAdminWithGoogle();
      setCloudUserActive(true);
      flash('Cloud backup account connected.');
    } catch {
      flash('Cloud sign-in cancelled.');
    }
  };

  const handleCloudSync = async () => {
    setSyncingCloud(true);
    try {
      const result = await syncSnapshotToFirestore({
        users,
        messages,
        calls,
        activities,
        settings,
      });
      flash(`Synced ${result.syncedCount} records to cloud backup.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Cloud sync denied.');
    } finally {
      setSyncingCloud(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.userId.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.mobile || '').toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  const filteredActivities = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return activities.filter((a) => {
      if (activityFilter !== 'all' && a.eventType !== activityFilter) return false;
      if (!q) return true;
      return (
        a.actorId.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.eventType.toLowerCase().includes(q)
      );
    });
  }, [activities, activityFilter, activitySearch]);

  const activeConvMessages = useMemo(() => {
    if (!selectedConvId) return [];
    return messages.filter((m) => m.conversationId === selectedConvId);
  }, [messages, selectedConvId]);

  const filteredMedia = useMemo(() => {
    if (mediaFilter === 'all') return mediaGallery;
    return mediaGallery.filter((m) => m.originalMediaType === mediaFilter);
  }, [mediaGallery, mediaFilter]);

  const navItems: { id: AdminSection; label: string; icon: typeof LayoutDashboard; count?: number }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Users & IDs', icon: Users, count: users.length },
    { id: 'chats', label: 'All Chats', icon: MessageSquare, count: conversations.length },
    { id: 'media', label: 'Media Gallery', icon: Film, count: mediaGallery.length },
    { id: 'deleted', label: 'Deleted Vault', icon: Trash2, count: stats.deletedMessages },
    { id: 'calls', label: 'Call Logs', icon: Phone, count: calls.length },
    { id: 'activity', label: 'Activity Log', icon: Activity },
    { id: 'settings', label: 'Controls', icon: Settings },
  ];

  const copyCredentials = async (uid: string, pw: string) => {
    try {
      await navigator.clipboard.writeText(`PREMKORI Login\nUser ID: ${uid}\nPassword: ${pw}`);
      flash('Login details copied to clipboard.');
    } catch {
      flash('Copy manually from the box above.');
    }
  };

  const handleAdminLogout = async () => {
    await fetch('/api/admin/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    if (auth.currentUser) {
      await signOutAdminFirebase().catch(() => {});
    }
    onExit();
  };

  return (
    <div className="min-h-screen flex bg-[#F4F6F4] text-[#111816]">
      {/* Left Admin Sidebar */}
      <aside className="hidden md:flex w-[250px] shrink-0 flex-col bg-white border-r border-[#E2E8E3]">
        <div className="h-16 px-5 border-b border-[#E2E8E3] flex items-center gap-2.5">
          <PremkoriLogoIcon size={30} />
          <div className="min-w-0">
            <p className="font-display text-base font-bold leading-tight tracking-tight">
              PREMKORI
            </p>
            <p className="text-[11px] text-[#56635C]">Admin Console</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full h-10 px-3 rounded-xl flex items-center justify-between text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#E9F5EC] text-[#15803D]'
                    : 'text-[#56635C] hover:text-[#111816] hover:bg-[#F5F8F5]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      item.id === 'deleted' && item.count > 0 ? 'text-[#DC2626] font-semibold' : 'text-[#738079]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E2E8E3]">
          <button
            type="button"
            onClick={handleAdminLogout}
            className="w-full h-10 px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium text-[#56635C] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Lock &amp; Exit</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 px-4 sm:px-6 bg-white border-b border-[#E2E8E3] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Shield className="h-4 w-4 text-[#16A34A] shrink-0 md:hidden" />
            <h1 className="font-display text-lg font-bold text-[#111816] truncate">
              {navItems.find((n) => n.id === section)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadOverview}
              title="Refresh data"
              aria-label="Refresh data"
              className="h-9 w-9 rounded-xl border border-[#E2E8E3] flex items-center justify-center text-[#56635C] hover:text-[#111816] hover:bg-[#F5F8F5] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateOpen(true);
                setCreatedCreds(null);
                setFormError(null);
              }}
              className="h-9 px-3.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Create User</span>
            </button>
            <button
              type="button"
              onClick={handleAdminLogout}
              className="md:hidden h-9 px-3 rounded-xl border border-[#E2E8E3] text-xs font-medium text-[#56635C] cursor-pointer"
            >
              Exit
            </button>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="md:hidden overflow-x-auto bg-white border-b border-[#E2E8E3] px-3 py-2 flex items-center gap-1.5 shrink-0">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                section === item.id ? 'bg-[#E9F5EC] text-[#15803D]' : 'text-[#56635C]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Scrollable Body */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {notice && (
            <div className="mb-5 rounded-xl bg-[#111816] text-white text-xs font-medium px-4 py-2.5 flex items-center justify-between">
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice(null)} className="text-white/70 hover:text-white cursor-pointer">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-white border border-[#E2E8E3] animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              {/* OVERVIEW */}
              {section === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-[#E2E8E3] rounded-2xl p-5">
                      <p className="text-xs text-[#56635C] font-medium">Total Users</p>
                      <p className="font-display text-3xl font-bold text-[#111816] tabular-nums mt-2">
                        {stats.totalUsers}
                      </p>
                      <p className="text-xs text-[#16A34A] mt-1 tabular-nums">
                        {stats.onlineUsers} online now
                      </p>
                    </div>
                    <div className="bg-white border border-[#E2E8E3] rounded-2xl p-5">
                      <p className="text-xs text-[#56635C] font-medium">Messages</p>
                      <p className="font-display text-3xl font-bold text-[#111816] tabular-nums mt-2">
                        {stats.totalMessages}
                      </p>
                      <p className="text-xs text-[#56635C] mt-1 tabular-nums">
                        {conversations.length} conversations
                      </p>
                    </div>
                    <div className="bg-white border border-[#E2E8E3] rounded-2xl p-5">
                      <p className="text-xs text-[#56635C] font-medium">Deleted Caught</p>
                      <p className="font-display text-3xl font-bold text-[#DC2626] tabular-nums mt-2">
                        {stats.deletedMessages}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSection('deleted')}
                        className="text-xs text-[#DC2626] hover:underline mt-1 cursor-pointer"
                      >
                        Inspect originals
                      </button>
                    </div>
                    <div className="bg-white border border-[#E2E8E3] rounded-2xl p-5">
                      <p className="text-xs text-[#56635C] font-medium">Total Calls</p>
                      <p className="font-display text-3xl font-bold text-[#111816] tabular-nums mt-2">
                        {stats.totalCalls}
                      </p>
                      <p className="text-xs text-[#56635C] mt-1 tabular-nums">
                        {stats.videoCalls} video · {stats.voiceCalls} voice
                      </p>
                    </div>
                  </div>

                  {/* Quick Summary Split */}
                  <div className="grid lg:grid-cols-2 gap-5">
                    <div className="bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden">
                      <div className="px-5 py-4 border-b border-[#E2E8E3] flex items-center justify-between">
                        <h2 className="font-display text-sm font-bold">Recent Deleted Messages</h2>
                        <button
                          type="button"
                          onClick={() => setSection('deleted')}
                          className="text-xs font-medium text-[#16A34A] hover:underline cursor-pointer"
                        >
                          View all
                        </button>
                      </div>
                      <div className="divide-y divide-[#F0F4F0]">
                        {deletedMessages.slice(0, 5).length === 0 ? (
                          <p className="p-6 text-sm text-[#738079] text-center">
                            No deleted messages yet. Original text appears here whenever a user deletes a message.
                          </p>
                        ) : (
                          deletedMessages.slice(0, 5).map((m) => (
                            <div key={m.messageId} className="px-5 py-3.5">
                              <div className="flex items-center justify-between gap-2 text-xs text-[#56635C]">
                                <span>
                                  <strong className="text-[#111816]">{m.senderId}</strong> → {m.receiverId}
                                </span>
                                <span className="font-mono tabular-nums">
                                  {formatShortDateTime(m.deletedAt || m.sentAt)}
                                </span>
                              </div>
                              <p className="text-sm text-[#991B1B] mt-1 break-words">{m.originalText}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden">
                      <div className="px-5 py-4 border-b border-[#E2E8E3] flex items-center justify-between">
                        <h2 className="font-display text-sm font-bold">Live Activity Feed</h2>
                        <button
                          type="button"
                          onClick={() => setSection('activity')}
                          className="text-xs font-medium text-[#16A34A] hover:underline cursor-pointer"
                        >
                          View all
                        </button>
                      </div>
                      <div className="divide-y divide-[#F0F4F0]">
                        {activities.slice(0, 6).length === 0 ? (
                          <p className="p-6 text-sm text-[#738079] text-center">
                            Activity will appear here as users sign in, edit profiles, chat, or call.
                          </p>
                        ) : (
                          activities.slice(0, 6).map((a) => (
                            <div key={a.activityId} className="px-5 py-3 flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#111816]">
                                  {eventLabel(a.eventType)} · <span className="font-mono text-[#56635C]">{a.actorId}</span>
                                </p>
                                <p className="text-xs text-[#56635C] mt-0.5 break-words">{a.summary}</p>
                              </div>
                              <span className="text-[11px] font-mono tabular-nums text-[#738079] shrink-0">
                                {formatClockTime(a.createdAt)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* USERS & CREDENTIALS */}
              {section === 'users' && (
                <div className="bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden">
                  <div className="p-4 border-b border-[#E2E8E3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative max-w-xs w-full">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search user ID, name, mobile..."
                        className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F4F6F4] text-sm focus:outline-none focus:bg-white border border-transparent focus:border-[#16A34A]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCreateOpen(true);
                        setCreatedCreds(null);
                        setFormError(null);
                      }}
                      className="h-9 px-3.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4" />
                      <span>New User ID &amp; Password</span>
                    </button>
                  </div>

                  {filteredUsers.length === 0 ? (
                    <div className="p-12 text-center">
                      <Users className="h-8 w-8 text-[#9AA69E] mx-auto mb-3" />
                      <p className="text-sm font-semibold text-[#111816]">No user accounts yet</p>
                      <p className="text-xs text-[#56635C] mt-1 mb-4">
                        Create your first User ID and Password so users can sign into PREMKORI.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setCreateOpen(true);
                          setCreatedCreds(null);
                        }}
                        className="px-4 py-2 rounded-xl bg-[#16A34A] text-white text-xs font-semibold cursor-pointer"
                      >
                        Create First User
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#E2E8E3] bg-[#F8FAF8] text-xs font-semibold text-[#56635C]">
                            <th className="py-3 px-4">User</th>
                            <th className="py-3 px-4">Login ID</th>
                            <th className="py-3 px-4">Mobile</th>
                            <th className="py-3 px-4">Presence</th>
                            <th className="py-3 px-4">Status</th>
                            <th className="py-3 px-4 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0F4F0] text-sm">
                          {filteredUsers.map((u) => (
                            <tr key={u.userId} className="hover:bg-[#F8FAF8]">
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2.5">
                                  <Avatar name={u.name} src={u.avatarUrl} size="sm" showOnline isOnline={u.isOnline} />
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[#111816] truncate">{u.name}</p>
                                    <p className="text-xs text-[#738079] font-mono">@{u.username}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono text-xs text-[#111816]">{u.userId}</td>
                              <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#56635C]">
                                {u.mobile || '—'}
                              </td>
                              <td className="py-3 px-4 text-xs text-[#56635C]">
                                {u.isOnline ? (
                                  <span className="text-[#16A34A] font-medium">Online</span>
                                ) : (
                                  formatLastSeen(u.lastSeen, false)
                                )}
                              </td>
                              <td className="py-3 px-4 text-xs font-medium">
                                {u.isActive ? (
                                  <span className="text-[#15803D]">Active</span>
                                ) : (
                                  <span className="text-[#DC2626]">Suspended</span>
                                )}
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditUser(u)}
                                    title="Edit details or reset password"
                                    className="h-8 w-8 rounded-lg flex items-center justify-center text-[#56635C] hover:text-[#111816] hover:bg-[#EEF3EF] cursor-pointer"
                                  >
                                    <Edit3 className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleUserStatus(u)}
                                    title={u.isActive ? 'Suspend account' : 'Activate account'}
                                    className="h-8 w-8 rounded-lg flex items-center justify-center text-[#56635C] hover:text-[#D97706] hover:bg-[#FEF3C7] cursor-pointer"
                                  >
                                    <Ban className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteUser(u)}
                                    title="Delete account"
                                    className="h-8 w-8 rounded-lg flex items-center justify-center text-[#56635C] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ALL CHATS INSPECTOR */}
              {section === 'chats' && (
                <div className="grid lg:grid-cols-12 gap-5 min-h-[560px]">
                  <div className="lg:col-span-4 bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden flex flex-col">
                    <div className="px-4 py-3.5 border-b border-[#E2E8E3]">
                      <h2 className="font-display text-sm font-bold">Conversations</h2>
                    </div>
                    <div className="flex-1 overflow-y-auto divide-y divide-[#F0F4F0]">
                      {conversations.length === 0 ? (
                        <p className="p-6 text-sm text-[#738079] text-center">No chats recorded yet.</p>
                      ) : (
                        conversations.map((conv) => {
                          const [a, b] = conv.participantIds;
                          const nameA = userMap.get(a)?.name || a;
                          const nameB = userMap.get(b)?.name || b;
                          const selected = selectedConvId === conv.conversationId;
                          return (
                            <button
                              key={conv.conversationId}
                              type="button"
                              onClick={() => setSelectedConvId(conv.conversationId)}
                              className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                                selected ? 'bg-[#E9F5EC]' : 'hover:bg-[#F8FAF8]'
                              }`}
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-sm font-semibold text-[#111816] truncate">
                                  {nameA} &amp; {nameB}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums text-[#738079]">
                                  {formatClockTime(conv.lastMessageAt)}
                                </span>
                              </div>
                              <p className="text-xs text-[#56635C] truncate mt-0.5">
                                {conv.lastMessageIsDeleted ? `[Deleted] ${conv.lastMessageText}` : conv.lastMessageText}
                              </p>
                              <p className="text-[11px] text-[#738079] mt-1 font-mono tabular-nums">
                                {conv.totalMessages} msgs
                                {conv.deletedCount > 0 ? (
                                  <span className="text-[#DC2626]"> · {conv.deletedCount} deleted</span>
                                ) : null}
                              </p>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-8 bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden flex flex-col">
                    <div className="px-5 py-3.5 border-b border-[#E2E8E3] flex items-center justify-between">
                      <h2 className="font-display text-sm font-bold flex items-center gap-2">
                        <Eye className="h-4 w-4 text-[#16A34A]" />
                        <span>Conversation Inspector (Includes Deleted)</span>
                      </h2>
                    </div>
                    <div className="flex-1 overflow-y-auto p-5 space-y-3 chat-canvas-pattern max-h-[560px]">
                      {!selectedConvId ? (
                        <p className="text-sm text-[#56635C] text-center py-20">
                          Select a conversation on the left to read all messages, including deleted originals.
                        </p>
                      ) : activeConvMessages.length === 0 ? (
                        <p className="text-sm text-[#56635C] text-center py-20">No messages in this thread.</p>
                      ) : (
                        activeConvMessages.map((m) => (
                          <div
                            key={m.messageId}
                            className={`rounded-2xl p-3.5 border ${
                              m.isDeleted
                                ? 'bg-[#FEF2F2] border-[#FECACA]'
                                : 'bg-white border-[#E2E8E3]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs text-[#56635C] mb-1">
                              <span>
                                <strong className="text-[#111816]">{userMap.get(m.senderId)?.name || m.senderId}</strong>{' '}
                                <span className="font-mono">({m.senderId})</span> → {m.receiverId}
                              </span>
                              <span className="font-mono tabular-nums">{formatShortDateTime(m.sentAt)}</span>
                            </div>
                            {m.originalMediaId && m.originalMediaType && m.originalMediaType !== 'text' && (
                              <div className="mb-2">
                                <SecureMedia
                                  token={token}
                                  mediaId={m.originalMediaId}
                                  mediaType={m.originalMediaType}
                                  mediaName={m.originalMediaName}
                                  durationSec={m.mediaDurationSec}
                                  allowDownload
                                />
                              </div>
                            )}
                            {m.originalText && (
                              <p className="text-sm text-[#111816] whitespace-pre-wrap break-words">
                                {m.originalText}
                              </p>
                            )}
                            {m.editHistory && m.editHistory.length > 0 && (
                              <div className="mt-2 pt-2 border-t border-[#EEF2EE] space-y-1">
                                <p className="text-[10.5px] font-semibold text-[#56635C]">
                                  Edit history ({m.editHistory.length})
                                </p>
                                {m.editHistory.map((h, idx) => (
                                  <p key={idx} className="text-[11px] text-[#738079] break-words">
                                    Earlier ({formatClockTime(h.editedAt)}): {h.text}
                                  </p>
                                ))}
                              </div>
                            )}
                            {m.isDeleted && (
                              <p className="text-[11px] font-medium text-[#DC2626] mt-1.5">
                                Deleted by {m.deletedBy || m.senderId} at {formatShortDateTime(m.deletedAt)}
                              </p>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* DELETED MESSAGES VAULT */}
              {section === 'deleted' && (
                <div className="bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#E2E8E3]">
                    <h2 className="font-display text-sm font-bold text-[#111816]">
                      Deleted Messages Archive
                    </h2>
                    <p className="text-xs text-[#56635C] mt-0.5">
                      Every message deleted by users stays visible here for the administrator.
                    </p>
                  </div>
                  {deletedMessages.length === 0 ? (
                    <div className="p-12 text-center text-sm text-[#738079]">
                      No deleted messages recorded yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F0F4F0]">
                      {deletedMessages.map((m) => (
                        <div key={m.messageId} className="p-5 hover:bg-[#FFF9F9] transition-colors">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#56635C]">
                            <span>
                              From <strong className="text-[#111816]">{m.senderId}</strong> to{' '}
                              <strong className="text-[#111816]">{m.receiverId}</strong>
                            </span>
                            <span className="font-mono tabular-nums">
                              Sent {formatShortDateTime(m.sentAt)} · Deleted {formatShortDateTime(m.deletedAt)}
                            </span>
                          </div>
                          {m.originalMediaId && m.originalMediaType && m.originalMediaType !== 'text' && (
                            <div className="mt-2">
                              <SecureMedia
                                token={token}
                                mediaId={m.originalMediaId}
                                mediaType={m.originalMediaType}
                                mediaName={m.originalMediaName}
                                durationSec={m.mediaDurationSec}
                                allowDownload
                              />
                            </div>
                          )}
                          {m.originalText && (
                            <p className="text-sm text-[#991B1B] mt-2 whitespace-pre-wrap break-words font-medium">
                              {m.originalText}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* MEDIA GALLERY (All Photos, Videos & Voice Notes) */}
              {section === 'media' && (
                <div className="bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#E2E8E3] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-sm font-bold text-[#111816]">
                        Shared Photos, Videos &amp; Voice Notes
                      </h2>
                      <p className="text-xs text-[#56635C] mt-0.5">
                        Includes deleted media preserved for admin review.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'image', label: 'Photos' },
                          { id: 'video', label: 'Videos' },
                          { id: 'audio', label: 'Voice' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setMediaFilter(tab.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                            mediaFilter === tab.id
                              ? 'bg-[#E9F5EC] text-[#15803D]'
                              : 'text-[#56635C] hover:bg-[#F4F6F4]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {filteredMedia.length === 0 ? (
                    <div className="p-12 text-center text-sm text-[#738079]">
                      No shared media found for this filter yet.
                    </div>
                  ) : (
                    <div className="p-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {filteredMedia.map((m) => (
                        <div
                          key={m.messageId}
                          className={`rounded-2xl border p-3.5 space-y-2.5 ${
                            m.isDeleted ? 'bg-[#FEF2F2] border-[#FECACA]' : 'bg-[#F9FBF9] border-[#E2E8E3]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#56635C]">
                            <span className="truncate font-mono">
                              <strong className="text-[#111816]">{m.senderId}</strong> → {m.receiverId}
                            </span>
                            <span className="shrink-0 font-mono tabular-nums">{formatShortDateTime(m.sentAt)}</span>
                          </div>
                          {m.originalMediaId && m.originalMediaType && m.originalMediaType !== 'text' && (
                            <SecureMedia
                              token={token}
                              mediaId={m.originalMediaId}
                              mediaType={m.originalMediaType}
                              mediaName={m.originalMediaName}
                              durationSec={m.mediaDurationSec}
                              allowDownload
                            />
                          )}
                          {m.originalText && (
                            <p className="text-xs text-[#111816] break-words">{m.originalText}</p>
                          )}
                          {m.isDeleted && (
                            <p className="text-[10.5px] font-semibold text-[#DC2626]">
                              Deleted by {m.deletedBy || m.senderId}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* CALL LOGS */}
              {section === 'calls' && (
                <div className="bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden">
                  {calls.length === 0 ? (
                    <div className="p-12 text-center text-sm text-[#738079]">
                      No voice or video calls logged yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#E2E8E3] bg-[#F8FAF8] text-xs font-semibold text-[#56635C]">
                            <th className="py-3 px-4">Type</th>
                            <th className="py-3 px-4">Caller</th>
                            <th className="py-3 px-4">Receiver</th>
                            <th className="py-3 px-4">Outcome</th>
                            <th className="py-3 px-4">Duration</th>
                            <th className="py-3 px-4 text-right">Started</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0F4F0] text-sm">
                          {calls.map((c) => (
                            <tr key={c.callId} className="hover:bg-[#F8FAF8]">
                              <td className="py-3 px-4">
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111816]">
                                  {c.callType === 'video' ? (
                                    <Video className="h-3.5 w-3.5 text-[#16A34A]" />
                                  ) : (
                                    <Phone className="h-3.5 w-3.5 text-[#16A34A]" />
                                  )}
                                  {c.callType === 'video' ? 'Video' : 'Voice'}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono text-xs">{c.callerId}</td>
                              <td className="py-3 px-4 font-mono text-xs">{c.calleeId}</td>
                              <td className="py-3 px-4 text-xs capitalize">
                                <span
                                  className={
                                    c.status === 'missed' || c.status === 'rejected'
                                      ? 'text-[#DC2626] font-medium'
                                      : 'text-[#15803D] font-medium'
                                  }
                                >
                                  {c.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#56635C]">
                                {formatDuration(c.durationSec)}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#738079] text-right whitespace-nowrap">
                                {formatShortDateTime(c.startedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ACTIVITY TRACKER */}
              {section === 'activity' && (
                <div className="bg-white border border-[#E2E8E3] rounded-2xl overflow-hidden">
                  <div className="p-4 border-b border-[#E2E8E3] flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
                        <input
                          type="text"
                          value={activitySearch}
                          onChange={(e) => setActivitySearch(e.target.value)}
                          placeholder="Filter by user ID or text"
                          className="h-9 pl-9 pr-3 rounded-xl bg-[#F4F6F4] text-sm focus:outline-none focus:bg-white border border-transparent focus:border-[#16A34A]"
                        />
                      </div>
                      <select
                        value={activityFilter}
                        onChange={(e) => setActivityFilter(e.target.value)}
                        className="h-9 px-3 rounded-xl bg-[#F4F6F4] text-xs font-medium text-[#111816] focus:outline-none border border-transparent focus:border-[#16A34A]"
                      >
                        <option value="all">All events</option>
                        <option value="login">Sign-ins</option>
                        <option value="login_failed">Failed logins</option>
                        <option value="profile_updated">Profile changes</option>
                        <option value="message_sent">Messages sent</option>
                        <option value="message_deleted">Messages deleted</option>
                        <option value="call_started">Calls started</option>
                        <option value="call_ended">Calls ended</option>
                        <option value="call_missed">Missed calls</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch('/api/admin/activities', {
                          method: 'DELETE',
                          headers: { Authorization: `Bearer ${token}` },
                        });
                        setActivities([]);
                        flash('Activity log cleared.');
                      }}
                      className="text-xs font-medium text-[#DC2626] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Clear log
                    </button>
                  </div>

                  {filteredActivities.length === 0 ? (
                    <div className="p-12 text-center text-sm text-[#738079]">
                      No matching activity entries.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F0F4F0]">
                      {filteredActivities.map((a) => (
                        <div key={a.activityId} className="px-5 py-3.5 flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#111816]">
                              <span
                                className={
                                  a.eventType === 'message_deleted' || a.eventType === 'login_failed'
                                    ? 'text-[#DC2626]'
                                    : a.eventType === 'call_missed'
                                      ? 'text-[#D97706]'
                                      : 'text-[#15803D]'
                                }
                              >
                                {eventLabel(a.eventType)}
                              </span>
                              <span className="text-[#9AA69E] mx-1.5">·</span>
                              <span className="font-mono text-[#56635C]">{a.actorId}</span>
                            </p>
                            <p className="text-sm text-[#37423C] mt-0.5 break-words">{a.summary}</p>
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-[#738079] shrink-0">
                            {formatShortDateTime(a.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* CUSTOM ADMIN CONTROLS & CLOUD SYNC */}
              {section === 'settings' && (
                <div className="grid lg:grid-cols-2 gap-6">
                  {/* Policy Switches */}
                  <div className="bg-white border border-[#E2E8E3] rounded-2xl p-6 space-y-5">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#111816]">
                        User Control Policies
                      </h2>
                      <p className="text-xs text-[#56635C] mt-1">
                        Choose what signed-in users are allowed to edit from their profile and chat.
                      </p>
                    </div>

                    <div className="divide-y divide-[#F0F4F0]">
                      {(
                        [
                          {
                            key: 'allowSelfRegister',
                            title: 'Allow User Self-Registration',
                            desc: 'Let users create their own User ID and password from the login screen.',
                          },
                          {
                            key: 'allowNameChange',
                            title: 'Allow Display Name Changes',
                            desc: 'Users can update their own name anytime.',
                          },
                          {
                            key: 'allowMobileChange',
                            title: 'Allow Mobile Number Changes',
                            desc: 'Users can edit their mobile number inside their profile.',
                          },
                          {
                            key: 'allowAvatarChange',
                            title: 'Allow Profile Photo (DP) Changes',
                            desc: 'Users can upload or pick a new display picture.',
                          },
                          {
                            key: 'allowMessageDelete',
                            title: 'Allow Message Deletion',
                            desc: 'Deleted text and media hide from users while staying visible to admin.',
                          },
                        ] as const
                      ).map((row) => {
                        const enabled = settings[row.key];
                        return (
                          <div key={row.key} className="py-3.5 flex items-center justify-between gap-4">
                            <div>
                              <p className="text-sm font-medium text-[#111816]">{row.title}</p>
                              <p className="text-xs text-[#56635C]">{row.desc}</p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={enabled}
                              onClick={() => handleToggleSetting(row.key)}
                              className={`h-6 w-11 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                                enabled ? 'bg-[#16A34A]' : 'bg-[#CBD4CE]'
                              }`}
                            >
                              <span
                                className={`block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                                  enabled ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Passcode, Default Ringtone & Cloud Backup */}
                  <div className="space-y-6">
                    <div className="bg-white border border-[#E2E8E3] rounded-2xl p-6 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Music className="h-4 w-4 text-[#16A34A]" />
                          <h2 className="font-display text-base font-bold text-[#111816]">
                            Default Incoming Ringtone
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={toggleAdminTonePreview}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#16A34A] hover:underline cursor-pointer"
                        >
                          {previewingTone ? (
                            <Square className="h-3 w-3 fill-current" />
                          ) : (
                            <Play className="h-3 w-3 fill-current" />
                          )}
                          <span>{previewingTone ? 'Stop' : 'Preview'}</span>
                        </button>
                      </div>
                      <p className="text-xs text-[#56635C]">
                        Choose the default ringtone for incoming calls. Users can also pick their own in Profile settings.
                      </p>
                      <select
                        value={settings.defaultRingtone || DEFAULT_RINGTONE_ID}
                        onChange={(e) => handleSetDefaultRingtone(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm focus:outline-none focus:border-[#16A34A] focus:bg-white"
                      >
                        {BUILTIN_RINGTONES.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                        {settings.defaultRingtone?.startsWith('custom:') && (
                          <option value={settings.defaultRingtone}>
                            {customToneName || 'Custom Uploaded Ringtone'}
                          </option>
                        )}
                      </select>
                      <input
                        ref={adminToneInputRef}
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={handleAdminRingtoneUpload}
                      />
                      <button
                        type="button"
                        disabled={uploadingTone}
                        onClick={() => adminToneInputRef.current?.click()}
                        className="w-full h-9 rounded-xl border border-dashed border-[#C7D3CA] hover:border-[#16A34A] bg-[#F8FAF8] hover:bg-[#F0FDF4] text-xs font-medium text-[#37423C] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{uploadingTone ? 'Uploading...' : 'Upload custom default MP3 / WAV / OGG'}</span>
                      </button>
                    </div>

                    <form
                      onSubmit={handleChangeAdminPass}
                      className="bg-white border border-[#E2E8E3] rounded-2xl p-6 space-y-4"
                    >
                      <div className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4 text-[#16A34A]" />
                        <h2 className="font-display text-base font-bold text-[#111816]">
                          Update Admin Passcode
                        </h2>
                      </div>
                      <p className="text-xs text-[#56635C]">
                        Your admin email stays strictly hidden from all public pages and user screens.
                      </p>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={newAdminPass}
                        onChange={(e) => setNewAdminPass(e.target.value)}
                        placeholder="Enter new admin passcode (min 6 chars)"
                        className="w-full h-10 px-3.5 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm focus:outline-none focus:border-[#16A34A] focus:bg-white"
                      />
                      <button
                        type="submit"
                        className="h-10 px-4 rounded-xl bg-[#111816] hover:bg-[#1E2B25] text-white text-xs font-semibold cursor-pointer"
                      >
                        Save New Passcode
                      </button>
                    </form>

                    <div className="bg-white border border-[#E2E8E3] rounded-2xl p-6 space-y-3">
                      <div className="flex items-center gap-2">
                        <CloudUpload className="h-4 w-4 text-[#16A34A]" />
                        <h2 className="font-display text-base font-bold text-[#111816]">
                          Private Cloud Backup
                        </h2>
                      </div>
                      <p className="text-xs text-[#56635C] leading-relaxed">
                        Save a private snapshot of your users, messages (including deleted originals), call logs, and activity feed to your protected database.
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        {!cloudUserActive ? (
                          <button
                            type="button"
                            onClick={handleCloudConnect}
                            className="h-10 px-4 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] hover:bg-[#EEF3EF] text-xs font-semibold text-[#111816] cursor-pointer"
                          >
                            Connect Admin Google Account
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={syncingCloud}
                              onClick={handleCloudSync}
                              className="h-10 px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                            >
                              {syncingCloud ? 'Syncing...' : 'Sync Snapshot Now'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await signOutAdminFirebase();
                                setCloudUserActive(false);
                              }}
                              className="h-10 px-3 rounded-xl text-xs text-[#56635C] hover:text-[#111816] cursor-pointer"
                            >
                              Disconnect
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* CREATE USER MODAL */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8E3] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8E3] flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Create User ID &amp; Password</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="h-8 w-8 rounded-lg flex items-center justify-center hover:bg-[#EEF3EF] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5">
              {createdCreds ? (
                <div className="space-y-4">
                  <div className="rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] p-4 space-y-2">
                    <p className="text-xs font-semibold text-[#166534] flex items-center gap-1.5">
                      <Check className="h-4 w-4" /> Account ready to share
                    </p>
                    <p className="text-sm font-mono text-[#111816]">User ID: {createdCreds.userId}</p>
                    <p className="text-sm font-mono text-[#111816]">Password: {createdCreds.password}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyCredentials(createdCreds.userId, createdCreds.password)}
                      className="flex-1 h-10 rounded-xl bg-[#16A34A] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Details</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatedCreds(null)}
                      className="h-10 px-4 rounded-xl border border-[#D4DDD6] text-xs font-semibold cursor-pointer"
                    >
                      Add Another
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateUser} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#37423C] mb-1">User ID *</label>
                    <input
                      type="text"
                      required
                      value={newUserId}
                      onChange={(e) => setNewUserId(e.target.value)}
                      placeholder="e.g. rahul01"
                      className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono focus:outline-none focus:border-[#16A34A] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#37423C] mb-1">Password *</label>
                    <input
                      type="text"
                      required
                      minLength={4}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 4 characters"
                      className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono focus:outline-none focus:border-[#16A34A] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#37423C] mb-1">Display Name</label>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Rahul Das"
                      className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm focus:outline-none focus:border-[#16A34A] focus:bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#37423C] mb-1">Username</label>
                      <input
                        type="text"
                        value={newUsername}
                        onChange={(e) => setNewUsername(e.target.value.replace(/^@+/, ''))}
                        placeholder="rahul.das"
                        className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono focus:outline-none focus:border-[#16A34A] focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#37423C] mb-1">Mobile</label>
                      <input
                        type="tel"
                        value={newMobile}
                        onChange={(e) => setNewMobile(e.target.value)}
                        placeholder="+91..."
                        className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono focus:outline-none focus:border-[#16A34A] focus:bg-white"
                      />
                    </div>
                  </div>
                  {formError && (
                    <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
                      {formError}
                    </div>
                  )}
                  <button
                    type="submit"
                    className="w-full h-10 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold cursor-pointer mt-2"
                  >
                    Create User Account
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* EDIT USER MODAL */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E8E3] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8E3] flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Edit {editingUser.userId}</h2>
              <button type="button" onClick={() => setEditingUser(null)} className="h-8 w-8 rounded-lg flex items-center justify-center hover:bg-[#EEF3EF] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateUser} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#37423C] mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm focus:outline-none focus:border-[#16A34A] focus:bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#37423C] mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono focus:outline-none focus:border-[#16A34A] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#37423C] mb-1">Mobile</label>
                  <input
                    type="tel"
                    value={editMobile}
                    onChange={(e) => setEditMobile(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono focus:outline-none focus:border-[#16A34A] focus:bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#37423C] mb-1">
                  Reset Password (leave blank to keep)
                </label>
                <input
                  type="text"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Optional new password"
                  className="w-full h-10 px-3 rounded-xl border border-[#D4DDD6] bg-[#F8FAF8] text-sm font-mono focus:outline-none focus:border-[#16A34A] focus:bg-white"
                />
              </div>
              {formError && (
                <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
                  {formError}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="h-10 px-4 rounded-xl text-xs font-medium text-[#56635C] hover:bg-[#EEF3EF] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Film,
  Image as ImageIcon,
  LogOut,
  MessageSquare,
  Mic,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Search,
  Send,
  Square,
  Trash2,
  UserCog,
  Video,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CallLog,
  CallType,
  ChatMessage,
  ContactSummary,
  MediaType,
  SearchUserResult,
  UserProfile,
} from '../types';
import {
  formatClockTime,
  formatDuration,
  formatLastSeen,
  formatShortDateTime,
} from '../lib/format';
import {
  playMessageChime,
  requestNotificationAccess,
  showMessageNotification,
} from '../lib/notifications';
import { PremkoriLogoIcon } from './BrandMark';
import { Avatar } from './Avatar';
import { ProfileModal } from './ProfileModal';
import { CallOverlay, type ActiveCallState } from './CallOverlay';
import { SecureMedia } from './SecureMedia';
import { PWAInstallButton } from './PWAInstallButton';

interface UserDashboardProps {
  token: string;
  user: UserProfile;
  settings: AppSettings;
  onUserUpdated: (user: UserProfile) => void;
  onSettingsUpdated: (settings: AppSettings) => void;
  onLogout: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function messagePreviewText(msg: ChatMessage): string {
  if (msg.isDeleted) return 'This message was deleted';
  if (msg.mediaType === 'image') return msg.text ? `Photo: ${msg.text}` : 'Photo';
  if (msg.mediaType === 'video') return msg.text ? `Video: ${msg.text}` : 'Video';
  if (msg.mediaType === 'audio') return 'Voice message';
  return msg.text;
}

export function UserDashboard({
  token,
  user,
  settings,
  onUserUpdated,
  onSettingsUpdated,
  onLogout,
}: UserDashboardProps) {
  const [activeTab, setActiveTab] = useState<'chats' | 'calls'>('chats');
  const [contacts, setContacts] = useState<ContactSummary[]>([]);
  const [calls, setCalls] = useState<CallLog[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [pendingPeer, setPendingPeer] = useState<ContactSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchUserResult[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [typingByUser, setTypingByUser] = useState<Record<string, boolean>>({});
  const [profileOpen, setProfileOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'denied',
  );
  const [isNetOnline, setIsNetOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  // Voice Note Recording State
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordSecondsRef = useRef(0);
  const recordCancelledRef = useRef(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  // WebRTC Call State
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [callElapsed, setCallElapsed] = useState(0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const localStreamRef = useRef<MediaStream | null>(null);
  const activeCallRef = useRef<ActiveCallState | null>(null);
  const selectedPeerRef = useRef<string | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endScrollRef = useRef<HTMLDivElement | null>(null);

  activeCallRef.current = activeCall;
  selectedPeerRef.current = selectedPeerId;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    }),
    [token],
  );

  // Keep unread count in browser tab title
  useEffect(() => {
    const totalUnread = contacts.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    document.title = totalUnread > 0 ? `(${totalUnread}) PREMKORI` : 'PREMKORI';
    return () => {
      document.title = 'PREMKORI';
    };
  }, [contacts]);

  // Monitor network connectivity
  useEffect(() => {
    const onOnline = () => setIsNetOnline(true);
    const onOffline = () => setIsNetOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const fetchContacts = useCallback(async () => {
    const res = await fetch('/api/contacts', { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) {
      onLogout();
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setContacts(data.contacts || []);
    }
  }, [token, onLogout]);

  const fetchCalls = useCallback(async () => {
    const res = await fetch('/api/calls', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      const data = await res.json();
      setCalls(data.calls || []);
    }
  }, [token]);

  const fetchMessages = useCallback(
    async (peerId: string) => {
      const res = await fetch(`/api/conversations/${encodeURIComponent(peerId)}/messages`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
        setContacts((prev) =>
          prev.map((c) => (c.userId === peerId ? { ...c, unreadCount: 0 } : c)),
        );
      }
    },
    [token],
  );

  useEffect(() => {
    fetchContacts();
    fetchCalls();
  }, [fetchContacts, fetchCalls]);

  useEffect(() => {
    if (selectedPeerId) {
      fetchMessages(selectedPeerId);
    }
  }, [selectedPeerId, fetchMessages]);

  useEffect(() => {
    endScrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedPeerId]);

  // Debounced username/ID discovery search
  useEffect(() => {
    const q = searchQuery.trim().replace(/^@+/, '');
    if (q.length < 2) {
      setSearchResults([]);
      setSearchingUsers(false);
      return;
    }
    let cancelled = false;
    setSearchingUsers(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/users/search?q=${encodeURIComponent(q)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          setSearchResults(data.users || []);
        }
      } finally {
        if (!cancelled) setSearchingUsers(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, token]);

  // Call elapsed timer
  useEffect(() => {
    if (!activeCall || activeCall.phase !== 'connected' || !activeCall.startedAtMs) {
      setCallElapsed(0);
      return;
    }
    const tick = () => {
      setCallElapsed(Math.floor((Date.now() - activeCall.startedAtMs!) / 1000));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCall]);

  const cleanupMedia = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setRemoteStream(null);
    setMicMuted(false);
    setCameraOff(false);
    pendingOfferRef.current = null;
    pendingIceRef.current = [];
  }, []);

  const endCallLocally = useCallback(
    (reason?: string) => {
      cleanupMedia();
      setActiveCall((cur) =>
        cur ? { ...cur, phase: 'ended', endReason: reason || 'ended' } : null,
      );
      fetchCalls();
      setTimeout(() => setActiveCall(null), 1500);
    },
    [cleanupMedia, fetchCalls],
  );

  const createPeerConnection = useCallback((peerId: string, callIdRef: () => string) => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    pc.onicecandidate = (e) => {
      if (e.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'call:ice',
            callId: callIdRef(),
            toUserId: peerId,
            candidate: e.candidate,
          }),
        );
      }
    };

    pc.ontrack = (e) => {
      if (e.streams && e.streams[0]) {
        setRemoteStream(e.streams[0]);
      }
    };

    return pc;
  }, []);

  const acquireMedia = useCallback(async (callType: CallType) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      return { stream: null, notice: 'Camera/microphone API is unavailable in this browser.' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video',
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      return { stream, notice: undefined };
    } catch {
      if (callType === 'video') {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          localStreamRef.current = audioOnly;
          setLocalStream(audioOnly);
          return { stream: audioOnly, notice: 'Camera unavailable — connected with microphone only.' };
        } catch {
          return { stream: null, notice: 'Microphone & camera permission unavailable on this device.' };
        }
      }
      return { stream: null, notice: 'Microphone permission unavailable on this device.' };
    }
  }, []);

  // Connect real-time WebSocket with auto-reconnect on tab resume / network recovery
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let closedByUser = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
        return;
      }
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = async (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
        const type = String(data.type || '');

        if (type === 'presence:update') {
          const uid = String(data.userId || '');
          const isOnline = Boolean(data.isOnline);
          const lastSeen = String(data.lastSeen || '');
          setContacts((prev) =>
            prev.map((c) => (c.userId === uid ? { ...c, isOnline, lastSeen } : c)),
          );
          setPendingPeer((prev) => (prev && prev.userId === uid ? { ...prev, isOnline, lastSeen } : prev));
          setSearchResults((prev) =>
            prev.map((u) => (u.userId === uid ? { ...u, isOnline, lastSeen } : u)),
          );
          return;
        }

        if (type === 'user:updated') {
          const updated = data.user as UserProfile;
          if (!updated) return;
          if (updated.userId === user.userId) {
            onUserUpdated(updated);
          } else {
            setContacts((prev) =>
              prev.map((c) =>
                c.userId === updated.userId
                  ? {
                      ...c,
                      name: updated.name,
                      username: updated.username,
                      mobile: updated.mobile,
                      avatarUrl: updated.avatarUrl,
                      isActive: updated.isActive,
                    }
                  : c,
              ),
            );
            setPendingPeer((prev) =>
              prev && prev.userId === updated.userId
                ? {
                    ...prev,
                    name: updated.name,
                    username: updated.username,
                    avatarUrl: updated.avatarUrl,
                    isActive: updated.isActive,
                  }
                : prev,
            );
          }
          return;
        }

        if (type === 'user:deleted') {
          fetchContacts();
          return;
        }

        if (type === 'settings:updated') {
          if (data.settings) onSettingsUpdated(data.settings as AppSettings);
          return;
        }

        if (type === 'session:revoked') {
          showToast(String(data.reason || 'Session ended by admin.'));
          onLogout();
          return;
        }

        if (type === 'typing') {
          const fromId = String(data.fromUserId || '');
          setTypingByUser((prev) => ({ ...prev, [fromId]: Boolean(data.isTyping) }));
          return;
        }

        if (type === 'message:new') {
          const msg = data.message as ChatMessage;
          const senderProfile = data.senderProfile as UserProfile | undefined;
          if (!msg) return;
          const peerId = msg.senderId === user.userId ? msg.receiverId : msg.senderId;
          const isIncoming = msg.receiverId === user.userId;

          if (selectedPeerRef.current === peerId) {
            setMessages((prev) =>
              prev.some((m) => m.messageId === msg.messageId) ? prev : [...prev, msg],
            );
            if (isIncoming && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'message:read', peerId }));
            }
          }

          const preview = messagePreviewText(msg);

          setContacts((prev) => {
            const exists = prev.some((c) => c.userId === peerId);
            const addUnread = isIncoming && (selectedPeerRef.current !== peerId || document.hidden);
            if (exists) {
              return prev
                .map((c) =>
                  c.userId === peerId
                    ? {
                        ...c,
                        lastMessageText: preview,
                        lastMessageAt: msg.sentAt,
                        lastMessageIsDeleted: false,
                        lastMessageSenderId: msg.senderId,
                        lastMessageMediaType: msg.mediaType || 'text',
                        unreadCount: addUnread ? c.unreadCount + 1 : c.unreadCount,
                      }
                    : c,
                )
                .sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''));
            }
            // Brand new incoming conversation from someone who searched our username
            if (isIncoming && senderProfile) {
              const newContact: ContactSummary = {
                userId: senderProfile.userId,
                name: senderProfile.name,
                username: senderProfile.username,
                mobile: senderProfile.mobile || '',
                avatarUrl: senderProfile.avatarUrl || '',
                isActive: true,
                isOnline: senderProfile.isOnline,
                lastSeen: senderProfile.lastSeen,
                lastMessageText: preview,
                lastMessageAt: msg.sentAt,
                lastMessageIsDeleted: false,
                lastMessageSenderId: msg.senderId,
                lastMessageMediaType: msg.mediaType || 'text',
                unreadCount: addUnread ? 1 : 0,
              };
              return [newContact, ...prev];
            }
            // Outgoing message to a newly discovered contact
            fetchContacts();
            return prev;
          });

          // Sound + OS/ServiceWorker Notification for incoming messages
          if (isIncoming) {
            playMessageChime();
            const senderName = senderProfile?.name || peerId;
            if (document.hidden || selectedPeerRef.current !== peerId) {
              showMessageNotification(senderName, preview);
              if (!document.hidden && selectedPeerRef.current !== peerId) {
                showToast(`${senderName}: ${preview}`);
              }
            }
          }
          return;
        }

        if (type === 'message:deleted') {
          const msg = data.message as ChatMessage;
          if (!msg) return;
          setMessages((prev) => prev.map((m) => (m.messageId === msg.messageId ? msg : m)));
          const peerId = msg.senderId === user.userId ? msg.receiverId : msg.senderId;
          setContacts((prev) =>
            prev.map((c) =>
              c.userId === peerId && c.lastMessageAt === msg.sentAt
                ? { ...c, lastMessageText: 'This message was deleted', lastMessageIsDeleted: true }
                : c,
            ),
          );
          return;
        }

        if (type === 'message:read_receipt') {
          const readAt = String(data.readAt || '');
          const byId = String(data.byUserId || '');
          if (selectedPeerRef.current === byId) {
            setMessages((prev) =>
              prev.map((m) => (m.senderId === user.userId && !m.readAt ? { ...m, readAt } : m)),
            );
          }
          return;
        }

        if (type === 'call:created') {
          const callId = String(data.callId || '');
          setActiveCall((cur) => (cur ? { ...cur, callId } : cur));
          return;
        }

        if (type === 'call:peer_offline') {
          showToast('User is currently offline.');
          endCallLocally('missed');
          return;
        }

        if (type === 'call:incoming') {
          const callId = String(data.callId || '');
          const fromUserId = String(data.fromUserId || '');
          const fromName = String(data.fromName || fromUserId);
          const fromAvatar = String(data.fromAvatar || '');
          const callType: CallType = data.callType === 'video' ? 'video' : 'voice';

          if (activeCallRef.current) {
            ws.send(JSON.stringify({ type: 'call:reject', callId, toUserId: fromUserId }));
            return;
          }

          pendingOfferRef.current = data.offer as RTCSessionDescriptionInit;
          pendingIceRef.current = [];
          playMessageChime();
          if (document.hidden) {
            showMessageNotification(
              fromName,
              callType === 'video' ? 'Incoming video call' : 'Incoming voice call',
            );
          }
          setActiveCall({
            callId,
            peerId: fromUserId,
            peerName: fromName,
            peerAvatar: fromAvatar,
            callType,
            phase: 'incoming',
          });
          return;
        }

        if (type === 'call:answered') {
          const answer = data.answer as RTCSessionDescriptionInit;
          if (pcRef.current && answer) {
            try {
              await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
              for (const cand of pendingIceRef.current) {
                await pcRef.current.addIceCandidate(new RTCIceCandidate(cand));
              }
              pendingIceRef.current = [];
            } catch {
              // ignore race
            }
          }
          setActiveCall((cur) =>
            cur ? { ...cur, phase: 'connected', startedAtMs: Date.now() } : cur,
          );
          return;
        }

        if (type === 'call:ice') {
          const candidate = data.candidate as RTCIceCandidateInit;
          if (!candidate) return;
          if (pcRef.current?.remoteDescription) {
            try {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
              // ignore stale candidate
            }
          } else {
            pendingIceRef.current.push(candidate);
          }
          return;
        }

        if (type === 'call:ended') {
          endCallLocally(String(data.reason || 'ended'));
          return;
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        if (!closedByUser) {
          reconnectTimer = setTimeout(connect, 2200);
        }
      };
    };

    const handleResume = () => {
      if (!closedByUser && document.visibilityState === 'visible') {
        connect();
        fetchContacts();
      }
    };

    connect();
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      closedByUser = true;
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      cleanupMedia();
      wsRef.current?.close();
    };
  }, [
    token,
    user.userId,
    onUserUpdated,
    onSettingsUpdated,
    onLogout,
    fetchContacts,
    showToast,
    endCallLocally,
    cleanupMedia,
  ]);

  const handleEnableNotifications = async () => {
    const result = await requestNotificationAccess();
    setNotifPerm(result);
    if (result === 'granted') {
      playMessageChime();
      showToast('Message notifications enabled.');
    } else {
      showToast('Notifications blocked in browser settings.');
    }
  };

  const openChatWithSearchUser = (u: SearchUserResult) => {
    const existing = contacts.find((c) => c.userId === u.userId);
    if (!existing) {
      setPendingPeer({
        userId: u.userId,
        name: u.name,
        username: u.username,
        mobile: '',
        avatarUrl: u.avatarUrl,
        isActive: true,
        isOnline: u.isOnline,
        lastSeen: u.lastSeen,
        lastMessageText: '',
        lastMessageAt: '',
        lastMessageIsDeleted: false,
        lastMessageSenderId: '',
        unreadCount: 0,
      });
    } else {
      setPendingPeer(null);
    }
    setSelectedPeerId(u.userId);
    setSearchQuery('');
    setSearchResults([]);
  };

  const startCall = async (peer: ContactSummary, callType: CallType) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      showToast('Connecting... please try again.');
      return;
    }
    if (!peer.isOnline) {
      showToast(`${peer.name} is offline right now.`);
      return;
    }

    const { stream, notice } = await acquireMedia(callType);
    setActiveCall({
      callId: '',
      peerId: peer.userId,
      peerName: peer.name,
      peerAvatar: peer.avatarUrl,
      callType,
      phase: 'outgoing',
      mediaNotice: notice,
    });

    const pc = createPeerConnection(peer.userId, () => activeCallRef.current?.callId || '');
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }

    const offer = await pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: callType === 'video',
    });
    await pc.setLocalDescription(offer);

    wsRef.current.send(
      JSON.stringify({
        type: 'call:offer',
        toUserId: peer.userId,
        callType,
        offer,
      }),
    );
  };

  const acceptCall = async () => {
    const cur = activeCallRef.current;
    if (!cur || !pendingOfferRef.current || !wsRef.current) return;

    const { stream, notice } = await acquireMedia(cur.callType);
    const pc = createPeerConnection(cur.peerId, () => activeCallRef.current?.callId || cur.callId);
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }

    await pc.setRemoteDescription(new RTCSessionDescription(pendingOfferRef.current));
    for (const cand of pendingIceRef.current) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore
      }
    }
    pendingIceRef.current = [];

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    wsRef.current.send(
      JSON.stringify({
        type: 'call:answer',
        callId: cur.callId,
        toUserId: cur.peerId,
        answer,
      }),
    );

    setActiveCall((prev) =>
      prev ? { ...prev, phase: 'connected', startedAtMs: Date.now(), mediaNotice: notice } : null,
    );
  };

  const rejectCall = () => {
    const cur = activeCallRef.current;
    if (cur && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'call:reject', callId: cur.callId, toUserId: cur.peerId }),
      );
    }
    endCallLocally('rejected');
  };

  const hangupCall = () => {
    const cur = activeCallRef.current;
    if (cur && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'call:end', callId: cur.callId, toUserId: cur.peerId }),
      );
    }
    endCallLocally('ended');
  };

  const toggleMic = () => {
    const tracks = localStreamRef.current?.getAudioTracks() || [];
    const nextMuted = !micMuted;
    tracks.forEach((t) => (t.enabled = !nextMuted));
    setMicMuted(nextMuted);
  };

  const toggleCamera = () => {
    const tracks = localStreamRef.current?.getVideoTracks() || [];
    const nextOff = !cameraOff;
    tracks.forEach((t) => (t.enabled = !nextOff));
    setCameraOff(nextOff);
  };

  const uploadAndSendMedia = async (
    blob: Blob,
    mime: string,
    fileName: string,
    durationSec?: number,
    caption?: string,
  ) => {
    if (!selectedPeerId) return;
    if (blob.size > 15 * 1024 * 1024) {
      showToast('File must be 15 MB or smaller.');
      return;
    }
    setUploadingMedia(true);
    try {
      const uploadRes = await fetch('/api/media/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': mime,
          'X-Media-Mime': mime,
          'X-Media-Name': fileName,
        },
        body: blob,
      });
      const uploadData = await uploadRes.json().catch(() => ({}));
      if (!uploadRes.ok) {
        showToast(uploadData.error || 'Could not upload file.');
        return;
      }

      const msgRes = await fetch('/api/messages', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          receiverId: selectedPeerId,
          text: caption || '',
          mediaId: uploadData.mediaId,
          mediaDurationSec: durationSec,
        }),
      });
      const msgData = await msgRes.json().catch(() => ({}));
      if (!msgRes.ok) {
        showToast(msgData.error || 'Could not send media.');
        return;
      }
      const msg = msgData.message as ChatMessage;
      setMessages((prev) =>
        prev.some((m) => m.messageId === msg.messageId) ? prev : [...prev, msg],
      );
      if (pendingPeer && pendingPeer.userId === selectedPeerId) {
        setPendingPeer(null);
      }
      fetchContacts();
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleFilePicked = async (e: ChangeEvent<HTMLInputElement>, expected: 'image' | 'video') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const mime = file.type || (expected === 'image' ? 'image/jpeg' : 'video/mp4');
    await uploadAndSendMedia(file, mime, file.name, undefined, draft.trim() || undefined);
    setDraft('');
  };

  const startVoiceRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      recordCancelledRef.current = false;
      recordSecondsRef.current = 0;
      setRecordSeconds(0);
      setRecording(true);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) {
          clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        const duration = recordSecondsRef.current;
        const mimeType = recorder.mimeType.split(';')[0] || 'audio/webm';
        const cancelled = recordCancelledRef.current;
        setRecording(false);
        setRecordSeconds(0);

        if (!cancelled && recordChunksRef.current.length > 0) {
          const blob = new Blob(recordChunksRef.current, { type: mimeType });
          await uploadAndSendMedia(blob, mimeType, 'voice-note', duration);
        }
      };

      recorder.start();
      recordTimerRef.current = setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
      }, 1000);
    } catch {
      showToast('Allow microphone permission to record voice notes.');
    }
  };

  const stopVoiceRecording = (cancel: boolean) => {
    recordCancelledRef.current = cancel;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedPeerId || !draft.trim() || sending) return;
    const text = draft.trim();
    setDraft('');
    setSending(true);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'typing', peerId: selectedPeerId, isTyping: false }));
    }
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ receiverId: selectedPeerId, text }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Could not send message.');
        setDraft(text);
      } else {
        const { message } = (await res.json()) as { message: ChatMessage };
        setMessages((prev) =>
          prev.some((m) => m.messageId === message.messageId) ? prev : [...prev, message],
        );
        if (pendingPeer && pendingPeer.userId === selectedPeerId) {
          setPendingPeer(null);
        }
        fetchContacts();
      }
    } finally {
      setSending(false);
    }
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!selectedPeerId || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({ type: 'typing', peerId: selectedPeerId, isTyping: val.trim().length > 0 }),
    );
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN && selectedPeerRef.current) {
        wsRef.current.send(
          JSON.stringify({ type: 'typing', peerId: selectedPeerRef.current, isTyping: false }),
        );
      }
    }, 2000);
  };

  const handleDeleteMessage = async (messageId: string) => {
    const res = await fetch(`/api/messages/${encodeURIComponent(messageId)}/delete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || 'Could not delete message.');
      return;
    }
    const { message } = (await res.json()) as { message: ChatMessage };
    setMessages((prev) => prev.map((m) => (m.messageId === message.messageId ? message : m)));
  };

  const handleSaveProfile = async (updates: {
    name?: string;
    mobile?: string;
    username?: string;
    avatarUrl?: string;
  }) => {
    const res = await fetch('/api/me', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify(updates),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Update failed.');
    onUserUpdated(data.user);
    showToast('Profile updated.');
  };

  const selectedPeer = useMemo(() => {
    if (!selectedPeerId) return null;
    return (
      contacts.find((c) => c.userId === selectedPeerId) ||
      (pendingPeer && pendingPeer.userId === selectedPeerId ? pendingPeer : null)
    );
  }, [contacts, selectedPeerId, pendingPeer]);

  const userNameMap = useMemo(() => {
    const map = new Map<string, { name: string; avatarUrl: string }>();
    map.set(user.userId, { name: user.name, avatarUrl: user.avatarUrl });
    for (const c of contacts) {
      map.set(c.userId, { name: c.name, avatarUrl: c.avatarUrl });
    }
    return map;
  }, [user, contacts]);

  const isSearching = searchQuery.trim().replace(/^@+/, '').length >= 2;

  return (
    <div className="h-screen w-full flex flex-col bg-[#F4F6F4] overflow-hidden">
      {!isNetOnline && (
        <div className="bg-[#D97706] text-white text-xs font-medium text-center py-1.5 px-3 shrink-0">
          You are offline — messages will sync when internet reconnects.
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* LEFT SIDEBAR: Private Chats, Username Search & Calls */}
        <aside
          className={`${
            selectedPeerId ? 'hidden md:flex' : 'flex'
          } w-full md:w-[340px] lg:w-[380px] shrink-0 flex-col bg-white border-r border-[#E2E8E3] min-h-0`}
        >
          {/* Sidebar Header */}
          <header className="h-16 px-4 border-b border-[#E2E8E3] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <PremkoriLogoIcon size={32} className="shrink-0" />
              <span className="font-display text-lg font-bold tracking-tight text-[#111816] whitespace-nowrap">
                PREMKORI
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleEnableNotifications}
                title={notifPerm === 'granted' ? 'Notifications active' : 'Enable message notifications'}
                aria-label="Toggle notifications"
                className={`h-10 w-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  notifPerm === 'granted'
                    ? 'text-[#16A34A] hover:bg-[#E9F5EC]'
                    : 'text-[#56635C] hover:text-[#111816] hover:bg-[#EEF3EF]'
                }`}
              >
                {notifPerm === 'granted' ? (
                  <Bell className="h-[18px] w-[18px]" />
                ) : (
                  <BellOff className="h-[18px] w-[18px]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                title="Edit your profile (Name, Mobile & DP)"
                aria-label="Edit profile"
                className="h-10 w-10 rounded-xl flex items-center justify-center text-[#56635C] hover:text-[#111816] hover:bg-[#EEF3EF] transition-colors cursor-pointer"
              >
                <UserCog className="h-[19px] w-[19px]" />
              </button>
              <button
                type="button"
                onClick={onLogout}
                title="Sign out"
                aria-label="Sign out"
                className="h-10 w-10 rounded-xl flex items-center justify-center text-[#56635C] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
              >
                <LogOut className="h-[18px] w-[18px]" />
              </button>
            </div>
          </header>

          {/* Compact Self Card */}
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="px-4 py-3 border-b border-[#EEF2EE] bg-[#F8FAF8] hover:bg-[#EEF3EF] transition-colors flex items-center gap-3 text-left cursor-pointer shrink-0"
          >
            <Avatar name={user.name} src={user.avatarUrl} size="sm" showOnline isOnline />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#111816] truncate">{user.name}</p>
              <p className="text-xs text-[#56635C] truncate font-mono">
                @{user.username}
                {user.mobile ? ` · ${user.mobile}` : ' · Add mobile'}
              </p>
            </div>
          </button>

          {/* Username Search & Segmented Tabs */}
          <div className="p-3 border-b border-[#EEF2EE] space-y-2.5 shrink-0">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#738079]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search @username to start a chat"
                className="w-full h-10 pl-9 pr-8 rounded-xl bg-[#F4F6F4] border border-transparent focus:border-[#16A34A] focus:bg-white text-sm text-[#111816] placeholder:text-[#738079] focus:outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-6 w-6 flex items-center justify-center text-[#738079] hover:text-[#111816] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {!isSearching && (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EEF3EF]">
                <button
                  type="button"
                  onClick={() => setActiveTab('chats')}
                  className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'chats'
                      ? 'bg-white text-[#111816] shadow-xs'
                      : 'text-[#56635C] hover:text-[#111816]'
                  }`}
                >
                  Chats
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('calls');
                    fetchCalls();
                  }}
                  className={`h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'calls'
                      ? 'bg-white text-[#111816] shadow-xs'
                      : 'text-[#56635C] hover:text-[#111816]'
                  }`}
                >
                  Calls
                </button>
              </div>
            )}
          </div>

          {/* List Body */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#F0F4F0]">
            {isSearching ? (
              searchingUsers ? (
                <p className="p-6 text-center text-xs text-[#738079]">Searching usernames...</p>
              ) : searchResults.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm font-medium text-[#37423C]">No matching username</p>
                  <p className="text-xs text-[#738079] mt-1">
                    Ask your friend for their exact @username or User ID.
                  </p>
                </div>
              ) : (
                searchResults.map((u) => (
                  <button
                    key={u.userId}
                    type="button"
                    onClick={() => openChatWithSearchUser(u)}
                    className="w-full px-4 py-3.5 min-h-[68px] flex items-center gap-3 text-left hover:bg-[#F5F8F5] transition-colors cursor-pointer"
                  >
                    <Avatar name={u.name} src={u.avatarUrl} size="md" showOnline isOnline={u.isOnline} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#111816] truncate">{u.name}</p>
                      <p className="text-xs text-[#56635C] truncate font-mono">
                        @{u.username} · {u.isOnline ? 'Online' : formatLastSeen(u.lastSeen, false)}
                      </p>
                    </div>
                  </button>
                ))
              )
            ) : activeTab === 'chats' ? (
              contacts.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm font-medium text-[#37423C]">No chats yet</p>
                  <p className="text-xs text-[#738079] mt-1 leading-relaxed">
                    Type a friend&apos;s <span className="font-mono">@username</span> in the search bar above to find them and send a message.
                  </p>
                </div>
              ) : (
                contacts.map((contact) => {
                  const isSelected = contact.userId === selectedPeerId;
                  const isTyping = typingByUser[contact.userId];
                  return (
                    <button
                      key={contact.userId}
                      type="button"
                      onClick={() => {
                        setPendingPeer(null);
                        setSelectedPeerId(contact.userId);
                      }}
                      className={`w-full px-4 py-3.5 min-h-[68px] flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#E9F5EC]' : 'hover:bg-[#F5F8F5]'
                      }`}
                    >
                      <Avatar
                        name={contact.name}
                        src={contact.avatarUrl}
                        size="md"
                        showOnline
                        isOnline={contact.isOnline}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-[#111816] truncate">
                            {contact.name}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#738079] shrink-0">
                            {contact.lastMessageAt ? formatClockTime(contact.lastMessageAt) : ''}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p
                            className={`text-xs truncate ${
                              isTyping
                                ? 'text-[#16A34A] font-medium'
                                : contact.lastMessageIsDeleted
                                  ? 'italic text-[#738079]'
                                  : 'text-[#56635C]'
                            }`}
                          >
                            {isTyping
                              ? 'Typing...'
                              : contact.lastMessageText ||
                                formatLastSeen(contact.lastSeen, contact.isOnline)}
                          </p>
                          {contact.unreadCount > 0 && (
                            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#16A34A] text-white text-[11px] font-semibold font-mono tabular-nums flex items-center justify-center shrink-0">
                              {contact.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )
            ) : calls.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-[#37423C]">No recent calls</p>
                <p className="text-xs text-[#738079] mt-1">
                  Open any chat and tap the phone or video icon to start a call.
                </p>
              </div>
            ) : (
              calls.map((c) => {
                const isOutgoing = c.callerId === user.userId;
                const peerId = isOutgoing ? c.calleeId : c.callerId;
                const info = userNameMap.get(peerId) || { name: peerId, avatarUrl: '' };
                const isMissed = c.status === 'missed' || c.status === 'rejected';
                const peerContact = contacts.find((x) => x.userId === peerId);
                return (
                  <div
                    key={c.callId}
                    className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F5F8F5] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={info.name} src={info.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <p className={`text-sm font-semibold truncate ${isMissed ? 'text-[#DC2626]' : 'text-[#111816]'}`}>
                          {info.name}
                        </p>
                        <div className="flex items-center gap-1.5 text-xs text-[#56635C] mt-0.5">
                          {isMissed ? (
                            <PhoneMissed className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                          ) : isOutgoing ? (
                            <PhoneOutgoing className="h-3.5 w-3.5 text-[#16A34A] shrink-0" />
                          ) : (
                            <PhoneIncoming className="h-3.5 w-3.5 text-[#16A34A] shrink-0" />
                          )}
                          <span className="truncate font-mono tabular-nums">
                            {formatShortDateTime(c.startedAt)}
                            {c.durationSec > 0 ? ` · ${formatDuration(c.durationSec)}` : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    {peerContact && (
                      <button
                        type="button"
                        onClick={() => startCall(peerContact, c.callType)}
                        aria-label={`Call ${info.name}`}
                        className="h-10 w-10 rounded-xl flex items-center justify-center text-[#16A34A] hover:bg-[#E9F5EC] transition-colors cursor-pointer shrink-0"
                      >
                        {c.callType === 'video' ? (
                          <Video className="h-5 w-5" />
                        ) : (
                          <Phone className="h-4 w-4" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Clean footer: NO admin button shown once a user is logged in */}
          <footer className="h-12 px-4 border-t border-[#E2E8E3] bg-white flex items-center justify-between text-[11px] text-[#738079] shrink-0">
            <span className="truncate">
              {contacts.filter((c) => c.isOnline).length} online
            </span>
            <PWAInstallButton compact />
          </footer>
        </aside>

        {/* RIGHT PANE: Chat Canvas */}
        <section
          className={`${
            selectedPeerId ? 'flex' : 'hidden md:flex'
          } flex-1 flex-col min-w-0 min-h-0 chat-canvas-pattern`}
        >
          {!selectedPeer ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <PremkoriLogoIcon size={64} className="mb-5" />
              <h1 className="font-display text-2xl font-bold text-[#111816] tracking-tight">
                PREMKORI
              </h1>
              <p className="text-sm text-[#56635C] max-w-sm mt-2 leading-relaxed">
                Search a friend&apos;s <span className="font-mono">@username</span> on the left to start chatting, sending photos/videos/voice notes, or calling.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-xs text-[#6B7770]">
                <span>1-to-1 Video &amp; Voice</span>
                <span aria-hidden="true">·</span>
                <span>Photo &amp; Video Chat</span>
                <span aria-hidden="true">·</span>
                <span>Voice Notes</span>
              </div>
            </div>
          ) : (
            <>
              {/* Active Chat Header */}
              <header className="h-16 px-3 sm:px-5 bg-white border-b border-[#E2E8E3] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedPeerId(null)}
                    aria-label="Back to chats"
                    className="md:hidden h-10 w-10 rounded-xl flex items-center justify-center text-[#56635C] hover:bg-[#EEF3EF] cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <Avatar
                    name={selectedPeer.name}
                    src={selectedPeer.avatarUrl}
                    size="sm"
                    showOnline
                    isOnline={selectedPeer.isOnline}
                  />
                  <div className="min-w-0">
                    <h2 className="font-display text-sm sm:text-base font-bold text-[#111816] truncate leading-tight">
                      {selectedPeer.name}
                    </h2>
                    <p
                      className={`text-xs truncate ${
                        typingByUser[selectedPeer.userId] || selectedPeer.isOnline
                          ? 'text-[#16A34A] font-medium'
                          : 'text-[#56635C]'
                      }`}
                    >
                      {typingByUser[selectedPeer.userId]
                        ? 'Typing...'
                        : `${formatLastSeen(selectedPeer.lastSeen, selectedPeer.isOnline)} · @${selectedPeer.username}`}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => startCall(selectedPeer, 'voice')}
                    title="Start voice call"
                    aria-label="Start voice call"
                    className="h-10 w-10 rounded-xl flex items-center justify-center text-[#111816] hover:text-[#16A34A] hover:bg-[#E9F5EC] transition-colors cursor-pointer"
                  >
                    <Phone className="h-[19px] w-[19px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startCall(selectedPeer, 'video')}
                    title="Start video call"
                    aria-label="Start video call"
                    className="h-10 w-10 rounded-xl flex items-center justify-center text-[#111816] hover:text-[#16A34A] hover:bg-[#E9F5EC] transition-colors cursor-pointer"
                  >
                    <Video className="h-[20px] w-[20px]" />
                  </button>
                </div>
              </header>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-6 lg:px-10 py-5 space-y-2.5">
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center py-12">
                    <div className="h-12 w-12 rounded-2xl bg-white/80 border border-[#E2E8E3] flex items-center justify-center text-[#16A34A] mb-3">
                      <MessageSquare className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-medium text-[#37423C]">
                      Start chatting with {selectedPeer.name}
                    </p>
                    <p className="text-xs text-[#6B7770] mt-1">
                      Send text, photo, video, or a voice note below.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === user.userId;
                    const mediaType: MediaType = msg.mediaType || 'text';
                    return (
                      <div
                        key={msg.messageId}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'} group`}
                      >
                        <div className="flex items-end gap-1.5 max-w-[85%] sm:max-w-[70%] lg:max-w-[58%]">
                          {isMine && !msg.isDeleted && settings.allowMessageDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(msg.messageId)}
                              title="Delete message"
                              aria-label="Delete message"
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 h-7 w-7 rounded-lg flex items-center justify-center text-[#738079] hover:text-[#DC2626] hover:bg-white/80 transition-all cursor-pointer shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <div
                            className={`rounded-2xl px-3 py-2 shadow-[0_1px_1px_rgba(0,0,0,0.06)] ${
                              isMine
                                ? 'bg-[#DCF8C6] text-[#11301C] rounded-br-sm'
                                : 'bg-white text-[#111816] rounded-bl-sm'
                            }`}
                          >
                            {msg.isDeleted ? (
                              <p className="text-[13px] italic text-[#56635C] flex items-center gap-1.5 px-1">
                                <Ban className="h-3.5 w-3.5 shrink-0" />
                                <span>This message was deleted</span>
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                {mediaType !== 'text' && msg.mediaId && (
                                  <SecureMedia
                                    token={token}
                                    mediaId={msg.mediaId}
                                    mediaType={mediaType}
                                    mediaName={msg.mediaName}
                                    durationSec={msg.mediaDurationSec}
                                  />
                                )}
                                {msg.text && (
                                  <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap break-words px-0.5">
                                    {msg.text}
                                  </p>
                                )}
                              </div>
                            )}
                            <div
                              className={`flex items-center justify-end gap-1 mt-1 text-[10.5px] font-mono tabular-nums ${
                                isMine ? 'text-[#396444]' : 'text-[#738079]'
                              }`}
                            >
                              <span>{formatClockTime(msg.sentAt)}</span>
                              {isMine && !msg.isDeleted && (
                                msg.readAt ? (
                                  <CheckCheck className="h-3.5 w-3.5 text-[#0284C7]" aria-label="Read" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" aria-label="Sent" />
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endScrollRef} />
              </div>

              {/* Composer with Photo, Video & Voice Note Recording */}
              <div className="px-2.5 sm:px-4 py-2.5 bg-[#F4F6F4] border-t border-[#E2E8E3] shrink-0">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFilePicked(e, 'image')}
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => handleFilePicked(e, 'video')}
                />

                {recording ? (
                  <div className="h-11 px-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-[#991B1B]">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626] animate-pulse" />
                      <span className="font-mono tabular-nums">
                        Recording {formatDuration(recordSeconds)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => stopVoiceRecording(true)}
                        className="h-8 px-2.5 rounded-lg text-xs font-medium text-[#56635C] hover:bg-white cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => stopVoiceRecording(false)}
                        className="h-8 px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        <span>Send</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSendMessage} className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => photoInputRef.current?.click()}
                      title="Send photo"
                      aria-label="Send photo"
                      className="h-10 w-10 rounded-xl flex items-center justify-center text-[#56635C] hover:text-[#16A34A] hover:bg-white transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <ImageIcon className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      disabled={uploadingMedia}
                      onClick={() => videoInputRef.current?.click()}
                      title="Send video"
                      aria-label="Send video"
                      className="h-10 w-10 rounded-xl flex items-center justify-center text-[#56635C] hover:text-[#16A34A] hover:bg-white transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <Film className="h-5 w-5" />
                    </button>

                    <input
                      type="text"
                      value={draft}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      placeholder={
                        uploadingMedia ? 'Uploading media...' : `Message ${selectedPeer.name}...`
                      }
                      maxLength={2000}
                      disabled={uploadingMedia}
                      className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-white border border-[#D4DDD6] text-sm text-[#111816] placeholder:text-[#738079] focus:outline-none focus:border-[#16A34A] transition-colors"
                    />

                    {draft.trim() ? (
                      <button
                        type="submit"
                        disabled={sending || uploadingMedia}
                        aria-label="Send message"
                        className="h-11 w-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-45 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      >
                        <Send className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={uploadingMedia}
                        onClick={startVoiceRecording}
                        title="Record voice note"
                        aria-label="Record voice note"
                        className="h-11 w-11 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-45 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      >
                        <Mic className="h-4 w-4" />
                      </button>
                    )}
                  </form>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Subtle Toast Notice */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 rounded-xl bg-[#111816] text-white text-xs font-medium px-4 py-2.5 shadow-lg max-w-[90vw] truncate"
        >
          {toast}
        </div>
      )}

      {profileOpen && (
        <ProfileModal
          user={user}
          settings={settings}
          onSave={handleSaveProfile}
          onClose={() => setProfileOpen(false)}
        />
      )}

      {activeCall && (
        <CallOverlay
          call={activeCall}
          elapsedSec={callElapsed}
          localStream={localStream}
          remoteStream={remoteStream}
          micMuted={micMuted}
          cameraOff={cameraOff}
          onAccept={acceptCall}
          onReject={rejectCall}
          onHangup={hangupCall}
          onToggleMic={toggleMic}
          onToggleCamera={toggleCamera}
        />
      )}
    </div>
  );
}

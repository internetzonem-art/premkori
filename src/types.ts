export type CallType = 'voice' | 'video';
export type CallStatus = 'ringing' | 'answered' | 'missed' | 'rejected' | 'ended';

export type ActivityEventType =
  | 'login'
  | 'logout'
  | 'login_failed'
  | 'profile_updated'
  | 'message_sent'
  | 'message_deleted'
  | 'call_started'
  | 'call_ended'
  | 'call_missed'
  | 'user_created'
  | 'user_updated'
  | 'user_deleted'
  | 'settings_updated';

export type MediaType = 'text' | 'image' | 'video' | 'audio';

export interface AppSettings {
  allowSelfRegister: boolean;
  allowNameChange: boolean;
  allowMobileChange: boolean;
  allowMessageDelete: boolean;
  allowAvatarChange: boolean;
  defaultRingtone?: string;
}

export interface UserProfile {
  userId: string;
  name: string;
  username: string;
  mobile: string;
  avatarUrl: string;
  isActive: boolean;
  isOnline: boolean;
  lastSeen: string;
  hasChatLockPin?: boolean;
  ringtone?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SearchUserResult {
  userId: string;
  name: string;
  username: string;
  avatarUrl: string;
  isOnline: boolean;
  lastSeen: string;
}

export interface ContactSummary {
  userId: string;
  name: string;
  username: string;
  mobile: string;
  avatarUrl: string;
  isActive: boolean;
  isOnline: boolean;
  lastSeen: string;
  lastMessageText: string;
  lastMessageAt: string;
  lastMessageIsDeleted: boolean;
  lastMessageSenderId: string;
  lastMessageMediaType?: MediaType;
  unreadCount: number;
  isArchived?: boolean;
  isLocked?: boolean;
}

export interface ChatMessage {
  messageId: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  text: string;
  mediaType?: MediaType;
  mediaId?: string;
  mediaMime?: string;
  mediaName?: string;
  mediaDurationSec?: number;
  isEdited?: boolean;
  editedAt?: string;
  isDeleted: boolean;
  deletedBy?: string;
  deletedAt?: string;
  sentAt: string;
  readAt?: string;
}

export interface AdminChatMessage extends ChatMessage {
  originalText: string;
  originalMediaId?: string;
  originalMediaType?: MediaType;
  originalMediaMime?: string;
  originalMediaName?: string;
  editHistory?: { text: string; editedAt: string }[];
}

export interface CallLog {
  callId: string;
  callerId: string;
  calleeId: string;
  callType: CallType;
  status: CallStatus;
  startedAt: string;
  answeredAt?: string;
  endedAt?: string;
  durationSec: number;
}

export interface ActivityEntry {
  activityId: string;
  actorId: string;
  eventType: ActivityEventType;
  summary: string;
  createdAt: string;
}

export interface AdminDashboardStats {
  totalUsers: number;
  onlineUsers: number;
  activeUsers: number;
  totalMessages: number;
  deletedMessages: number;
  totalCalls: number;
  videoCalls: number;
  voiceCalls: number;
}

export interface AdminConversationSummary {
  conversationId: string;
  participantIds: [string, string];
  totalMessages: number;
  deletedCount: number;
  lastMessageAt: string;
  lastMessageText: string;
  lastMessageIsDeleted: boolean;
}

export const PRESET_AVATARS = [
  { id: 'preset-one', label: 'Portrait 1', url: '/src/assets/images/avatar_preset_one_1798175925530.jpg' },
  { id: 'preset-two', label: 'Portrait 2', url: '/src/assets/images/avatar_preset_two_1798175926201.jpg' },
] as const;

export const PREMKORI_LOGO_IMAGE = '/assets/aistudio/Glossy_Green_Prem_Kori_Call_Logo_51530630.png';
export const LOGIN_BACKDROP_IMAGE = '/src/assets/images/login_ambient_backdrop_1798175923498.jpg';

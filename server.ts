import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type CallType = 'voice' | 'video';
type CallStatus = 'ringing' | 'answered' | 'missed' | 'rejected' | 'ended';
type ActivityEventType =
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

interface ChatPref {
  archived?: boolean;
  locked?: boolean;
  clearedAt?: string;
}

interface StoredUser {
  userId: string;
  passwordHash: string;
  name: string;
  username: string;
  mobile: string;
  avatarUrl: string;
  isActive: boolean;
  lastSeen: string;
  chatLockPinHash?: string;
  chatPrefs?: Record<string, ChatPref>;
  ringtone?: string;
  createdAt: string;
  updatedAt: string;
}

type MediaType = 'text' | 'image' | 'video' | 'audio';

interface StoredMessage {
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
  editHistory?: { text: string; editedAt: string }[];
  isDeleted: boolean;
  deletedBy?: string;
  deletedAt?: string;
  deletedFor?: string[];
  sentAt: string;
  readAt?: string;
}

interface StoredMediaMeta {
  mediaId: string;
  filename: string;
  mime: string;
  mediaType: Exclude<MediaType, 'text'>;
  uploaderId: string;
  originalName: string;
  size: number;
  createdAt: string;
  isRingtone?: boolean;
}

interface StoredCall {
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

interface StoredActivity {
  activityId: string;
  actorId: string;
  eventType: ActivityEventType;
  summary: string;
  createdAt: string;
}

interface AppSettings {
  allowSelfRegister: boolean;
  allowNameChange: boolean;
  allowMobileChange: boolean;
  allowMessageDelete: boolean;
  allowAvatarChange: boolean;
  defaultRingtone?: string;
}

interface PersistedUserSession {
  userId: string;
  createdAt: number;
}

interface StoreData {
  adminPasswordHash: string | null;
  users: Record<string, StoredUser>;
  userSessions?: Record<string, PersistedUserSession>;
  messages: StoredMessage[];
  media: Record<string, StoredMediaMeta>;
  calls: StoredCall[];
  activities: StoredActivity[];
  settings: AppSettings;
}

interface SessionRecord {
  token: string;
  role: 'user' | 'admin';
  userId?: string;
  createdAt: number;
  expiresAt: number;
}

const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_FILE = path.join(DATA_DIR, 'premkori-store.json');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const MAX_MESSAGES = 5000;
const MAX_CALLS = 1500;
const MAX_ACTIVITIES = 3000;
const MAX_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_RINGTONE_BYTES = 8 * 1024 * 1024; // 8 MB

const ALLOWED_MEDIA_MIMES: Record<string, { ext: string; type: Exclude<MediaType, 'text'> }> = {
  'image/jpeg': { ext: 'jpg', type: 'image' },
  'image/jpg': { ext: 'jpg', type: 'image' },
  'image/png': { ext: 'png', type: 'image' },
  'image/webp': { ext: 'webp', type: 'image' },
  'image/gif': { ext: 'gif', type: 'image' },
  'video/mp4': { ext: 'mp4', type: 'video' },
  'video/webm': { ext: 'webm', type: 'video' },
  'video/quicktime': { ext: 'mov', type: 'video' },
  'audio/webm': { ext: 'webm', type: 'audio' },
  'audio/ogg': { ext: 'ogg', type: 'audio' },
  'audio/mp4': { ext: 'm4a', type: 'audio' },
  'audio/mpeg': { ext: 'mp3', type: 'audio' },
  'audio/wav': { ext: 'wav', type: 'audio' },
};

const ALLOWED_RINGTONE_MIMES: Record<string, { ext: string }> = {
  'audio/mpeg': { ext: 'mp3' },
  'audio/mp3': { ext: 'mp3' },
  'audio/wav': { ext: 'wav' },
  'audio/x-wav': { ext: 'wav' },
  'audio/ogg': { ext: 'ogg' },
  'audio/mp4': { ext: 'm4a' },
  'audio/webm': { ext: 'webm' },
};

const BUILTIN_RINGTONE_IDS = new Set(['tiktok_viral', 'classic_phone', 'soft_melody', 'retro_pulse']);

function sanitizeRingtone(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (BUILTIN_RINGTONE_IDS.has(trimmed)) return trimmed;
  if (trimmed.startsWith('custom:')) {
    const mediaId = trimmed.slice(7);
    const meta = store.media[mediaId];
    if (meta && meta.isRingtone) return trimmed;
  }
  return undefined;
}

const DEFAULT_SETTINGS: AppSettings = {
  allowSelfRegister: true,
  allowNameChange: true,
  allowMobileChange: true,
  allowMessageDelete: true,
  allowAvatarChange: true,
  defaultRingtone: 'tiktok_viral',
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

function loadStore(): StoreData {
  ensureDir();
  if (fs.existsSync(STORE_FILE)) {
    try {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return {
        adminPasswordHash: typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
        users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
        userSessions:
          parsed.userSessions && typeof parsed.userSessions === 'object' ? parsed.userSessions : {},
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        media: parsed.media && typeof parsed.media === 'object' ? parsed.media : {},
        calls: Array.isArray(parsed.calls) ? parsed.calls : [],
        activities: Array.isArray(parsed.activities) ? parsed.activities : [],
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      };
    } catch {
      console.error('Could not parse existing store file; starting fresh.');
    }
  }
  return {
    adminPasswordHash: null,
    users: {},
    userSessions: {},
    messages: [],
    media: {},
    calls: [],
    activities: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

let store: StoreData = loadStore();
let saveTimer: NodeJS.Timeout | null = null;

function persistStoreNow() {
  try {
    ensureDir();
    const tmpFile = `${STORE_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, STORE_FILE);
  } catch (err) {
    console.error('Failed to persist store:', err);
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    persistStoreNow();
  }, 150);
}

// ===== Password & Session Security =====
function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(plain, salt, keyBuf.length);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

function constantTimeCompareString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function envAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function envAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
}

function isAdminSetupRequired(): boolean {
  return envAdminPasscode().length === 0 && !store.adminPasswordHash;
}

const sessions = new Map<string, SessionRecord>();
const USER_COOKIE_NAME = 'premkori_sid';
const PERSISTENT_MAX_AGE_SEC = 60 * 60 * 24 * 365 * 10; // 10 years (until explicit logout)

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isHttpsRequest(req: Request): boolean {
  const fwd = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || fwd.includes('https');
}

function setUserSessionCookie(req: Request, res: Response, token: string) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${USER_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${PERSISTENT_MAX_AGE_SEC}`,
    secure ? 'SameSite=None; Secure' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearUserSessionCookie(req: Request, res: Response) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${USER_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None; Secure' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractCookieToken(req: Request): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  for (const rawPart of cookieHeader.split(';')) {
    const idx = rawPart.indexOf('=');
    if (idx === -1) continue;
    const key = rawPart.slice(0, idx).trim();
    if (key === USER_COOKIE_NAME) {
      return decodeURIComponent(rawPart.slice(idx + 1).trim()) || null;
    }
  }
  return null;
}

function issueSession(role: 'user' | 'admin', userId?: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  if (role === 'user' && userId) {
    if (!store.userSessions) store.userSessions = {};
    store.userSessions[hashSessionToken(token)] = {
      userId,
      createdAt: now,
    };
    persistStoreNow();
    return token;
  }
  sessions.set(token, {
    token,
    role,
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  return token;
}

function getSessionFromToken(token?: string | null): SessionRecord | null {
  if (!token || typeof token !== 'string') return null;

  // Check in-memory admin session
  const rec = sessions.get(token);
  if (rec) {
    if (Date.now() > rec.expiresAt) {
      sessions.delete(token);
      return null;
    }
    return rec;
  }

  // Check persistent user session (hashed on disk, never expires until logout)
  const hashed = hashSessionToken(token);
  const persisted = store.userSessions?.[hashed];
  if (!persisted) return null;
  const u = store.users[persisted.userId];
  if (!u || !u.isActive) {
    if (store.userSessions) {
      delete store.userSessions[hashed];
      scheduleSave();
    }
    return null;
  }
  return {
    token,
    role: 'user',
    userId: persisted.userId,
    createdAt: persisted.createdAt,
    expiresAt: Number.MAX_SAFE_INTEGER,
  };
}

function revokeUserSessions(userId: string) {
  for (const [token, rec] of sessions.entries()) {
    if (rec.role === 'user' && rec.userId === userId) {
      sessions.delete(token);
    }
  }
  if (store.userSessions) {
    let changed = false;
    for (const [hash, rec] of Object.entries(store.userSessions)) {
      if (rec.userId === userId) {
        delete store.userSessions[hash];
        changed = true;
      }
    }
    if (changed) scheduleSave();
  }
}

function extractBearer(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  return extractCookieToken(req);
}

function requireUser(req: Request, res: Response, next: NextFunction) {
  const session = getSessionFromToken(extractBearer(req));
  if (!session || session.role !== 'user' || !session.userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  (req as Request & { sessionUser?: StoredUser; sessionToken?: string }).sessionUser =
    store.users[session.userId];
  (req as Request & { sessionToken?: string }).sessionToken = session.token;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const bearerOnly =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() || null : null;
  const session = getSessionFromToken(bearerOnly);
  if (!session || session.role !== 'admin') {
    res.status(401).json({ error: 'Admin access required.' });
    return;
  }
  next();
}

// ===== Validation & Sanitization =====
const USER_ID_REGEX = /^[a-zA-Z0-9_-]{3,40}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_.]{2,32}$/;

function sanitizeAvatarUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 300_000) return '';
  if (trimmed.startsWith('/src/assets/images/')) return trimmed.slice(0, 240);
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return trimmed.slice(0, 500);
      }
    } catch {
      return '';
    }
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function makeConversationId(a: string, b: string): string {
  return [a, b].sort().join('__');
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function logActivity(actorId: string, eventType: ActivityEventType, summary: string) {
  const entry: StoredActivity = {
    activityId: newId('act'),
    actorId: actorId.slice(0, 40),
    eventType,
    summary: summary.slice(0, 400),
    createdAt: new Date().toISOString(),
  };
  store.activities.unshift(entry);
  if (store.activities.length > MAX_ACTIVITIES) {
    store.activities = store.activities.slice(0, MAX_ACTIVITIES);
  }
  scheduleSave();
  broadcastToAdmins({ type: 'admin:activity', activity: entry });
}

// ===== Presence & WebSocket Tracking =====
interface ClientSocket extends WebSocket {
  role?: 'user' | 'admin';
  userId?: string;
  sessionToken?: string;
  isAlive?: boolean;
}

const userSockets = new Map<string, Set<ClientSocket>>();
const adminSockets = new Set<ClientSocket>();

function isUserOnline(userId: string): boolean {
  const set = userSockets.get(userId);
  return Boolean(set && set.size > 0);
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sendToUser(userId: string, payload: unknown) {
  const set = userSockets.get(userId);
  if (!set) return;
  for (const ws of set) {
    sendJson(ws, payload);
  }
}

function broadcastToAllUsers(payload: unknown) {
  for (const set of userSockets.values()) {
    for (const ws of set) {
      sendJson(ws, payload);
    }
  }
}

function broadcastToAdmins(payload: unknown) {
  for (const ws of adminSockets) {
    sendJson(ws, payload);
  }
}

function toPublicUser(u: StoredUser) {
  return {
    userId: u.userId,
    name: u.name,
    username: u.username,
    mobile: u.mobile,
    avatarUrl: u.avatarUrl,
    isActive: u.isActive,
    isOnline: isUserOnline(u.userId),
    lastSeen: u.lastSeen,
    hasChatLockPin: Boolean(u.chatLockPinHash),
    ringtone: u.ringtone || '',
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function maskMessageForUser(m: StoredMessage) {
  if (!m.isDeleted) {
    const { editHistory: _hidden, deletedFor: _df, ...rest } = m;
    return rest;
  }
  return {
    messageId: m.messageId,
    conversationId: m.conversationId,
    senderId: m.senderId,
    receiverId: m.receiverId,
    text: '',
    isDeleted: true,
    deletedBy: m.deletedBy,
    deletedAt: m.deletedAt,
    sentAt: m.sentAt,
    readAt: m.readAt,
  };
}

function messageForAdmin(m: StoredMessage) {
  return {
    ...m,
    originalText: m.text,
    originalMediaId: m.mediaId,
    originalMediaType: m.mediaType,
    originalMediaMime: m.mediaMime,
    originalMediaName: m.mediaName,
    editHistory: m.editHistory || [],
  };
}

function describeMediaPreview(m: StoredMessage): string {
  if (m.isDeleted) return 'This message was deleted';
  if (m.mediaType === 'image') return m.text ? `Photo: ${m.text}` : 'Photo';
  if (m.mediaType === 'video') return m.text ? `Video: ${m.text}` : 'Video';
  if (m.mediaType === 'audio') return 'Voice message';
  return m.text;
}

function buildAdminStats() {
  const allUsers = Object.values(store.users);
  return {
    totalUsers: allUsers.length,
    onlineUsers: allUsers.filter((u) => isUserOnline(u.userId)).length,
    activeUsers: allUsers.filter((u) => u.isActive).length,
    totalMessages: store.messages.length,
    deletedMessages: store.messages.filter((m) => m.isDeleted).length,
    totalCalls: store.calls.length,
    videoCalls: store.calls.filter((c) => c.callType === 'video').length,
    voiceCalls: store.calls.filter((c) => c.callType === 'voice').length,
  };
}

// ===== Express App =====
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Security headers suitable for iframe preview
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Simple per-IP login rate limiter
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= 25;
}

// Public non-sensitive config (NEVER exposes admin email or user data)
app.get('/api/config/public', (_req, res) => {
  res.json({
    appName: 'PREMKORI',
    settings: store.settings,
  });
});

// ===== User Auth Routes =====
app.post('/api/auth/register', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`register:${ip}`)) {
    res.status(429).json({ error: 'Too many signup attempts. Please wait a minute.' });
    return;
  }
  if (!store.settings.allowSelfRegister) {
    res.status(403).json({ error: 'New account registration is currently disabled by admin.' });
    return;
  }

  const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
  const rawUsername =
    typeof req.body?.username === 'string'
      ? req.body.username.trim().replace(/^@+/, '').toLowerCase()
      : '';
  const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim().slice(0, 24) : '';

  if (!USER_ID_REGEX.test(userId)) {
    res.status(400).json({ error: 'User ID must be 3–40 characters (letters, numbers, _ or -).' });
    return;
  }
  if (store.users[userId]) {
    res.status(409).json({ error: 'That User ID is already taken. Please pick another.' });
    return;
  }
  if (password.length < 4 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 4 characters.' });
    return;
  }
  const finalName = name || userId;
  const finalUsername = rawUsername || userId.toLowerCase().replace(/[^a-z0-9_.]/g, '_');
  if (!USERNAME_REGEX.test(finalUsername)) {
    res.status(400).json({ error: 'Username must be 2–32 characters (letters, numbers, _, .).' });
    return;
  }
  const usernameTaken = Object.values(store.users).some(
    (u) => u.username.toLowerCase() === finalUsername,
  );
  if (usernameTaken) {
    res.status(409).json({ error: 'That @username is already taken.' });
    return;
  }

  const now = new Date().toISOString();
  const user: StoredUser = {
    userId,
    passwordHash: hashPassword(password),
    name: finalName,
    username: finalUsername,
    mobile,
    avatarUrl: '',
    isActive: true,
    lastSeen: now,
    createdAt: now,
    updatedAt: now,
  };

  store.users[userId] = user;
  persistStoreNow();

  const token = issueSession('user', user.userId);
  setUserSessionCookie(req, res, token);
  logActivity(user.userId, 'user_created', `${user.name} (@${user.username}) created their own account`);
  // Notify only admins — do NOT broadcast new users to other users' chat lists
  broadcastToAdmins({ type: 'user:created', user: toPublicUser(user) });
  res.status(201).json({ token, user: toPublicUser(user), settings: store.settings });
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`user:${ip}`)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
    return;
  }

  const rawId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!rawId || !rawPass) {
    res.status(400).json({ error: 'Please enter both User ID and Password.' });
    return;
  }

  const user = store.users[rawId];
  if (!user || !verifyPassword(rawPass, user.passwordHash)) {
    logActivity(rawId.slice(0, 40) || 'unknown', 'login_failed', `Failed sign-in attempt for ID "${rawId.slice(0, 40)}"`);
    res.status(401).json({ error: 'Invalid User ID or Password.' });
    return;
  }

  if (!user.isActive) {
    logActivity(user.userId, 'login_failed', `Suspended account "${user.userId}" attempted sign-in`);
    res.status(403).json({ error: 'This account is suspended. Please contact your admin.' });
    return;
  }

  const now = new Date().toISOString();
  user.lastSeen = now;
  scheduleSave();

  const token = issueSession('user', user.userId);
  setUserSessionCookie(req, res, token);
  logActivity(user.userId, 'login', `${user.name} (@${user.username}) signed in`);
  res.json({ token, user: toPublicUser(user), settings: store.settings });
});

app.post('/api/auth/logout', requireUser, (req, res) => {
  const sessionUser = (req as Request & { sessionUser?: StoredUser; sessionToken?: string }).sessionUser!;
  const sessionToken = (req as Request & { sessionToken?: string }).sessionToken!;
  if (store.userSessions) {
    delete store.userSessions[hashSessionToken(sessionToken)];
  }
  sessions.delete(sessionToken);
  clearUserSessionCookie(req, res);
  sessionUser.lastSeen = new Date().toISOString();
  persistStoreNow();
  logActivity(sessionUser.userId, 'logout', `${sessionUser.name} signed out`);
  res.json({ ok: true });
});

app.get('/api/me', requireUser, (req, res) => {
  const sessionUser = (req as Request & { sessionUser?: StoredUser; sessionToken?: string }).sessionUser!;
  const sessionToken = (req as Request & { sessionToken?: string }).sessionToken!;
  res.json({ token: sessionToken, user: toPublicUser(sessionUser), settings: store.settings });
});

app.patch('/api/me', requireUser, (req, res) => {
  const sessionUser = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const changes: string[] = [];

  if (typeof req.body?.name === 'string') {
    if (!store.settings.allowNameChange) {
      res.status(403).json({ error: 'Admin has disabled name changes.' });
      return;
    }
    const nextName = req.body.name.trim().slice(0, 60);
    if (!nextName) {
      res.status(400).json({ error: 'Display name cannot be empty.' });
      return;
    }
    if (nextName !== sessionUser.name) {
      changes.push(`name "${sessionUser.name}" -> "${nextName}"`);
      sessionUser.name = nextName;
    }
  }

  if (typeof req.body?.mobile === 'string') {
    if (!store.settings.allowMobileChange) {
      res.status(403).json({ error: 'Admin has disabled mobile number changes.' });
      return;
    }
    const nextMobile = req.body.mobile.trim().slice(0, 24);
    if (nextMobile !== sessionUser.mobile) {
      changes.push(`mobile "${sessionUser.mobile || 'none'}" -> "${nextMobile || 'none'}"`);
      sessionUser.mobile = nextMobile;
    }
  }

  if (typeof req.body?.username === 'string') {
    const cleaned = req.body.username.trim().replace(/^@+/, '').toLowerCase();
    if (!USERNAME_REGEX.test(cleaned)) {
      res.status(400).json({ error: 'Username must be 2–32 characters (letters, numbers, _, .).' });
      return;
    }
    const conflict = Object.values(store.users).find(
      (u) => u.userId !== sessionUser.userId && u.username.toLowerCase() === cleaned,
    );
    if (conflict) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }
    if (cleaned !== sessionUser.username) {
      changes.push(`username "@${sessionUser.username}" -> "@${cleaned}"`);
      sessionUser.username = cleaned;
    }
  }

  if (typeof req.body?.avatarUrl === 'string') {
    if (!store.settings.allowAvatarChange) {
      res.status(403).json({ error: 'Admin has disabled profile photo changes.' });
      return;
    }
    const safeUrl = sanitizeAvatarUrl(req.body.avatarUrl);
    if (safeUrl !== sessionUser.avatarUrl) {
      changes.push('updated profile photo');
      sessionUser.avatarUrl = safeUrl;
    }
  }

  if (typeof req.body?.ringtone === 'string') {
    const safeTone = sanitizeRingtone(req.body.ringtone);
    if (safeTone === undefined) {
      res.status(400).json({ error: 'Invalid ringtone selection.' });
      return;
    }
    if (safeTone !== (sessionUser.ringtone || '')) {
      changes.push('updated ringtone');
      sessionUser.ringtone = safeTone;
    }
  }

  if (changes.length > 0) {
    sessionUser.updatedAt = new Date().toISOString();
    scheduleSave();
    logActivity(
      sessionUser.userId,
      'profile_updated',
      `${sessionUser.userId} updated ${changes.join(', ')}`,
    );
    const pub = toPublicUser(sessionUser);
    broadcastToAllUsers({ type: 'user:updated', user: pub });
    broadcastToAdmins({ type: 'user:updated', user: pub });
  }

  res.json({ user: toPublicUser(sessionUser) });
});

// ===== User Contacts (ONLY existing conversations), Username Search & Media =====
app.get('/api/contacts', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const prefs = me.chatPrefs || {};

  // Show ONLY contacts with whom this user already has at least one non-cleared message
  const chattedPeerIds = new Set<string>();
  for (const m of store.messages) {
    if (m.senderId === me.userId) chattedPeerIds.add(m.receiverId);
    else if (m.receiverId === me.userId) chattedPeerIds.add(m.senderId);
  }

  const contacts = Array.from(chattedPeerIds)
    .map((peerId) => store.users[peerId])
    .filter((u): u is StoredUser => Boolean(u))
    .map((u) => {
      const pref = prefs[u.userId] || {};
      const convId = makeConversationId(me.userId, u.userId);
      const convMsgs = store.messages.filter(
        (m) =>
          m.conversationId === convId &&
          (!pref.clearedAt || m.sentAt > pref.clearedAt) &&
          !m.deletedFor?.includes(me.userId),
      );
      if (convMsgs.length === 0) return null;

      const last = convMsgs[convMsgs.length - 1];
      const unreadCount = convMsgs.filter(
        (m) => m.receiverId === me.userId && !m.readAt && !m.isDeleted,
      ).length;

      return {
        userId: u.userId,
        name: u.name,
        username: u.username,
        mobile: u.mobile,
        avatarUrl: u.avatarUrl,
        isActive: u.isActive,
        isOnline: isUserOnline(u.userId),
        lastSeen: u.lastSeen,
        lastMessageText: pref.locked ? 'Locked chat' : last ? describeMediaPreview(last) : '',
        lastMessageAt: last ? last.sentAt : '',
        lastMessageIsDeleted: pref.locked ? false : last ? last.isDeleted : false,
        lastMessageSenderId: last ? last.senderId : '',
        lastMessageMediaType: pref.locked ? 'text' : last && !last.isDeleted ? last.mediaType || 'text' : 'text',
        unreadCount,
        isArchived: Boolean(pref.archived),
        isLocked: Boolean(pref.locked),
      };
    })
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  contacts.sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''));
  res.json({ contacts });
});

// Chat Archive, Lock PIN & Per-User Clear/Delete Chat
app.post('/api/chats/set-pin', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin.trim() : '';
  if (!/^\d{4,8}$/.test(pin)) {
    res.status(400).json({ error: 'Chat Lock PIN must be 4 to 8 digits.' });
    return;
  }
  if (me.chatLockPinHash && !verifyPassword(currentPin, me.chatLockPinHash)) {
    res.status(401).json({ error: 'Current PIN is incorrect.' });
    return;
  }
  me.chatLockPinHash = hashPassword(pin);
  me.updatedAt = new Date().toISOString();
  scheduleSave();
  res.json({ ok: true, user: toPublicUser(me) });
});

app.post('/api/chats/verify-pin', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  if (!me.chatLockPinHash) {
    res.status(400).json({ error: 'No Chat Lock PIN set yet.' });
    return;
  }
  if (!verifyPassword(pin, me.chatLockPinHash)) {
    res.status(401).json({ error: 'Wrong PIN. Please try again.' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/chats/:peerId/archive', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const peerId = String(req.params.peerId || '').trim();
  if (!store.users[peerId]) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }
  if (!me.chatPrefs) me.chatPrefs = {};
  const cur = me.chatPrefs[peerId] || {};
  const nextArchived = typeof req.body?.archived === 'boolean' ? req.body.archived : !cur.archived;
  me.chatPrefs[peerId] = { ...cur, archived: nextArchived };
  scheduleSave();
  res.json({ ok: true, isArchived: nextArchived });
});

app.post('/api/chats/:peerId/lock', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const peerId = String(req.params.peerId || '').trim();
  if (!store.users[peerId]) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  if (!me.chatLockPinHash) {
    if (!/^\d{4,8}$/.test(pin)) {
      res.status(400).json({ error: 'Set a 4 to 8 digit PIN to lock chats.' });
      return;
    }
    me.chatLockPinHash = hashPassword(pin);
  } else if (!verifyPassword(pin, me.chatLockPinHash)) {
    res.status(401).json({ error: 'Incorrect Chat Lock PIN.' });
    return;
  }

  if (!me.chatPrefs) me.chatPrefs = {};
  const cur = me.chatPrefs[peerId] || {};
  const nextLocked = typeof req.body?.locked === 'boolean' ? req.body.locked : !cur.locked;
  me.chatPrefs[peerId] = { ...cur, locked: nextLocked };
  scheduleSave();
  res.json({ ok: true, isLocked: nextLocked, user: toPublicUser(me) });
});

app.post('/api/chats/:peerId/delete', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const peerId = String(req.params.peerId || '').trim();
  if (!me.chatPrefs) me.chatPrefs = {};
  const cur = me.chatPrefs[peerId] || {};
  me.chatPrefs[peerId] = { ...cur, clearedAt: new Date().toISOString(), archived: false };
  scheduleSave();
  logActivity(me.userId, 'message_deleted', `${me.userId} deleted/cleared chat with ${peerId} (messages preserved for admin)`);
  res.json({ ok: true });
});

app.get('/api/users/search', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim().replace(/^@+/, '').toLowerCase() : '';
  if (rawQuery.length < 2) {
    res.json({ users: [] });
    return;
  }

  // Exact/prefix username or userId discovery — never exposes mobile numbers in search results
  const matches = Object.values(store.users)
    .filter(
      (u) =>
        u.isActive &&
        u.userId !== me.userId &&
        (u.username.toLowerCase().includes(rawQuery) || u.userId.toLowerCase().includes(rawQuery)),
    )
    .sort((a, b) => {
      const aExact = a.username.toLowerCase() === rawQuery || a.userId.toLowerCase() === rawQuery ? 0 : 1;
      const bExact = b.username.toLowerCase() === rawQuery || b.userId.toLowerCase() === rawQuery ? 0 : 1;
      return aExact - bExact || a.username.localeCompare(b.username);
    })
    .slice(0, 15)
    .map((u) => ({
      userId: u.userId,
      name: u.name,
      username: u.username,
      avatarUrl: u.avatarUrl,
      isOnline: isUserOnline(u.userId),
      lastSeen: u.lastSeen,
    }));

  res.json({ users: matches });
});

// Binary Media Upload (Photo / Video / Voice note)
app.post(
  '/api/media/upload',
  requireUser,
  express.raw({ type: '*/*', limit: MAX_MEDIA_BYTES }),
  (req, res) => {
    const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
    const rawMime = String(req.headers['x-media-mime'] || req.headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const mimeSpec = ALLOWED_MEDIA_MIMES[rawMime];
    if (!mimeSpec) {
      res.status(400).json({ error: 'Unsupported media format.' });
      return;
    }

    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      res.status(400).json({ error: 'Empty media upload.' });
      return;
    }
    if (body.length > MAX_MEDIA_BYTES) {
      res.status(413).json({ error: 'File is too large (max 15 MB).' });
      return;
    }

    const mediaId = newId('med');
    const safeFilename = `${mediaId}.${mimeSpec.ext}`;
    const resolvedPath = path.resolve(UPLOAD_DIR, safeFilename);
    if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid file destination.' });
      return;
    }

    ensureDir();
    fs.writeFileSync(resolvedPath, body, { mode: 0o600 });

    const originalName = String(req.headers['x-media-name'] || safeFilename)
      .replace(/[^a-zA-Z0-9._\- ]/g, '')
      .slice(0, 80);

    const meta: StoredMediaMeta = {
      mediaId,
      filename: safeFilename,
      mime: rawMime,
      mediaType: mimeSpec.type,
      uploaderId: me.userId,
      originalName: originalName || safeFilename,
      size: body.length,
      createdAt: new Date().toISOString(),
    };
    store.media[mediaId] = meta;
    scheduleSave();

    res.status(201).json({
      mediaId: meta.mediaId,
      mediaType: meta.mediaType,
      mediaMime: meta.mime,
      mediaName: meta.originalName,
    });
  },
);

// Authenticated Media Streaming (checks Bearer token + participant/admin authorization)
app.get('/api/media/:mediaId', (req, res) => {
  const session = getSessionFromToken(extractBearer(req));
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const mediaId = String(req.params.mediaId || '').trim();
  const meta = store.media[mediaId];
  if (!meta) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }

  if (session.role !== 'admin') {
    if (!meta.isRingtone) {
      const uid = session.userId;
      const isUploader = meta.uploaderId === uid;
      const allowedMessage = store.messages.some(
        (m) =>
          m.mediaId === mediaId &&
          !m.isDeleted &&
          (m.senderId === uid || m.receiverId === uid),
      );
      if (!isUploader && !allowedMessage) {
        res.status(403).json({ error: 'Not authorized to view this media.' });
        return;
      }
    }
  }

  const resolvedPath = path.resolve(UPLOAD_DIR, meta.filename);
  if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
    res.status(404).json({ error: 'Media file missing.' });
    return;
  }

  res.setHeader('Content-Type', meta.mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(resolvedPath);
});

// Upload Custom Ringtone (User or Admin)
app.post(
  '/api/ringtones/upload',
  express.raw({ type: '*/*', limit: MAX_RINGTONE_BYTES }),
  (req, res) => {
    const session = getSessionFromToken(extractBearer(req));
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawMime = String(req.headers['x-media-mime'] || req.headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const spec = ALLOWED_RINGTONE_MIMES[rawMime];
    if (!spec) {
      res.status(400).json({ error: 'Upload an MP3, WAV, OGG, M4A, or WebM audio file.' });
      return;
    }
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      res.status(400).json({ error: 'Empty ringtone file.' });
      return;
    }
    if (body.length > MAX_RINGTONE_BYTES) {
      res.status(413).json({ error: 'Ringtone must be 8 MB or smaller.' });
      return;
    }

    const mediaId = newId('rng');
    const safeFilename = `${mediaId}.${spec.ext}`;
    const resolvedPath = path.resolve(UPLOAD_DIR, safeFilename);
    if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid destination.' });
      return;
    }
    ensureDir();
    fs.writeFileSync(resolvedPath, body, { mode: 0o600 });

    const originalName = String(req.headers['x-media-name'] || safeFilename)
      .replace(/[^a-zA-Z0-9._\- ]/g, '')
      .slice(0, 80);

    const meta: StoredMediaMeta = {
      mediaId,
      filename: safeFilename,
      mime: rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime === 'audio/x-wav' ? 'audio/wav' : rawMime,
      mediaType: 'audio',
      uploaderId: session.role === 'admin' ? 'admin' : session.userId || 'unknown',
      originalName: originalName || safeFilename,
      size: body.length,
      createdAt: new Date().toISOString(),
      isRingtone: true,
    };
    store.media[mediaId] = meta;
    scheduleSave();
    res.status(201).json({ ringtoneId: `custom:${mediaId}`, mediaId, originalName: meta.originalName });
  },
);

app.get('/api/conversations/:peerId/messages', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const peerId = String(req.params.peerId || '').trim();
  if (!store.users[peerId]) {
    res.status(404).json({ error: 'Contact not found.' });
    return;
  }

  const convId = makeConversationId(me.userId, peerId);
  const pref = me.chatPrefs?.[peerId];
  const now = new Date().toISOString();
  let newlyRead = false;

  const list = store.messages
    .filter(
      (m) =>
        m.conversationId === convId &&
        (!pref?.clearedAt || m.sentAt > pref.clearedAt) &&
        !m.deletedFor?.includes(me.userId),
    )
    .slice(-300)
    .map((m) => {
      if (m.receiverId === me.userId && !m.readAt && !m.isDeleted) {
        m.readAt = now;
        newlyRead = true;
      }
      return maskMessageForUser(m);
    });

  if (newlyRead) {
    scheduleSave();
    sendToUser(peerId, { type: 'message:read_receipt', byUserId: me.userId, conversationId: convId, readAt: now });
  }

  res.json({ messages: list });
});

app.post('/api/messages', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const receiverId = typeof req.body?.receiverId === 'string' ? req.body.receiverId.trim() : '';
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const mediaId = typeof req.body?.mediaId === 'string' ? req.body.mediaId.trim() : '';
  const mediaDurationSec =
    typeof req.body?.mediaDurationSec === 'number' && Number.isFinite(req.body.mediaDurationSec)
      ? Math.max(0, Math.min(3600, Math.round(req.body.mediaDurationSec)))
      : undefined;

  if (!receiverId || receiverId === me.userId || !store.users[receiverId]) {
    res.status(400).json({ error: 'Valid recipient required.' });
    return;
  }

  let mediaMeta: StoredMediaMeta | undefined;
  if (mediaId) {
    mediaMeta = store.media[mediaId];
    if (!mediaMeta || mediaMeta.uploaderId !== me.userId || mediaMeta.isRingtone) {
      res.status(400).json({ error: 'Invalid media attachment.' });
      return;
    }
  }

  if (!mediaMeta && (!text || text.length > 2000)) {
    res.status(400).json({ error: 'Message must be between 1 and 2000 characters.' });
    return;
  }
  if (text.length > 2000) {
    res.status(400).json({ error: 'Caption must be 2000 characters or fewer.' });
    return;
  }

  const message: StoredMessage = {
    messageId: newId('msg'),
    conversationId: makeConversationId(me.userId, receiverId),
    senderId: me.userId,
    receiverId,
    text,
    mediaType: mediaMeta ? mediaMeta.mediaType : 'text',
    mediaId: mediaMeta?.mediaId,
    mediaMime: mediaMeta?.mime,
    mediaName: mediaMeta?.originalName,
    mediaDurationSec: mediaMeta?.mediaType === 'audio' ? mediaDurationSec : undefined,
    isDeleted: false,
    sentAt: new Date().toISOString(),
  };

  store.messages.push(message);
  if (store.messages.length > MAX_MESSAGES) {
    store.messages = store.messages.slice(-MAX_MESSAGES);
  }
  me.lastSeen = message.sentAt;
  scheduleSave();

  const userPayload = maskMessageForUser(message);
  sendToUser(me.userId, {
    type: 'message:new',
    message: userPayload,
    senderProfile: toPublicUser(me),
  });
  sendToUser(receiverId, {
    type: 'message:new',
    message: userPayload,
    senderProfile: toPublicUser(me),
  });
  broadcastToAdmins({ type: 'admin:message_new', message: messageForAdmin(message) });
  logActivity(
    me.userId,
    'message_sent',
    mediaMeta
      ? `${me.userId} sent a ${mediaMeta.mediaType} to ${receiverId}${text ? `: "${text.slice(0, 50)}"` : ''}`
      : `${me.userId} sent a message to ${receiverId}: "${text.slice(0, 60)}${text.length > 60 ? '...' : ''}"`,
  );

  res.status(201).json({ message: userPayload });
});

app.post('/api/messages/:messageId/edit', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const messageId = String(req.params.messageId || '');
  const nextText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';

  if (!nextText || nextText.length > 2000) {
    res.status(400).json({ error: 'Edited message must be 1 to 2000 characters.' });
    return;
  }

  const msg = store.messages.find((m) => m.messageId === messageId);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  if (msg.senderId !== me.userId) {
    res.status(403).json({ error: 'You can only edit your own messages.' });
    return;
  }
  if (msg.isDeleted) {
    res.status(400).json({ error: 'Cannot edit a deleted message.' });
    return;
  }

  if (msg.text !== nextText) {
    const editedAt = new Date().toISOString();
    if (!msg.editHistory) msg.editHistory = [];
    msg.editHistory.push({ text: msg.text, editedAt });
    msg.text = nextText;
    msg.isEdited = true;
    msg.editedAt = editedAt;
    scheduleSave();

    const userPayload = maskMessageForUser(msg);
    sendToUser(msg.senderId, { type: 'message:edited', message: userPayload });
    sendToUser(msg.receiverId, { type: 'message:edited', message: userPayload });
    broadcastToAdmins({ type: 'admin:message_edited', message: messageForAdmin(msg) });
    logActivity(
      me.userId,
      'message_sent',
      `${me.userId} edited a message to ${msg.receiverId}: "${nextText.slice(0, 60)}"`,
    );
  }

  res.json({ message: maskMessageForUser(msg) });
});

app.post('/api/messages/:messageId/delete', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  if (!store.settings.allowMessageDelete) {
    res.status(403).json({ error: 'Message deletion is currently disabled by admin.' });
    return;
  }

  const messageId = String(req.params.messageId || '');
  const msg = store.messages.find((m) => m.messageId === messageId);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  if (msg.senderId !== me.userId) {
    res.status(403).json({ error: 'You can only delete your own messages.' });
    return;
  }
  if (!msg.isDeleted) {
    msg.isDeleted = true;
    msg.deletedBy = me.userId;
    msg.deletedAt = new Date().toISOString();
    scheduleSave();

    const masked = maskMessageForUser(msg);
    sendToUser(msg.senderId, { type: 'message:deleted', message: masked });
    sendToUser(msg.receiverId, { type: 'message:deleted', message: masked });
    broadcastToAdmins({ type: 'admin:message_deleted', message: messageForAdmin(msg) });
    logActivity(
      me.userId,
      'message_deleted',
      `${me.userId} deleted a message to ${msg.receiverId} (original preserved for admin)`,
    );
  }

  res.json({ message: maskMessageForUser(msg) });
});

app.post('/api/messages/:messageId/delete-for-me', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const messageId = String(req.params.messageId || '');
  const msg = store.messages.find((m) => m.messageId === messageId);
  if (!msg) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  if (msg.senderId !== me.userId && msg.receiverId !== me.userId) {
    res.status(403).json({ error: 'Not authorized to delete this message.' });
    return;
  }
  if (!msg.deletedFor) msg.deletedFor = [];
  if (!msg.deletedFor.includes(me.userId)) {
    msg.deletedFor.push(me.userId);
    scheduleSave();
    sendToUser(me.userId, { type: 'message:deleted_for_me', messageId: msg.messageId });
    logActivity(
      me.userId,
      'message_deleted',
      `${me.userId} deleted a message for themselves (still visible to peer & admin)`,
    );
  }
  res.json({ ok: true, messageId: msg.messageId });
});

app.get('/api/calls', requireUser, (req, res) => {
  const me = (req as Request & { sessionUser?: StoredUser }).sessionUser!;
  const myCalls = store.calls
    .filter((c) => c.callerId === me.userId || c.calleeId === me.userId)
    .slice(0, 100);
  res.json({ calls: myCalls });
});

// ===== Hidden Admin Auth Routes =====
app.get('/api/admin/status', (_req, res) => {
  res.json({
    needsSetup: isAdminSetupRequired(),
    usesEnvEmail: envAdminEmail().length > 0,
  });
});

app.post('/api/admin/setup', (req, res) => {
  if (!isAdminSetupRequired()) {
    res.status(403).json({ error: 'Admin access is already configured.' });
    return;
  }
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
  if (passcode.length < 6 || passcode.length > 128) {
    res.status(400).json({ error: 'Choose an admin passcode between 6 and 128 characters.' });
    return;
  }
  store.adminPasswordHash = hashPassword(passcode);
  persistStoreNow();
  const token = issueSession('admin');
  logActivity('admin', 'settings_updated', 'Admin passcode initialized on first setup');
  res.status(201).json({ token });
});

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`admin:${ip}`)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
    return;
  }
  if (isAdminSetupRequired()) {
    res.status(400).json({ error: 'Please complete first-time admin setup.' });
    return;
  }

  const submittedEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const submittedPass = typeof req.body?.passcode === 'string' ? req.body.passcode : '';

  const configuredEmail = envAdminEmail();
  if (configuredEmail && !constantTimeCompareString(submittedEmail, configuredEmail)) {
    logActivity('admin_probe', 'login_failed', 'Failed admin sign-in attempt (email mismatch)');
    res.status(401).json({ error: 'Invalid admin credentials.' });
    return;
  }

  const configuredPass = envAdminPasscode();
  let passValid = false;
  if (configuredPass) {
    passValid = constantTimeCompareString(submittedPass, configuredPass);
  } else if (store.adminPasswordHash) {
    passValid = verifyPassword(submittedPass, store.adminPasswordHash);
  }

  if (!passValid) {
    logActivity('admin_probe', 'login_failed', 'Failed admin sign-in attempt');
    res.status(401).json({ error: 'Invalid admin credentials.' });
    return;
  }

  const token = issueSession('admin');
  logActivity('admin', 'login', 'Administrator opened Admin Panel');
  res.json({ token });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = extractBearer(req);
  if (token) sessions.delete(token);
  res.json({ ok: true });
});

app.post('/api/admin/change-password', requireAdmin, (req, res) => {
  const nextPass = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
  if (nextPass.length < 6 || nextPass.length > 128) {
    res.status(400).json({ error: 'New admin passcode must be 6 to 128 characters.' });
    return;
  }
  store.adminPasswordHash = hashPassword(nextPass);
  persistStoreNow();
  logActivity('admin', 'settings_updated', 'Admin passcode updated');
  res.json({ ok: true });
});

// ===== Admin Control Panel Data Routes =====
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const users = Object.values(store.users)
    .map(toPublicUser)
    .sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

  const convMap = new Map<
    string,
    {
      conversationId: string;
      participantIds: [string, string];
      totalMessages: number;
      deletedCount: number;
      lastMessageAt: string;
      lastMessageText: string;
      lastMessageIsDeleted: boolean;
    }
  >();

  for (const m of store.messages) {
    const existing = convMap.get(m.conversationId);
    const pair: [string, string] = [m.senderId, m.receiverId].sort() as [string, string];
    if (!existing) {
      convMap.set(m.conversationId, {
        conversationId: m.conversationId,
        participantIds: pair,
        totalMessages: 1,
        deletedCount: m.isDeleted ? 1 : 0,
        lastMessageAt: m.sentAt,
        lastMessageText: m.text,
        lastMessageIsDeleted: m.isDeleted,
      });
    } else {
      existing.totalMessages += 1;
      if (m.isDeleted) existing.deletedCount += 1;
      if (m.sentAt >= existing.lastMessageAt) {
        existing.lastMessageAt = m.sentAt;
        existing.lastMessageText = m.text;
        existing.lastMessageIsDeleted = m.isDeleted;
      }
    }
  }

  const conversations = Array.from(convMap.values()).sort((a, b) =>
    b.lastMessageAt.localeCompare(a.lastMessageAt),
  );

  res.json({
    stats: buildAdminStats(),
    users,
    conversations,
    messages: store.messages.slice(-500).map(messageForAdmin),
    deletedMessages: store.messages.filter((m) => m.isDeleted).slice(-300).reverse().map(messageForAdmin),
    mediaGallery: store.messages
      .filter((m) => Boolean(m.mediaId && m.mediaType && m.mediaType !== 'text'))
      .slice(-300)
      .reverse()
      .map(messageForAdmin),
    calls: store.calls.slice(0, 200),
    activities: store.activities.slice(0, 300),
    settings: store.settings,
  });
});

app.post('/api/admin/users', requireAdmin, (req, res) => {
  const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 60) : '';
  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().replace(/^@+/, '').toLowerCase() : '';
  const mobile = typeof req.body?.mobile === 'string' ? req.body.mobile.trim().slice(0, 24) : '';
  const avatarUrl = sanitizeAvatarUrl(req.body?.avatarUrl);

  if (!USER_ID_REGEX.test(userId)) {
    res.status(400).json({ error: 'User ID must be 3–40 characters (letters, numbers, _ or -).' });
    return;
  }
  if (store.users[userId]) {
    res.status(409).json({ error: 'A user with this ID already exists.' });
    return;
  }
  if (password.length < 4 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 4 characters.' });
    return;
  }
  const finalName = name || userId;
  const finalUsername = rawUsername || userId.toLowerCase().replace(/[^a-z0-9_.]/g, '_');
  if (!USERNAME_REGEX.test(finalUsername)) {
    res.status(400).json({ error: 'Username must be 2–32 characters (letters, numbers, _, .).' });
    return;
  }

  const now = new Date().toISOString();
  const user: StoredUser = {
    userId,
    passwordHash: hashPassword(password),
    name: finalName,
    username: finalUsername,
    mobile,
    avatarUrl,
    isActive: true,
    lastSeen: now,
    createdAt: now,
    updatedAt: now,
  };

  store.users[userId] = user;
  persistStoreNow();

  const pub = toPublicUser(user);
  logActivity('admin', 'user_created', `Created user account "${userId}" (${finalName})`);
  // Do NOT broadcast newly created users to all users — users find each other by username search
  broadcastToAdmins({ type: 'user:created', user: pub });
  res.status(201).json({ user: pub });
});

app.patch('/api/admin/users/:userId', requireAdmin, (req, res) => {
  const userId = String(req.params.userId || '').trim();
  const user = store.users[userId];
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const changes: string[] = [];
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    user.name = req.body.name.trim().slice(0, 60);
    changes.push('name');
  }
  if (typeof req.body?.mobile === 'string') {
    user.mobile = req.body.mobile.trim().slice(0, 24);
    changes.push('mobile');
  }
  if (typeof req.body?.username === 'string') {
    const cleaned = req.body.username.trim().replace(/^@+/, '').toLowerCase();
    if (USERNAME_REGEX.test(cleaned)) {
      user.username = cleaned;
      changes.push('username');
    }
  }
  if (typeof req.body?.avatarUrl === 'string') {
    user.avatarUrl = sanitizeAvatarUrl(req.body.avatarUrl);
    changes.push('avatar');
  }
  if (typeof req.body?.isActive === 'boolean') {
    user.isActive = req.body.isActive;
    changes.push(req.body.isActive ? 'activated' : 'suspended');
    if (!user.isActive) {
      revokeUserSessions(userId);
      const set = userSockets.get(userId);
      if (set) {
        for (const ws of set) {
          sendJson(ws, { type: 'session:revoked', reason: 'Your account was suspended by admin.' });
          ws.close();
        }
      }
    }
  }
  if (typeof req.body?.newPassword === 'string' && req.body.newPassword.length > 0) {
    if (req.body.newPassword.length < 4) {
      res.status(400).json({ error: 'New password must be at least 4 characters.' });
      return;
    }
    user.passwordHash = hashPassword(req.body.newPassword);
    changes.push('password reset');
  }

  user.updatedAt = new Date().toISOString();
  persistStoreNow();
  logActivity('admin', 'user_updated', `Updated user "${userId}" (${changes.join(', ') || 'no changes'})`);
  const pub = toPublicUser(user);
  broadcastToAllUsers({ type: 'user:updated', user: pub });
  broadcastToAdmins({ type: 'user:updated', user: pub });
  res.json({ user: pub });
});

app.delete('/api/admin/users/:userId', requireAdmin, (req, res) => {
  const userId = String(req.params.userId || '').trim();
  if (!store.users[userId]) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  revokeUserSessions(userId);
  const set = userSockets.get(userId);
  if (set) {
    for (const ws of set) {
      sendJson(ws, { type: 'session:revoked', reason: 'Your account was removed by admin.' });
      ws.close();
    }
  }
  delete store.users[userId];
  persistStoreNow();
  logActivity('admin', 'user_deleted', `Deleted user account "${userId}"`);
  broadcastToAllUsers({ type: 'user:deleted', userId });
  broadcastToAdmins({ type: 'user:deleted', userId });
  res.json({ ok: true });
});

app.patch('/api/admin/settings', requireAdmin, (req, res) => {
  if (typeof req.body?.allowSelfRegister === 'boolean') store.settings.allowSelfRegister = req.body.allowSelfRegister;
  if (typeof req.body?.allowNameChange === 'boolean') store.settings.allowNameChange = req.body.allowNameChange;
  if (typeof req.body?.allowMobileChange === 'boolean') store.settings.allowMobileChange = req.body.allowMobileChange;
  if (typeof req.body?.allowMessageDelete === 'boolean') store.settings.allowMessageDelete = req.body.allowMessageDelete;
  if (typeof req.body?.allowAvatarChange === 'boolean') store.settings.allowAvatarChange = req.body.allowAvatarChange;
  if (typeof req.body?.defaultRingtone === 'string') {
    const safeTone = sanitizeRingtone(req.body.defaultRingtone);
    if (safeTone) store.settings.defaultRingtone = safeTone;
  }
  persistStoreNow();
  logActivity('admin', 'settings_updated', 'Updated app user control policies');
  broadcastToAllUsers({ type: 'settings:updated', settings: store.settings });
  broadcastToAdmins({ type: 'settings:updated', settings: store.settings });
  res.json({ settings: store.settings });
});

app.delete('/api/admin/activities', requireAdmin, (_req, res) => {
  store.activities = [];
  persistStoreNow();
  res.json({ ok: true });
});

// ===== HTTP Server + WebSocket Signaling & Live Presence =====
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const activeCallTimers = new Map<string, NodeJS.Timeout>();

function finalizeCall(callId: string, status: CallStatus) {
  const existingTimer = activeCallTimers.get(callId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    activeCallTimers.delete(callId);
  }
  const call = store.calls.find((c) => c.callId === callId);
  if (!call) return;
  if (call.status === 'ended' || call.status === 'missed' || call.status === 'rejected') return;

  const now = new Date().toISOString();
  call.status = status;
  call.endedAt = now;
  if (call.answeredAt && status === 'ended') {
    call.durationSec = Math.max(
      0,
      Math.round((new Date(now).getTime() - new Date(call.answeredAt).getTime()) / 1000),
    );
  }
  scheduleSave();
  broadcastToAdmins({ type: 'admin:call_updated', call });
  if (status === 'missed') {
    logActivity(call.callerId, 'call_missed', `Missed ${call.callType} call from ${call.callerId} to ${call.calleeId}`);
  } else {
    logActivity(
      call.callerId,
      'call_ended',
      `${call.callType === 'video' ? 'Video' : 'Voice'} call ${status} (${call.callerId} <-> ${call.calleeId}, ${call.durationSec}s)`,
    );
  }
}

wss.on('connection', (ws: ClientSocket) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = String(data.type || '');

    if (type === 'auth') {
      const token = typeof data.token === 'string' ? data.token : '';
      const session = getSessionFromToken(token);
      if (!session) {
        sendJson(ws, { type: 'auth:error', error: 'Invalid session' });
        ws.close();
        return;
      }

      ws.role = session.role;
      ws.sessionToken = session.token;

      if (session.role === 'admin') {
        adminSockets.add(ws);
        sendJson(ws, { type: 'auth:ok', role: 'admin' });
        return;
      }

      if (session.userId) {
        ws.userId = session.userId;
        const wasOffline = !isUserOnline(session.userId);
        if (!userSockets.has(session.userId)) {
          userSockets.set(session.userId, new Set());
        }
        userSockets.get(session.userId)!.add(ws);
        const now = new Date().toISOString();
        if (store.users[session.userId]) {
          store.users[session.userId].lastSeen = now;
        }
        sendJson(ws, { type: 'auth:ok', role: 'user', userId: session.userId });

        if (wasOffline) {
          broadcastToAllUsers({
            type: 'presence:update',
            userId: session.userId,
            isOnline: true,
            lastSeen: now,
          });
          broadcastToAdmins({
            type: 'presence:update',
            userId: session.userId,
            isOnline: true,
            lastSeen: now,
          });
        }
      }
      return;
    }

    if (ws.role !== 'user' || !ws.userId) return;
    const myId = ws.userId;

    if (type === 'typing') {
      const peerId = typeof data.peerId === 'string' ? data.peerId : '';
      if (peerId && store.users[peerId]) {
        sendToUser(peerId, { type: 'typing', fromUserId: myId, isTyping: Boolean(data.isTyping) });
      }
      return;
    }

    if (type === 'message:read') {
      const peerId = typeof data.peerId === 'string' ? data.peerId : '';
      if (!peerId || !store.users[peerId]) return;
      const convId = makeConversationId(myId, peerId);
      const now = new Date().toISOString();
      let updated = false;
      for (const m of store.messages) {
        if (m.conversationId === convId && m.receiverId === myId && !m.readAt && !m.isDeleted) {
          m.readAt = now;
          updated = true;
        }
      }
      if (updated) {
        scheduleSave();
        sendToUser(peerId, { type: 'message:read_receipt', byUserId: myId, conversationId: convId, readAt: now });
      }
      return;
    }

    // ===== WebRTC 1v1 Voice & Video Call Signaling =====
    if (type === 'call:offer') {
      const toUserId = typeof data.toUserId === 'string' ? data.toUserId : '';
      const callType: CallType = data.callType === 'video' ? 'video' : 'voice';
      if (!toUserId || !store.users[toUserId] || toUserId === myId) return;

      const callId = newId('call');
      const now = new Date().toISOString();
      const record: StoredCall = {
        callId,
        callerId: myId,
        calleeId: toUserId,
        callType,
        status: 'ringing',
        startedAt: now,
        durationSec: 0,
      };
      store.calls.unshift(record);
      if (store.calls.length > MAX_CALLS) {
        store.calls = store.calls.slice(0, MAX_CALLS);
      }
      scheduleSave();

      logActivity(myId, 'call_started', `${myId} started a ${callType} call with ${toUserId}`);
      broadcastToAdmins({ type: 'admin:call_updated', call: record });
      sendToUser(myId, { type: 'call:created', callId, toUserId, callType });

      // Auto-miss after 45s if unanswered
      const timer = setTimeout(() => {
        const c = store.calls.find((x) => x.callId === callId);
        if (c && c.status === 'ringing') {
          finalizeCall(callId, 'missed');
          sendToUser(myId, { type: 'call:ended', callId, reason: 'missed' });
          sendToUser(toUserId, { type: 'call:ended', callId, reason: 'missed' });
        }
      }, 45_000);
      activeCallTimers.set(callId, timer);

      if (!isUserOnline(toUserId)) {
        sendToUser(myId, { type: 'call:peer_offline', callId, toUserId });
        finalizeCall(callId, 'missed');
        return;
      }

      sendToUser(toUserId, {
        type: 'call:incoming',
        callId,
        fromUserId: myId,
        fromName: store.users[myId]?.name || myId,
        fromAvatar: store.users[myId]?.avatarUrl || '',
        callType,
        offer: data.offer,
      });
      return;
    }

    if (type === 'call:answer') {
      const callId = typeof data.callId === 'string' ? data.callId : '';
      const toUserId = typeof data.toUserId === 'string' ? data.toUserId : '';
      const call = store.calls.find((c) => c.callId === callId);
      if (call && call.status === 'ringing') {
        const timer = activeCallTimers.get(callId);
        if (timer) {
          clearTimeout(timer);
          activeCallTimers.delete(callId);
        }
        call.status = 'answered';
        call.answeredAt = new Date().toISOString();
        scheduleSave();
        broadcastToAdmins({ type: 'admin:call_updated', call });
      }
      if (toUserId) {
        sendToUser(toUserId, { type: 'call:answered', callId, fromUserId: myId, answer: data.answer });
      }
      return;
    }

    if (type === 'call:ice') {
      const toUserId = typeof data.toUserId === 'string' ? data.toUserId : '';
      if (toUserId) {
        sendToUser(toUserId, {
          type: 'call:ice',
          callId: data.callId,
          fromUserId: myId,
          candidate: data.candidate,
        });
      }
      return;
    }

    if (type === 'call:reject') {
      const callId = typeof data.callId === 'string' ? data.callId : '';
      const toUserId = typeof data.toUserId === 'string' ? data.toUserId : '';
      if (callId) finalizeCall(callId, 'rejected');
      if (toUserId) sendToUser(toUserId, { type: 'call:ended', callId, reason: 'rejected' });
      return;
    }

    if (type === 'call:end') {
      const callId = typeof data.callId === 'string' ? data.callId : '';
      const toUserId = typeof data.toUserId === 'string' ? data.toUserId : '';
      const call = store.calls.find((c) => c.callId === callId);
      if (call) {
        finalizeCall(callId, call.answeredAt ? 'ended' : 'missed');
      }
      if (toUserId) sendToUser(toUserId, { type: 'call:ended', callId, reason: 'ended' });
      return;
    }
  });

  ws.on('close', () => {
    adminSockets.delete(ws);
    if (ws.userId) {
      const set = userSockets.get(ws.userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(ws.userId);
          const now = new Date().toISOString();
          if (store.users[ws.userId]) {
            store.users[ws.userId].lastSeen = now;
            scheduleSave();
          }
          broadcastToAllUsers({
            type: 'presence:update',
            userId: ws.userId,
            isOnline: false,
            lastSeen: now,
          });
          broadcastToAdmins({
            type: 'presence:update',
            userId: ws.userId,
            isOnline: false,
            lastSeen: now,
          });
        }
      }
    }
  });
});

// Heartbeat to prune dead sockets cleanly
const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    const cs = client as ClientSocket;
    if (cs.isAlive === false) {
      cs.terminate();
      continue;
    }
    cs.isAlive = false;
    cs.ping();
  }
}, 30_000);

wss.on('close', () => clearInterval(heartbeat));

// ===== Vite Middleware (Dev) or Static Dist (Prod) =====
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PREMKORI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

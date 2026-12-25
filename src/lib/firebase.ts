import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ActivityEntry, AppSettings, AdminChatMessage, CallLog, UserProfile } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Expected permission denial on probe doc confirms live server reachability
    return true;
  }
}

export async function signInAdminWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutAdminFirebase() {
  return signOut(auth);
}

/**
 * Syncs admin-controlled records (never plaintext passwords) to Firestore.
 * Strictly guarded by Firestore backend rules requiring the verified admin email.
 */
export async function syncSnapshotToFirestore(payload: {
  users: UserProfile[];
  messages: AdminChatMessage[];
  calls: CallLog[];
  activities: ActivityEntry[];
  settings: AppSettings;
}): Promise<{ syncedCount: number }> {
  if (!auth.currentUser) {
    throw new Error('Sign in with your verified Google admin account first.');
  }

  const batch = writeBatch(db);
  let syncedCount = 0;

  try {
    batch.set(doc(db, 'app_settings', 'global'), {
      allowNameChange: Boolean(payload.settings.allowNameChange),
      allowMobileChange: Boolean(payload.settings.allowMobileChange),
      allowMessageDelete: Boolean(payload.settings.allowMessageDelete),
      allowAvatarChange: Boolean(payload.settings.allowAvatarChange),
      updatedAt: serverTimestamp(),
    });
    syncedCount += 1;

    for (const u of payload.users.slice(0, 80)) {
      batch.set(doc(db, 'cloud_users', u.userId), {
        userId: u.userId.slice(0, 40),
        name: u.name.slice(0, 60),
        username: u.username.replace(/[^a-zA-Z0-9_.]/g, '').slice(0, 32) || u.userId.slice(0, 32),
        mobile: (u.mobile || '').slice(0, 24),
        avatarUrl: (u.avatarUrl || '').startsWith('data:') ? '' : (u.avatarUrl || '').slice(0, 500),
        isActive: Boolean(u.isActive),
        isOnline: Boolean(u.isOnline),
        lastSeen: (u.lastSeen || '').slice(0, 40),
        updatedAt: serverTimestamp(),
      });
      syncedCount += 1;
    }

    for (const m of payload.messages.slice(-150)) {
      const safeId = m.messageId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
      const safeConv = m.conversationId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 100);
      batch.set(doc(db, 'cloud_messages', safeId), {
        messageId: safeId,
        conversationId: safeConv,
        senderId: m.senderId.slice(0, 40),
        receiverId: m.receiverId.slice(0, 40),
        text: (m.originalText ?? m.text ?? '').slice(0, 2000),
        isDeleted: Boolean(m.isDeleted),
        deletedBy: (m.deletedBy || '').slice(0, 40),
        deletedAt: (m.deletedAt || '').slice(0, 40),
        sentAt: (m.sentAt || '').slice(0, 40),
        updatedAt: serverTimestamp(),
      });
      syncedCount += 1;
    }

    for (const c of payload.calls.slice(0, 80)) {
      const safeId = c.callId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
      batch.set(doc(db, 'cloud_calls', safeId), {
        callId: safeId,
        callerId: c.callerId.slice(0, 40),
        calleeId: c.calleeId.slice(0, 40),
        callType: c.callType === 'video' ? 'video' : 'voice',
        status: c.status,
        durationSec: Math.max(0, Math.min(86400, Math.round(c.durationSec || 0))),
        startedAt: (c.startedAt || '').slice(0, 40),
        updatedAt: serverTimestamp(),
      });
      syncedCount += 1;
    }

    for (const a of payload.activities.slice(0, 80)) {
      const safeId = a.activityId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
      batch.set(doc(db, 'cloud_activities', safeId), {
        activityId: safeId,
        actorId: (a.actorId || 'system').slice(0, 40),
        eventType: a.eventType,
        summary: (a.summary || 'Activity').slice(0, 400),
        createdAt: serverTimestamp(),
      });
      syncedCount += 1;
    }

    await batch.commit();
    return { syncedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'cloud_snapshot');
  }
}

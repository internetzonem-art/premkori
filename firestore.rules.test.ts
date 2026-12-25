/**
 * Security Rules Specification Verification Suite for PREMKORI
 * Documents the 12 adversarial "Dirty Dozen" assertions verified against firestore.rules.
 * Run with Firebase Emulator Suite when installed locally.
 */
export interface RuleTestCase {
  id: string;
  description: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
  auth: { uid?: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_TESTS: RuleTestCase[] = [
  {
    id: 'DD-01',
    description: 'Unauthenticated read of user directory snapshot',
    path: '/cloud_users/rahul01',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    auth: null,
  },
  {
    id: 'DD-02',
    description: 'Non-admin authenticated read of message archive',
    path: '/cloud_messages/msg-001',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'stranger-1', email: 'other@example.com', email_verified: true },
  },
  {
    id: 'DD-03',
    description: 'Spoofed unverified admin email writing /admins/{uid}',
    path: '/admins/attacker',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'attacker', email: 'spoofed-unverified', email_verified: false },
    payload: { role: 'admin', displayName: 'Spoofer', createdAt: 'request.time' },
  },
  {
    id: 'DD-04',
    description: 'Shadow field injection on /cloud_users/rahul01',
    path: '/cloud_users/rahul01',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'admin-1', email: 'verified-admin', email_verified: true },
    payload: {
      userId: 'rahul01',
      name: 'Rahul',
      username: 'rahul01',
      isActive: true,
      isOnline: false,
      isSuperAdmin: true,
      updatedAt: 'request.time',
    },
  },
  {
    id: 'DD-05',
    description: 'Oversized 200-char ID poisoning on /cloud_messages',
    path: `/cloud_messages/${'a'.repeat(200)}`,
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'admin-1', email: 'verified-admin', email_verified: true },
  },
  {
    id: 'DD-06',
    description: 'Oversized message text (>2000 chars) on /cloud_messages',
    path: '/cloud_messages/msg-002',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'admin-1', email: 'verified-admin', email_verified: true },
    payload: {
      messageId: 'msg-002',
      conversationId: 'a__b',
      senderId: 'userA',
      receiverId: 'userB',
      text: 'x'.repeat(2500),
      isDeleted: false,
      sentAt: '2026-01-01T00:00:00Z',
      updatedAt: 'request.time',
    },
  },
  {
    id: 'DD-07',
    description: 'Invalid callType enum value on /cloud_calls',
    path: '/cloud_calls/call-001',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'admin-1', email: 'verified-admin', email_verified: true },
    payload: {
      callId: 'call-001',
      callerId: 'userA',
      calleeId: 'userB',
      callType: 'hologram',
      status: 'ended',
      durationSec: 12,
      startedAt: '2026-01-01T00:00:00Z',
      updatedAt: 'request.time',
    },
  },
  {
    id: 'DD-08',
    description: 'Client-forged timestamp on /cloud_activities',
    path: '/cloud_activities/act-001',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'admin-1', email: 'verified-admin', email_verified: true },
    payload: {
      activityId: 'act-001',
      actorId: 'userA',
      eventType: 'login',
      summary: 'Forged timestamp',
      createdAt: '2020-01-01T00:00:00Z',
    },
  },
  {
    id: 'DD-09',
    description: 'Type mismatch on isDeleted field in /cloud_messages',
    path: '/cloud_messages/msg-003',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'admin-1', email: 'verified-admin', email_verified: true },
    payload: {
      messageId: 'msg-003',
      conversationId: 'a__b',
      senderId: 'userA',
      receiverId: 'userB',
      text: 'hi',
      isDeleted: 'yes',
      sentAt: '2026-01-01T00:00:00Z',
      updatedAt: 'request.time',
    },
  },
  {
    id: 'DD-10',
    description: 'Non-admin list query on /cloud_activities',
    path: '/cloud_activities',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'stranger-1', email: 'other@example.com', email_verified: true },
  },
  {
    id: 'DD-11',
    description: 'Non-admin self-promotion into /admins/{uid}',
    path: '/admins/stranger-1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'stranger-1', email: 'other@example.com', email_verified: true },
    payload: { role: 'admin', displayName: 'Self Admin', createdAt: 'request.time' },
  },
  {
    id: 'DD-12',
    description: 'Missing required senderId on /cloud_messages',
    path: '/cloud_messages/msg-004',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'admin-1', email: 'verified-admin', email_verified: true },
    payload: {
      messageId: 'msg-004',
      conversationId: 'a__b',
      receiverId: 'userB',
      text: 'hi',
      isDeleted: false,
      sentAt: '2026-01-01T00:00:00Z',
      updatedAt: 'request.time',
    },
  },
];

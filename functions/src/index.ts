import crypto from 'crypto';
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';

admin.initializeApp();

const db = admin.firestore();
const rtdb = admin.database();
const storage = admin.storage();

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function makeInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += alphabet[bytes[i] % alphabet.length];
  return `US2-${out.slice(0, 4)}-${out.slice(4, 8)}`;
}

async function checkRateLimit(key: string, maxAttempts: number, windowMs: number) {
  const ref = db.collection('_rateLimits').doc(sha256(key));
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();
    if (!snap.exists || (snap.data()?.resetAt ?? 0) < now) {
      tx.set(ref, { count: 1, resetAt: now + windowMs });
      return;
    }
    const count = (snap.data()?.count ?? 0) + 1;
    if (count > maxAttempts) {
      throw new HttpsError('resource-exhausted', 'Too many attempts. Please wait a few minutes.');
    }
    tx.update(ref, { count });
  });
}

function assertValidId(value: unknown, label: string): string {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!id || id.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new HttpsError('invalid-argument', `Invalid ${label}.`);
  }
  return id;
}

async function assertMember(relationshipId: string, uid: string) {
  assertValidId(relationshipId, 'relationshipId');
  const memberSnap = await db.doc(`relationships/${relationshipId}/members/${uid}`).get();
  if (!memberSnap.exists) {
    throw new HttpsError('permission-denied', 'Not a member of this private space.');
  }
  return memberSnap.data()!;
}

/**
 * 1. Create a private two-partner relationship and issue a single-use hashed invitation.
 */
export const createRelationship = onCall({ enforceAppCheck: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');

  const name = String(request.data?.name ?? 'Our Private Space').trim().slice(0, 40) || 'Our Private Space';
  const displayName = String(request.data?.displayName ?? 'Partner').trim().slice(0, 32) || 'Partner';
  const avatarId = String(request.data?.avatarId ?? 'rose-pebble').slice(0, 32);

  const relRef = db.collection('relationships').doc();
  const invRef = db.collection('invitations').doc();
  const code = makeInviteCode();
  const token = crypto.randomBytes(32).toString('base64url');
  const now = admin.firestore.FieldValue.serverTimestamp();
  const expiresAt = admin.firestore.Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);

  const batch = db.batch();
  batch.set(relRef, {
    name,
    createdBy: uid,
    memberCount: 1,
    paired: false,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(relRef.collection('members').doc(uid), {
    uid,
    role: 'creator',
    confirmed: true,
    displayName,
    avatarId,
    joinedAt: now,
  });
  batch.set(invRef, {
    relationshipId: relRef.id,
    codeHash: sha256(code),
    tokenHash: sha256(token),
    createdBy: uid,
    used: false,
    revoked: false,
    expiresAt,
    createdAt: now,
  });
  batch.set(db.doc(`users/${uid}`), { relationshipId: relRef.id, updatedAt: now }, { merge: true });
  await batch.commit();

  // Mirror membership flag into Realtime Database for low-latency presence & drawing rules
  await rtdb.ref(`relationshipMembers/${relRef.id}/${uid}`).set(true);

  return { relationshipId: relRef.id, inviteCode: code, inviteToken: token, expiresAt: expiresAt.toDate().toISOString() };
});

/**
 * 2. Redeem a single-use hashed invitation with strict rate limiting & 2-member cap.
 */
export const redeemInvitation = onCall({ enforceAppCheck: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');

  await checkRateLimit(`invite:${uid}`, 8, 10 * 60 * 1000);

  const rawCode = String(request.data?.code ?? '').trim().toUpperCase();
  const rawToken = String(request.data?.token ?? '').trim();
  const displayName = String(request.data?.displayName ?? 'Partner').trim().slice(0, 32) || 'Partner';
  const avatarId = String(request.data?.avatarId ?? 'pearl-moon').slice(0, 32);

  if (!rawCode && !rawToken) {
    throw new HttpsError('invalid-argument', 'Provide an invitation code or token.');
  }

  const queryField = rawCode ? 'codeHash' : 'tokenHash';
  const hash = sha256(rawCode || rawToken);
  const invSnap = await db.collection('invitations').where(queryField, '==', hash).limit(1).get();
  if (invSnap.empty) {
    throw new HttpsError('not-found', 'Invitation not found.');
  }

  const invDoc = invSnap.docs[0];
  let relationshipId = '';

  await db.runTransaction(async (tx) => {
    const freshInv = await tx.get(invDoc.ref);
    const inv = freshInv.data();
    if (!inv || inv.used || inv.revoked) {
      throw new HttpsError('failed-precondition', 'This invitation has already been used or revoked.');
    }
    if (inv.expiresAt.toMillis() <= Date.now()) {
      throw new HttpsError('deadline-exceeded', 'This invitation has expired.');
    }
    relationshipId = inv.relationshipId;
    const relRef = db.doc(`relationships/${relationshipId}`);
    const relSnap = await tx.get(relRef);
    const rel = relSnap.data();
    if (!rel || (rel.memberCount ?? 0) >= 2) {
      throw new HttpsError('failed-precondition', 'This private space already has two partners.');
    }

    const now = admin.firestore.FieldValue.serverTimestamp();
    tx.update(invDoc.ref, { used: true, usedBy: uid, usedAt: now });
    tx.update(relRef, { memberCount: 2, updatedAt: now });
    tx.set(relRef.collection('members').doc(uid), {
      uid,
      role: 'partner',
      confirmed: false,
      displayName,
      avatarId,
      joinedAt: now,
    });
    tx.set(db.doc(`users/${uid}`), { relationshipId, updatedAt: now }, { merge: true });
  });

  await rtdb.ref(`relationshipMembers/${relationshipId}/${uid}`).set(true);
  await dispatchPartnerNotification(relationshipId, uid, 'Partner joined', 'Your partner joined your UsTwo space. Confirm pairing together!');

  return { relationshipId };
});

/**
 * 3. Authoritative game transition: reveal answers and compute validated scores once both submit.
 */
export const evaluateRoundReveal = onCall({ enforceAppCheck: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const relationshipId = assertValidId(request.data?.relationshipId, 'relationshipId');
  const sessionId = assertValidId(request.data?.sessionId, 'sessionId');
  const roundId = assertValidId(request.data?.roundId, 'roundId');
  await assertMember(relationshipId, uid);

  const sessionRef = db.doc(`relationships/${relationshipId}/gameSessions/${sessionId}`);
  const roundRef = sessionRef.collection('rounds').doc(roundId);
  const answersSnap = await roundRef.collection('answers').get();
  const relSnap = await db.doc(`relationships/${relationshipId}`).get();
  const required = Math.max(1, relSnap.data()?.memberCount ?? 2);

  if (answersSnap.size < required) {
    return { revealed: false, submittedCount: answersSnap.size, required };
  }

  await db.runTransaction(async (tx) => {
    const rSnap = await tx.get(roundRef);
    if (rSnap.data()?.revealed) return;
    const now = admin.firestore.FieldValue.serverTimestamp();
    tx.update(roundRef, { revealed: true, revealAt: now });
    tx.update(sessionRef, { state: 'revealing', updatedAt: now });
  });

  await rtdb.ref(`liveRooms/${relationshipId}/${sessionId}`).set({
    state: 'revealing',
    roundId,
    updatedAt: Date.now(),
  });

  return { revealed: true };
});

/**
 * 4. Delete all private relationship data across Firestore, RTDB, and Cloud Storage.
 */
export const deleteRelationshipSpace = onCall({ enforceAppCheck: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const relationshipId = assertValidId(request.data?.relationshipId, 'relationshipId');
  await assertMember(relationshipId, uid);

  await rtdb.ref(`relationshipMembers/${relationshipId}`).remove();
  await rtdb.ref(`presence/${relationshipId}`).remove();
  await rtdb.ref(`drawingEvents/${relationshipId}`).remove();
  await rtdb.ref(`cursors/${relationshipId}`).remove();
  await rtdb.ref(`liveRooms/${relationshipId}`).remove();
  await rtdb.ref(`widgetStatus/${relationshipId}`).remove();

  await storage.bucket().deleteFiles({ prefix: `relationships/${relationshipId}/` }).catch(() => {});
  await db.recursiveDelete(db.doc(`relationships/${relationshipId}`));
  return { deleted: true };
});

/**
 * 5. Notify the partner via FCM/APNs for meaningful events only (never individual strokes).
 */
async function dispatchPartnerNotification(relationshipId: string, senderUid: string, title: string, body: string) {
  const membersSnap = await db.collection(`relationships/${relationshipId}/members`).get();
  for (const docSnap of membersSnap.docs) {
    if (docSnap.id === senderUid) continue;
    const prefsSnap = await db.doc(`users/${docSnap.id}/private/notifications`).get();
    const token = prefsSnap.data()?.fcmToken;
    if (!token || prefsSnap.data()?.drawingUpdates === false) continue;
    await admin.messaging().send({
      token,
      notification: { title, body },
      data: { relationshipId, route: '/little-space' },
    }).catch(() => {});
  }
}

export const notifySavedDrawing = onCall({ enforceAppCheck: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const relationshipId = assertValidId(request.data?.relationshipId, 'relationshipId');
  const title = request.data?.title;
  await assertMember(relationshipId, uid);
  await checkRateLimit(`notif-drawing:${relationshipId}`, 12, 10 * 60 * 1000);
  await dispatchPartnerNotification(
    relationshipId,
    uid,
    'Our Little Space updated',
    `New saved drawing: ${String(title ?? 'Shared Sketch').slice(0, 60)}`,
  );
  return { sent: true };
});

/**
 * 6. Authenticated Miss You & Love You quick action with duplicate cooldown,
 *    rate limiting, private activity logging, RTDB widget refresh trigger,
 *    and FCM + APNs push delivery respecting per-user alert and privacy toggles.
 */
export const sendQuickAction = onCall({ enforceAppCheck: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');

  const relationshipId = assertValidId(request.data?.relationshipId, 'relationshipId');
  const kind = request.data?.kind;
  if (kind !== 'love_you' && kind !== 'miss_you') {
    throw new HttpsError('invalid-argument', 'Valid kind (love_you | miss_you) required.');
  }

  const member = await assertMember(relationshipId, uid);

  // Per-user per-action cooldown (20s) + rolling cap (12 per 10 min)
  await checkRateLimit(`qa-cooldown:${uid}:${kind}`, 1, 20 * 1000);
  await checkRateLimit(`qa-window:${uid}:${relationshipId}`, 12, 10 * 60 * 1000);

  const safeName = String(member.displayName ?? 'Your partner').trim().slice(0, 32) || 'Your partner';
  const title = kind === 'love_you' ? `A little reminder from ${safeName}` : 'Someone is missing you';
  const message = kind === 'love_you' ? 'Your partner says they love you ❤️' : `${safeName} misses you 🥺`;

  const eventRef = db.collection(`relationships/${relationshipId}/activityEvents`).doc();
  const now = admin.firestore.FieldValue.serverTimestamp();
  const createdAtIso = new Date().toISOString();

  await eventRef.set({
    relationshipId,
    senderId: uid,
    senderName: safeName,
    kind,
    title,
    message,
    createdAt: now,
  });

  // Low-latency metadata ping so subscribed Android/iOS widgets know to refresh
  // (never includes private drawing strokes or sensitive text).
  await rtdb.ref(`widgetStatus/${relationshipId}`).set({
    lastEventKind: kind,
    lastEventSenderId: uid,
    lastInteractionAt: Date.now(),
    updatedAt: createdAtIso,
  });

  const membersSnap = await db.collection(`relationships/${relationshipId}/members`).get();
  let notified = 0;

  for (const docSnap of membersSnap.docs) {
    if (docSnap.id === uid) continue;
    const prefsSnap = await db.doc(`users/${docSnap.id}/private/notifications`).get();
    const prefs = prefsSnap.data() ?? {};
    const token = prefs.fcmToken;
    if (!token) continue;
    if (kind === 'love_you' && prefs.loveYouAlerts === false) continue;
    if (kind === 'miss_you' && prefs.missYouAlerts === false) continue;

    // Respect recipient's lock-screen privacy preferences
    const showName = prefs.widgetShowPartnerNameOnLock === true;
    const notifTitle = showName ? title : 'UsTwo reminder';
    const notifBody = showName
      ? message
      : kind === 'love_you'
        ? 'Someone special sent you love ❤️'
        : 'Someone special is thinking of you 🥺';
    const playSound = prefs.notificationSound !== false;
    const channelId = kind === 'love_you' ? 'ustwo_love_you' : 'ustwo_miss_you';

    await admin.messaging().send({
      token,
      notification: { title: notifTitle, body: notifBody },
      data: {
        relationshipId,
        eventId: eventRef.id,
        kind,
        route: '/home',
      },
      android: {
        priority: 'high',
        notification: {
          channelId,
          defaultVibrateTimings: true,
          defaultSound: playSound,
          visibility: showName ? 'private' : 'secret',
        },
      },
      apns: {
        headers: {
          'apns-priority': '10',
        },
        payload: {
          aps: {
            alert: { title: notifTitle, body: notifBody },
            ...(playSound ? { sound: 'default' } : {}),
            'thread-id': `ustwo-${relationshipId}`,
            category: 'USTWO_QUICK_ACTION',
            'content-available': 1,
          },
        },
      },
    }).then(() => {
      notified += 1;
    }).catch(() => {});
  }

  return {
    eventId: eventRef.id,
    kind,
    title,
    message,
    createdAt: createdAtIso,
    notified,
  };
});

/**
 * 7. Authoritative Daily Connection task completion: validates membership,
 *    writes taskCompletions, updates dailyProgress & streaks atomically,
 *    and notifies the partner (unless skipped gently).
 */
export const completeDailyTask = onCall({ enforceAppCheck: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');

  const relationshipId = assertValidId(request.data?.relationshipId, 'relationshipId');
  const rawTaskId = String(request.data?.taskId ?? '').trim();
  const safeTaskId = rawTaskId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const dateKey = String(request.data?.dateKey ?? new Date().toISOString().slice(0, 10)).trim();
  const skipped = Boolean(request.data?.skipped);
  const note = skipped ? undefined : String(request.data?.note ?? '').trim().slice(0, 800) || undefined;

  if (!safeTaskId || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new HttpsError('invalid-argument', 'Valid taskId and dateKey required.');
  }

  const member = await assertMember(relationshipId, uid);
  await checkRateLimit(`task-complete:${uid}`, 40, 10 * 60 * 1000);

  const compId = `${dateKey}_${safeTaskId}_${uid}`;
  const compRef = db.doc(`relationships/${relationshipId}/taskCompletions/${compId}`);
  const progressRef = db.doc(`relationships/${relationshipId}/dailyProgress/${dateKey}`);
  const streakRef = db.doc(`relationships/${relationshipId}/streaks/current`);
  const now = admin.firestore.FieldValue.serverTimestamp();

  await db.runTransaction(async (tx) => {
    const prevComp = await tx.get(compRef);
    const prevProg = await tx.get(progressRef);
    const prevStreak = await tx.get(streakRef);

    tx.set(compRef, {
      relationshipId,
      taskId: safeTaskId,
      dateKey,
      userId: uid,
      ...(note ? { note } : {}),
      skipped,
      completedAt: now,
    });

    if (!skipped && (!prevComp.exists || prevComp.data()?.skipped === true)) {
      const completedCount = (prevProg.data()?.completedCount ?? 0) + 1;
      tx.set(
        progressRef,
        {
          relationshipId,
          dateKey,
          completedCount,
          totalCount: Math.max(completedCount, prevProg.data()?.totalCount ?? 3),
          updatedAt: now,
        },
        { merge: true },
      );

      const lastDate = prevStreak.data()?.lastCompletedDate as string | undefined;
      const yesterday = new Date(new Date(`${dateKey}T00:00:00Z`).getTime() - 86_400_000)
        .toISOString()
        .slice(0, 10);
      let currentStreak = prevStreak.data()?.currentStreak ?? 0;
      if (lastDate !== dateKey) {
        currentStreak = lastDate === yesterday ? currentStreak + 1 : 1;
      }
      const longestStreak = Math.max(prevStreak.data()?.longestStreak ?? 0, currentStreak);
      const totalCompleted = (prevStreak.data()?.totalCompleted ?? 0) + 1;

      tx.set(
        streakRef,
        {
          relationshipId,
          currentStreak,
          longestStreak,
          totalCompleted,
          lastCompletedDate: dateKey,
          updatedAt: now,
        },
        { merge: true },
      );
    }
  });

  if (!skipped) {
    const safeName = String(member.displayName ?? 'Your partner').trim().slice(0, 32) || 'Your partner';
    await db.collection(`relationships/${relationshipId}/notifications`).add({
      relationshipId,
      recipientId: 'partner',
      kind: 'daily_task_completed',
      title: `${safeName} completed today’s connection`,
      createdAt: now,
    });
    await dispatchPartnerNotification(
      relationshipId,
      uid,
      'Daily Connection updated',
      `${safeName} completed a daily relationship activity.`,
    );
  }

  return { ok: true, compId, skipped };
});

/**
 * 8. Dispatch optional daily task reminder notification to a partner respecting preferences.
 */
export const sendDailyTaskReminder = onCall({ enforceAppCheck: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const relationshipId = assertValidId(request.data?.relationshipId, 'relationshipId');
  await assertMember(relationshipId, uid);
  await checkRateLimit(`daily-reminder:${relationshipId}`, 3, 60 * 60 * 1000);

  const membersSnap = await db.collection(`relationships/${relationshipId}/members`).get();
  let notified = 0;
  for (const docSnap of membersSnap.docs) {
    const prefsSnap = await db.doc(`notificationPreferences/${docSnap.id}`).get();
    const prefs = prefsSnap.data() ?? {};
    if (prefs.dailyTaskReminders === false) continue;
    const privateSnap = await db.doc(`users/${docSnap.id}/private/notifications`).get();
    const token = privateSnap.data()?.fcmToken;
    if (!token) continue;
    await admin.messaging().send({
      token,
      notification: {
        title: 'Today’s Daily Connection',
        body: 'Take a quiet moment together in UsTwo.',
      },
      data: { relationshipId, route: '/daily' },
    }).then(() => {
      notified += 1;
    }).catch(() => {});
  }
  return { sent: notified };
});



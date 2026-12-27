import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { UsTwoStore } from '../server/store.ts';
import { GAMES } from '../src/shared/games.ts';

function createTempStore() {
  const tmpFile = path.join(os.tmpdir(), `ustwo-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  return {
    store: new UsTwoStore(tmpFile),
    cleanup: () => {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    },
  };
}

test('includes all 20 distinct curated games', () => {
  assert.equal(GAMES.length, 20);
  const ids = new Set(GAMES.map((g) => g.id));
  assert.equal(ids.size, 20);
});

test('enforces strict two-partner limit and single-use invitation invalidation', () => {
  const { store, cleanup } = createTempStore();
  try {
    const a = store.createAnonymousProfile({ displayName: 'Maya', avatarId: 'rose-pebble' });
    const b = store.createAnonymousProfile({ displayName: 'Noah', avatarId: 'pearl-moon' });
    const c = store.createAnonymousProfile({ displayName: 'Intruder', avatarId: 'obsidian-halo' });

    const { inviteCode } = store.createRelationship(a.profile.id, 'Maya & Noah');
    store.joinRelationshipByInvite(b.profile.id, 'ip-b', { code: inviteCode });

    // Reusing the same code must fail
    assert.throws(() => store.joinRelationshipByInvite(c.profile.id, 'ip-c', { code: inviteCode }));

    // Confirm both partners
    store.confirmPairing(b.profile.id);
    const rel = store.getRelationshipSummary(a.profile.id);
    assert.equal(rel?.members.length, 2);
    assert.equal(rel?.paired, true);

    // Regenerating invite after 2 members joined must fail
    assert.throws(() => store.regenerateInvitation(a.profile.id));
  } finally {
    cleanup();
  }
});

test('protects answer confidentiality until both partners submit and computes scores', () => {
  const { store, cleanup } = createTempStore();
  try {
    const a = store.createAnonymousProfile({ displayName: 'Maya', avatarId: 'rose-pebble' });
    const b = store.createAnonymousProfile({ displayName: 'Noah', avatarId: 'pearl-moon' });
    const { inviteCode } = store.createRelationship(a.profile.id);
    store.joinRelationshipByInvite(b.profile.id, 'ip-b', { code: inviteCode });
    store.confirmPairing(b.profile.id);

    const room = store.createRoom(a.profile.id, 'would-you-rather', 2);
    store.joinRoomByCode(b.profile.id, room.code);
    store.startRoom(a.profile.id, room.id);

    // Partner A submits first
    store.submitAnswer(a.profile.id, room.id, { choice: 'Option A' });

    // Partner B MUST NOT see Partner A's answer yet
    const viewForB = store.getRoomForUser(b.profile.id, room.id).view;
    const subA = viewForB.rounds[0].submissions.find((s) => s.userId === a.profile.id);
    assert.equal(subA?.redacted, true);
    assert.equal(subA?.payload, undefined);

    // Duplicate submission by A rejected
    assert.throws(() => store.submitAnswer(a.profile.id, room.id, { choice: 'Option B' }));

    // Partner B submits same choice -> reveals & scores 1 each
    const revealed = store.submitAnswer(b.profile.id, room.id, { choice: 'Option A' });
    assert.equal(revealed.state, 'revealing');
    assert.equal(revealed.rounds[0].revealed, true);
    assert.equal(revealed.scores[a.profile.id], 1);
    assert.equal(revealed.scores[b.profile.id], 1);
  } finally {
    cleanup();
  }
});

test('drawing stroke sync is idempotent and supports undo/redo', () => {
  const { store, cleanup } = createTempStore();
  try {
    const a = store.createAnonymousProfile({ displayName: 'Maya', avatarId: 'rose-pebble' });
    store.createRelationship(a.profile.id);

    store.addOrUpdateStroke(a.profile.id, {
      id: 'stroke-1',
      tool: 'pencil',
      color: '#e5a0b2',
      size: 4,
      points: [{ x: 0.1, y: 0.2, p: 0.5 }],
    });
    // Duplicate stroke ID does not double insert
    store.addOrUpdateStroke(a.profile.id, {
      id: 'stroke-1',
      tool: 'pencil',
      color: '#e5a0b2',
      size: 4,
      points: [{ x: 0.1, y: 0.2, p: 0.5 }, { x: 0.2, y: 0.3, p: 0.6 }],
    });
    assert.equal(store.getCanvas(a.profile.id).strokes.length, 1);

    const undone = store.undoLastStroke(a.profile.id);
    assert.equal(undone.strokeId, 'stroke-1');
    assert.equal(store.getCanvas(a.profile.id).strokes.length, 0);

    const redone = store.redoLastStroke(a.profile.id);
    assert.equal(redone.stroke?.id, 'stroke-1');
    assert.equal(store.getCanvas(a.profile.id).strokes.length, 1);
  } finally {
    cleanup();
  }
});

test('quick actions log private activity events and enforce duplicate cooldown', () => {
  const { store, cleanup } = createTempStore();
  try {
    const a = store.createAnonymousProfile({ displayName: 'Maya', avatarId: 'rose-pebble' });
    const b = store.createAnonymousProfile({ displayName: 'Noah', avatarId: 'pearl-moon' });
    const { relationship, inviteCode } = store.createRelationship(a.profile.id);
    store.joinRelationshipByInvite(b.profile.id, 'ip-b', { code: inviteCode });

    const love = store.sendQuickAction(a.profile.id, 'love_you');
    assert.equal(love.event.title, 'A little reminder from Maya');
    assert.equal(love.event.message, 'Your partner says they love you ❤️');

    // Immediate duplicate of same kind is rejected
    assert.throws(() => store.sendQuickAction(a.profile.id, 'love_you'), /Please wait/);

    // Distinct kind is allowed right away
    const miss = store.sendQuickAction(b.profile.id, 'miss_you');
    assert.equal(miss.event.title, 'Someone is missing you');
    assert.equal(miss.event.message, 'Noah misses you 🥺');

    const activity = store.listActivity(a.profile.id);
    assert.equal(activity.length, 2);

    // Deleting relationship clears activity events
    store.deleteRelationshipData(relationship.id);
    assert.equal(store.listActivity(a.profile.id).length, 0);
  } finally {
    cleanup();
  }
});

test('daily connection supports curated tasks, custom tasks, gentle skips, and streaks', () => {
  const { store, cleanup } = createTempStore();
  try {
    const a = store.createAnonymousProfile({ displayName: 'Maya', avatarId: 'rose-pebble' });
    const b = store.createAnonymousProfile({ displayName: 'Noah', avatarId: 'pearl-moon' });
    const { relationship, inviteCode } = store.createRelationship(a.profile.id);
    store.joinRelationshipByInvite(b.profile.id, 'ip-b', { code: inviteCode });

    const initial = store.getDailyConnection(a.profile.id)!;
    assert.equal(initial.tasks.length, 3);
    assert.equal(initial.streaks.currentStreak, 0);

    // Complete first curated task with note saved to memories
    const first = initial.tasks[0];
    const afterComplete = store.completeDailyTask(a.profile.id, {
      taskId: first.id,
      note: 'Grateful for your laugh today.',
      saveAsMemory: true,
    });
    assert.equal(afterComplete.streaks.currentStreak, 1);
    assert.equal(afterComplete.streaks.totalCompletedActivities, 1);
    assert.equal(afterComplete.streaks.milestones.find((m) => m.id === 'first-step')?.unlocked, true);

    // Partner sees completion status
    const partnerView = store.getDailyConnection(b.profile.id)!;
    assert.equal(partnerView.tasks[0].completedByPartner, true);

    // Gentle skip does not force completion or inflate total count
    const second = initial.tasks[1];
    const afterSkip = store.completeDailyTask(a.profile.id, {
      taskId: second.id,
      skipped: true,
    });
    assert.equal(afterSkip.tasks.find((t) => t.id === second.id)?.skippedByMe, true);
    assert.equal(afterSkip.streaks.totalCompletedActivities, 1);

    // Add and delete custom task
    const added = store.addCustomDailyTask(a.profile.id, {
      title: 'Cook pasta together on call',
      prompt: 'Make the same recipe side by side on video.',
      category: 'fun',
      mode: 'shared',
      estimatedMinutes: 30,
    });
    assert.equal(added.dailyConnection.customTasks.length, 1);
    assert.equal(added.dailyConnection.tasks.some((t) => t.id === added.task.id), true);

    const afterDelete = store.deleteCustomDailyTask(a.profile.id, added.task.id);
    assert.equal(afterDelete.customTasks.length, 0);

    // Deleting relationship clears daily tasks & completions
    store.deleteRelationshipData(relationship.id);
    assert.equal(store.getDailyConnection(a.profile.id), null);
  } finally {
    cleanup();
  }
});

test('supports email/password signup, login, duplicate checks, and never leaks hashes', () => {
  const { store, cleanup } = createTempStore();
  try {
    const signup = store.signUpWithEmail({
      displayName: 'Maya',
      email: 'Maya@Example.com',
      password: 'secret-password-123',
      avatarId: 'rose-pebble',
    });
    assert.equal(signup.profile.email, 'maya@example.com');
    assert.equal('passwordHash' in signup.profile, false);
    assert.equal('passwordSalt' in signup.profile, false);
    assert.ok(store.getProfileByToken(signup.sessionToken));

    // Duplicate email (case-insensitive) must be rejected
    assert.throws(
      () =>
        store.signUpWithEmail({
          displayName: 'Other',
          email: 'maya@example.com',
          password: 'another-password-456',
          avatarId: 'pearl-moon',
        }),
      /EMAIL_EXISTS/,
    );

    // Wrong password must fail
    assert.equal(
      store.loginWithEmail({ email: 'maya@example.com', password: 'wrong-password' }),
      null,
    );

    // Valid login succeeds and rotates session token
    const login = store.loginWithEmail({
      email: 'MAYA@example.com',
      password: 'secret-password-123',
    });
    assert.ok(login);
    assert.equal(login!.profile.id, signup.profile.id);
    assert.equal(store.getProfileByToken(signup.sessionToken), null);
    assert.ok(store.getProfileByToken(login!.sessionToken));
  } finally {
    cleanup();
  }
});

test('supports Google sign-in/sign-up, account linking by email, and never leaks internal uids or hashes', () => {
  const { store, cleanup } = createTempStore();
  try {
    // First-time Google sign-up creates a new profile
    const created = store.signInWithGoogle({
      googleUid: 'google-uid-123',
      email: 'Sam@Example.com',
      displayName: 'Sam Rivera',
      avatarId: 'pearl-moon',
    });
    assert.equal(created.isNewUser, true);
    assert.equal(created.profile.email, 'sam@example.com');
    assert.equal(created.profile.googleLinkedEmail, 'sam@example.com');
    assert.equal(created.profile.displayName, 'Sam Rivera');
    assert.equal(created.profile.avatarId, 'pearl-moon');
    assert.equal('googleUid' in created.profile, false);
    assert.equal('tokenHash' in created.profile, false);
    assert.ok(store.getProfileByToken(created.sessionToken));

    // Repeat Google sign-in reuses profile and rotates token
    const repeat = store.signInWithGoogle({
      googleUid: 'google-uid-123',
      email: 'sam@example.com',
      displayName: 'Sam Rivera',
    });
    assert.equal(repeat.isNewUser, false);
    assert.equal(repeat.profile.id, created.profile.id);
    assert.equal(store.getProfileByToken(created.sessionToken), null);
    assert.ok(store.getProfileByToken(repeat.sessionToken));

    // Existing email/password user signing in with Google links without creating duplicate
    const emailUser = store.signUpWithEmail({
      displayName: 'Alex',
      email: 'alex@example.com',
      password: 'password-1234',
      avatarId: 'rose-pebble',
    });
    const linked = store.signInWithGoogle({
      googleUid: 'google-uid-alex',
      email: 'ALEX@example.com',
      displayName: 'Alex Google',
    });
    assert.equal(linked.isNewUser, false);
    assert.equal(linked.profile.id, emailUser.profile.id);
    assert.equal(linked.profile.googleLinkedEmail, 'alex@example.com');
  } finally {
    cleanup();
  }
});

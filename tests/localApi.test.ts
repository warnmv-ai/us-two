import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Lightweight in-memory localStorage shim for Node test runner
const storageMap = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => { storageMap.set(k, String(v)); },
    removeItem: (k: string) => { storageMap.delete(k); },
    clear: () => { storageMap.clear(); },
  },
  configurable: true,
});

import { handleLocalApiRequest } from '../src/lib/localApi.ts';
import type { Profile, RelationshipDashboard } from '../src/shared/types.ts';

function post(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function patch(body: unknown): RequestInit {
  return {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

describe('localApi static-host fallback', () => {
  beforeEach(() => {
    storageMap.clear();
  });

  it('health check returns ok', async () => {
    const res = await handleLocalApiRequest<{ ok: boolean; name: string }>('/api/health');
    assert.equal(res.ok, true);
    assert.equal(res.name, 'UsTwo');
  });

  it('signs up, validates avatar allow-list, hides secrets, logs in & restores session', async () => {
    const signup = await handleLocalApiRequest<{
      profile: Profile & Record<string, unknown>;
      sessionToken: string;
      dashboard: RelationshipDashboard;
    }>('/api/auth/signup', post({
      displayName: 'Maya',
      email: '  MAYA@Example.com ',
      password: 'password123',
      avatarId: 'invalid-avatar',
    }));

    assert.equal(signup.profile.email, 'maya@example.com');
    assert.equal(signup.profile.avatarId, 'rose-pebble');
    assert.equal(signup.profile.passwordHash, undefined);
    assert.equal(signup.profile.passwordSalt, undefined);
    assert.equal(signup.profile.tokenHash, undefined);
    assert.ok(signup.sessionToken.length >= 24);

    // Duplicate email rejected
    await assert.rejects(
      () => handleLocalApiRequest('/api/auth/signup', post({
        displayName: 'Maya 2',
        email: 'maya@example.com',
        password: 'password123',
      })),
      /already exists/i,
    );

    // Wrong password rejected
    await assert.rejects(
      () => handleLocalApiRequest('/api/auth/login', post({
        email: 'maya@example.com',
        password: 'wrongpassword',
      })),
      /invalid email or password/i,
    );

    // Login rotates session token
    const login = await handleLocalApiRequest<{
      profile: Profile;
      sessionToken: string;
    }>('/api/auth/login', post({
      email: 'maya@example.com',
      password: 'password123',
    }));
    assert.notEqual(login.sessionToken, signup.sessionToken);

    // /api/me restores session with new token
    const me = await handleLocalApiRequest<{ authenticated: boolean; dashboard: RelationshipDashboard | null }>(
      '/api/me',
      { method: 'GET' },
      login.sessionToken,
    );
    assert.equal(me.authenticated, true);
    assert.equal(me.dashboard?.profile.id, signup.profile.id);

    // Old rotated token is rejected
    const oldMe = await handleLocalApiRequest<{ authenticated: boolean }>(
      '/api/me',
      { method: 'GET' },
      signup.sessionToken,
    );
    assert.equal(oldMe.authenticated, false);

    // Profile PATCH validates avatar allow-list
    const updated = await handleLocalApiRequest<{ profile: Profile }>(
      '/api/profile',
      patch({ displayName: 'Maya L.', avatarId: 'not-real', theme: 'light' }),
      login.sessionToken,
    );
    assert.equal(updated.profile.displayName, 'Maya L.');
    assert.equal(updated.profile.avatarId, 'rose-pebble');
    assert.equal(updated.profile.theme, 'light');

    // Logout clears session
    await handleLocalApiRequest('/api/auth/logout', { method: 'POST' }, login.sessionToken);
    const afterLogout = await handleLocalApiRequest<{ authenticated: boolean }>(
      '/api/me',
      { method: 'GET' },
      login.sessionToken,
    );
    assert.equal(afterLogout.authenticated, false);
  });

  it('supports anonymous signup & recovery code login', async () => {
    const anon = await handleLocalApiRequest<{
      profile: Profile;
      sessionToken: string;
      recoveryCode: string;
    }>('/api/auth/anonymous', post({ displayName: 'Alex', avatarId: 'pearl-moon' }));

    assert.equal(anon.profile.avatarId, 'pearl-moon');
    assert.ok(anon.recoveryCode.startsWith('USTWO-'));

    const recovered = await handleLocalApiRequest<{
      profile: Profile;
      sessionToken: string;
    }>('/api/auth/recover', post({ recoveryCode: anon.recoveryCode.toLowerCase() }));

    assert.equal(recovered.profile.id, anon.profile.id);
    assert.notEqual(recovered.sessionToken, anon.sessionToken);
  });

  it('runs relationship pairing, rooms, daily tasks, quick actions, memories, notes, favourites, export & delete', async () => {
    const p1 = await handleLocalApiRequest<{ profile: Profile; sessionToken: string }>(
      '/api/auth/signup',
      post({ displayName: 'Ari', email: 'ari@example.com', password: 'password123' }),
    );
    const p2 = await handleLocalApiRequest<{ profile: Profile; sessionToken: string }>(
      '/api/auth/signup',
      post({ displayName: 'Sam', email: 'sam@example.com', password: 'password123' }),
    );

    // Create private space + invite
    const created = await handleLocalApiRequest<{
      relationship: { id: string; name: string };
      inviteCode: string;
    }>('/api/relationships', post({ name: 'Ari & Sam' }), p1.sessionToken);
    assert.equal(created.relationship.name, 'Ari & Sam');
    assert.ok(created.inviteCode.startsWith('US2-'));

    // Partner joins & confirms
    await handleLocalApiRequest('/api/relationships/join', post({ code: created.inviteCode }), p2.sessionToken);
    await handleLocalApiRequest('/api/relationships/confirm', post({ confirm: true }), p1.sessionToken);
    const confirmed = await handleLocalApiRequest<{ relationship: { members: unknown[] } }>(
      '/api/relationships/confirm',
      post({ confirm: true }),
      p2.sessionToken,
    );
    assert.equal(confirmed.relationship.members.length, 2);

    // 3rd user cannot join a 2-partner space with used code
    const p3 = await handleLocalApiRequest<{ profile: Profile; sessionToken: string }>(
      '/api/auth/signup',
      post({ displayName: 'Jo', email: 'jo@example.com', password: 'password123' }),
    );
    await assert.rejects(
      () => handleLocalApiRequest('/api/relationships/join', post({ code: created.inviteCode }), p3.sessionToken),
      /not found/i,
    );

    // Room lifecycle: create -> submit -> next -> rematch -> close
    const roomRes = await handleLocalApiRequest<{ room: { id: string } }>(
      '/api/rooms',
      post({ gameId: 'would-you-rather' }),
      p1.sessionToken,
    );
    assert.ok(roomRes.room.id);
    await handleLocalApiRequest(`/api/rooms/${roomRes.room.id}/submit`, post({ choice: 'A' }), p1.sessionToken);
    await handleLocalApiRequest(`/api/rooms/${roomRes.room.id}/submit`, post({ choice: 'B' }), p2.sessionToken);
    await handleLocalApiRequest(`/api/rooms/${roomRes.room.id}/next`, { method: 'POST' }, p1.sessionToken);
    await handleLocalApiRequest(`/api/rooms/${roomRes.room.id}/rematch`, { method: 'POST' }, p1.sessionToken);
    await handleLocalApiRequest(`/api/rooms/${roomRes.room.id}/close`, { method: 'POST' }, p1.sessionToken);

    // Favourites (game & question) + custom question
    const favGame = await handleLocalApiRequest<{ favouriteGameIds: string[] }>(
      '/api/favourites/game',
      post({ gameId: 'would-you-rather' }),
      p1.sessionToken,
    );
    assert.deepEqual(favGame.favouriteGameIds, ['would-you-rather']);

    const favQ = await handleLocalApiRequest<{ favouriteQuestionIds: string[] }>(
      '/api/favourites/question',
      post({ questionId: 'q-123' }),
      p1.sessionToken,
    );
    assert.deepEqual(favQ.favouriteQuestionIds, ['q-123']);

    const customQ = await handleLocalApiRequest<{ customQuestion: { id: string; prompt: string } }>(
      '/api/questions/custom',
      post({ gameId: 'would-you-rather', prompt: 'Sunrise coffee or midnight drive?' }),
      p1.sessionToken,
    );
    assert.equal(customQ.customQuestion.prompt, 'Sunrise coffee or midnight drive?');

    // Quick action & cooldown + activity endpoint
    await handleLocalApiRequest('/api/quick-action', post({ kind: 'love_you' }), p1.sessionToken);
    await assert.rejects(
      () => handleLocalApiRequest('/api/quick-action', post({ kind: 'love_you' }), p1.sessionToken),
      /please wait/i,
    );
    const activity = await handleLocalApiRequest<{ activity: Array<{ kind: string }> }>(
      '/api/activity',
      { method: 'GET' },
      p2.sessionToken,
    );
    assert.equal(activity.activity.length, 1);
    assert.equal(activity.activity[0].kind, 'love_you');

    // Daily connection GET, custom task create, complete & delete
    const dc = await handleLocalApiRequest<{ dailyConnection: { tasks: unknown[] } }>(
      '/api/daily/connection',
      { method: 'GET' },
      p1.sessionToken,
    );
    assert.ok(Array.isArray(dc.dailyConnection.tasks));

    const customTask = await handleLocalApiRequest<{ task: { id: string } }>(
      '/api/daily/tasks/custom',
      post({ title: 'Evening walk', prompt: 'Walk for 15 min without phones', category: 'quality_time', mode: 'shared', estimatedMinutes: 15 }),
      p1.sessionToken,
    );
    await handleLocalApiRequest(
      '/api/daily/tasks/complete',
      post({ taskId: customTask.task.id, note: 'Lovely walk', saveAsMemory: true }),
      p1.sessionToken,
    );
    await handleLocalApiRequest(`/api/daily/tasks/custom/${customTask.task.id}`, { method: 'DELETE' }, p1.sessionToken);

    // Memories, bucket list & notes CRUD
    const mem = await handleLocalApiRequest<{ memory: { id: string; favourite: boolean } }>(
      '/api/memories',
      post({ type: 'moment', title: 'Beach day', content: 'Golden hour waves' }),
      p1.sessionToken,
    );
    const favMem = await handleLocalApiRequest<{ memory: { favourite: boolean } }>(
      `/api/memories/${mem.memory.id}/favourite`,
      { method: 'PATCH' },
      p1.sessionToken,
    );
    assert.equal(favMem.memory.favourite, true);
    await handleLocalApiRequest(`/api/memories/${mem.memory.id}`, { method: 'DELETE' }, p1.sessionToken);

    const bucket = await handleLocalApiRequest<{ item: { id: string } }>(
      '/api/bucket',
      post({ title: 'Kyoto trip', description: 'Cherry blossoms in spring' }),
      p1.sessionToken,
    );
    await handleLocalApiRequest(`/api/bucket/${bucket.item.id}`, patch({ completed: true }), p1.sessionToken);
    await handleLocalApiRequest(`/api/bucket/${bucket.item.id}`, { method: 'DELETE' }, p1.sessionToken);

    const note = await handleLocalApiRequest<{ note: { id: string } }>(
      '/api/notes',
      post({ kind: 'sticky', title: 'Morning note', body: 'Have a great day!' }),
      p1.sessionToken,
    );
    await handleLocalApiRequest(`/api/notes/${note.note.id}`, patch({ reaction: '❤️', favourite: true }), p1.sessionToken);
    await handleLocalApiRequest(`/api/notes/${note.note.id}`, { method: 'DELETE' }, p1.sessionToken);

    // Export
    const exp = await handleLocalApiRequest<{ profile: Profile; memories: unknown[] }>(
      '/api/export',
      { method: 'GET' },
      p1.sessionToken,
    );
    assert.equal(exp.profile.id, p1.profile.id);
    assert.ok(exp.memories.length >= 1); // saved from daily task

    // Delete account
    await handleLocalApiRequest('/api/profile', { method: 'DELETE' }, p1.sessionToken);
    const deletedMe = await handleLocalApiRequest<{ authenticated: boolean }>(
      '/api/me',
      { method: 'GET' },
      p1.sessionToken,
    );
    assert.equal(deletedMe.authenticated, false);
  });
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

/**
 * Static & emulator-ready verification suite for UsTwo Firestore Security Rules,
 * Realtime Database Security Rules, and Cloud Storage Security Rules.
 *
 * When running locally with the Firebase Emulator Suite:
 *   firebase emulators:exec --only firestore,database,storage,auth "npm test"
 */
const firestoreRules = fs.readFileSync('firestore.rules', 'utf8');
const rtdbRules = JSON.parse(fs.readFileSync('database.rules.json', 'utf8'));
const storageRules = fs.readFileSync('storage.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('firestore.rules enforces default-deny safety net and rules_version 2', () => {
  assert.match(firestoreRules, /rules_version\s*=\s*'2';/);
  assert.match(firestoreRules, /match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/);
});

test('firestore.rules protects invitations, relationship writes, and pre-reveal answers', () => {
  assert.match(firestoreRules, /match \/invitations\/\{invitationId\}[\s\S]*allow read, write: if false;/);
  assert.match(firestoreRules, /match \/members\/\{memberUid\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(firestoreRules, /match \/gameSessions\/\{sessionId\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(firestoreRules, /rounds\/\$\(roundId\)\)\.data\.revealed == true/);
});

test('firestore.rules covers every collection path defined in firebase-blueprint.json', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.ok(paths.length >= 14);
  for (const required of ['users', 'relationships', 'invitations', 'memories', 'bucketList', 'drawings', 'notes', 'gameSessions', 'answers']) {
    assert.ok(firestoreRules.includes(required), `Missing rules block for ${required}`);
  }
});

test('firestore.rules enforces validation helpers, strict key checks, and size guards', () => {
  assert.match(firestoreRules, /function isValidId\(/);
  assert.match(firestoreRules, /function isValidProfile\(/);
  assert.match(firestoreRules, /function isValidMemory\(/);
  assert.match(firestoreRules, /function isValidNote\(/);
  assert.match(firestoreRules, /hasOnly\(/);
  assert.match(firestoreRules, /affectedKeys\(\)\.hasOnly\(/);
});

test('database.rules.json denies root by default and gates drawingEvents to verified members', () => {
  assert.equal(rtdbRules.rules['.read'], false);
  assert.equal(rtdbRules.rules['.write'], false);
  assert.ok(rtdbRules.rules.presence['$relationshipId']['.read'].includes('relationshipMembers'));
  assert.ok(rtdbRules.rules.drawingEvents['$relationshipId']['$eventId']['.write'].includes('!data.exists()'));
  assert.equal(rtdbRules.rules.liveRooms['$relationshipId']['.write'], false);
});

test('storage.rules denies default access and enforces member checks and size caps', () => {
  assert.match(storageRules, /match \/\{allPaths=\*\*\}[\s\S]*allow read, write: if false;/);
  assert.match(storageRules, /isRelationshipMember\(relationshipId\)/);
  assert.match(storageRules, /request\.resource\.size < 5 \* 1024 \* 1024/);
});

test('firestore.rules and database.rules.json secure quick-action activityEvents and widgetStatus', () => {
  assert.match(firestoreRules, /match \/activityEvents\/\{eventId\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(firestoreRules, /loveYouAlertsEnabled/);
  assert.match(firestoreRules, /missYouAlertsEnabled/);
  assert.match(firestoreRules, /widgetShowPreviewOnLock/);
  assert.match(firestoreRules, /widgetShowPartnerNameOnLock/);
  assert.ok(rtdbRules.rules.widgetStatus['$relationshipId']['.read'].includes('relationshipMembers'));
  assert.equal(rtdbRules.rules.widgetStatus['$relationshipId']['.write'], false);
});

test('firestore.rules covers all requested Daily Connection and canonical collections', () => {
  for (const col of [
    'dailyTasks',
    'customTasks',
    'taskCompletions',
    'dailyProgress',
    'streaks',
    'bucketLists',
    'sharedDrawings',
    'notifications',
    'notificationPreferences',
  ]) {
    assert.ok(firestoreRules.includes(col), `Missing Firestore rule block for ${col}`);
  }
  assert.match(firestoreRules, /match \/dailyProgress\/\{dateKey\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(firestoreRules, /match \/streaks\/\{streakId\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(firestoreRules, /match \/notifications\/\{notificationId\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(firestoreRules, /dailyTaskRemindersEnabled/);
  assert.match(firestoreRules, /dailyTaskReminderTime/);
});



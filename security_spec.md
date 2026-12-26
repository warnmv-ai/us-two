# UsTwo Firebase Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Strict Two-Partner Isolation**: Every private resource under `/relationships/{relationshipId}` requires the caller to exist inside `/relationships/{relationshipId}/members/{request.auth.uid}`.
2. **Server-Authoritative Pairing & Invitations**: Clients cannot create/read/update `/invitations/{id}` or directly add a 3rd member to `/relationships/{relationshipId}/members`. Invitations are redeemed exclusively via trusted Cloud Functions storing SHA-256 hashes only.
3. **Confidential Answers Before Reveal**: A partner cannot read the other partner's answer in `rounds/{roundId}/answers/{answerUid}` while `rounds/{roundId}.revealed != true`.
4. **Server-Authoritative Scores & Transitions**: Clients cannot mutate `scores` or `state` on `gameSessions` directly; transitions run through callable Cloud Functions.
5. **Immutable Identity & Temporal Integrity**: `authorId` / `uid` must match `request.auth.uid`, remain immutable on update, and timestamps must equal `request.time`.
6. **Zero Unbounded Blobs in Firestore**: Images/snapshots live in Cloud Storage (`relationships/{relationshipId}/drawings/...`) and live stroke events live in Firebase Realtime Database (`drawingEvents/{relationshipId}/...`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing**: Creating a memory with `authorId: "partner-uid"` instead of `request.auth.uid` -> **PERMISSION_DENIED**.
2. **Cross-Relationship Read**: Reading `/relationships/other-couple/memories/m1` as an outsider -> **PERMISSION_DENIED**.
3. **Pre-Reveal Answer Peek**: Reading partner's `/rounds/r0/answers/partnerUid` when `revealed == false` -> **PERMISSION_DENIED**.
4. **Invitation Secret Scraping**: Listing or reading `/invitations` from any client SDK -> **PERMISSION_DENIED**.
5. **3rd-Partner Intrusion**: Writing a 3rd member doc into `/relationships/{id}/members/{uid3}` -> **PERMISSION_DENIED**.
6. **Shadow Field Injection**: Creating a profile with extra field `isAdmin: true` -> **PERMISSION_DENIED**.
7. **Poison Document ID**: Writing a memory at ID with invalid chars or length > 128 -> **PERMISSION_DENIED**.
8. **Score Forgery**: Updating `gameSessions/{id}` with forged `scores: { me: 999 }` -> **PERMISSION_DENIED**.
9. **Terminal State Mutation**: Updating a `completed` game session or overwriting an existing answer -> **PERMISSION_DENIED**.
10. **PII / Profile Cross-Read**: Reading another user's `/users/{otherUid}` or `/users/{otherUid}/private/prefs` -> **PERMISSION_DENIED**.
11. **Timestamp Forgery**: Creating a note with backdated `createdAt` not matching `request.time` -> **PERMISSION_DENIED**.
12. **Value Poisoning**: Updating a bucket-list item's `title` with a boolean or 5KB string -> **PERMISSION_DENIED**.

## 3. Emulator Verification
Run `tests/firestore.rules.test.ts` against the Firebase Emulator Suite (`firebase emulators:exec`) to verify all 12 cases return `PERMISSION_DENIED`.

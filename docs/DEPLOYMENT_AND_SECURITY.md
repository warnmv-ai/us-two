# UsTwo — Firebase Architecture, Deployment & Security Guide

## 1. Firebase Backend Stack
UsTwo uses **Firebase** exclusively (no Supabase, PostgreSQL, or paid AI services):
- **Firebase Authentication**: Anonymous authentication with display name & avatar onboarding, plus optional account linking/recovery without forcing registration upfront.
- **Cloud Firestore**: Persistent storage for user profiles, relationships, members (capped at strictly 2), hashed invitations (server-only), game sessions, rounds, confidential answers, curated question bank, custom questions, favourites, memories, bucket-list items, saved drawing metadata, private notes, and notification preferences.
- **Firebase Realtime Database**: Low-latency presence, `.info/connected` status, live partner cursors, partner activity indicators (`idle` / `drawing` / `playing`), temporary game room events, and incremental **Our Little Space** drawing stroke events with `eventId`, `version`, and `ts`.
- **Cloud Functions for Firebase** (`functions/src/index.ts`): Trusted server-side logic with App Check enforcement for `createRelationship`, `redeemInvitation`, `evaluateRoundReveal`, `deleteRelationshipSpace`, and `notifySavedDrawing`.
- **Cloud Storage for Firebase**: Persistent PNG snapshots for saved drawings and optional bucket-list photos (no large base64 blobs stored inside Firestore documents).
- **Firebase App Check**: Enabled via `ReCaptchaEnterpriseProvider` when `recaptchaSiteKey` is configured in `firebase-applet-config.json`.
- **Firebase Cloud Messaging (FCM)**: Dispatches meaningful alerts (partner joined, new saved drawing, important activity) — never individual brush strokes.
- **Firebase Security Rules**: Restrictive deny-by-default rules across `firestore.rules`, `database.rules.json`, and `storage.rules`.
- **Firebase Emulator Suite**: Configured in `firebase.json` for local Auth (9099), Functions (5001), Firestore (8080), RTDB (9000), Storage (9199), and UI (4000).

## 2. Hosting & Deployment (Cloudflare Pages + Firebase `game-rimmril`)
1. **Configure Vite environment variables** (copy `.env.example` to `.env` or set in Cloudflare Pages — never add a service-account key to frontend variables):
   - `VITE_USE_FIREBASE=true`
   - `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID=game-rimmril`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
2. **Deploy Firebase rules, indexes, and Cloud Functions to `game-rimmril`**:
   ```bash
   firebase deploy --only firestore,database,storage,functions --project game-rimmril
   ```
   *(Enable Anonymous Auth and Google Sign-In in Firebase Console → Authentication → Sign-in method. Cloud Functions v2 production deploys typically require the Blaze plan; test locally for free with the Emulator Suite.)*
3. **Host the React PWA on Cloudflare Pages** (project `us-two`):
   - **Preferred (Native Git integration — no `CLOUDFLARE_API_TOKEN` needed):**
     - Framework preset: `Vite`
     - Build command: `bun run build`
     - Output directory: `dist`
     - Production branch: match your GitHub default branch (usually `main`)
     - Environment variables: `VITE_USE_FIREBASE=true`, `VITE_USE_FIREBASE_EMULATORS=false`, your `VITE_FIREBASE_*` client config keys, and public `VITE_FIREBASE_VAPID_KEY`.
   - **Alternative (GitHub Actions workflow at `.github/workflows/deploy-cloudflare-pages.yml`):**
     - Only enable automatic `push` triggers after disconnecting native Pages Git integration to avoid duplicate deploys.
     - Required GitHub secrets: `CLOUDFLARE_API_TOKEN` (`Account → Cloudflare Pages → Edit` scoped to your account) and `CLOUDFLARE_ACCOUNT_ID`.
     - Note: Do **not** use `wrangler deploy` (Workers) for a Pages project.

## 3. Firebase Free-Tier Quotas & Pricing Notes
Firebase free-tier allowances are **not unlimited**. To stay within Spark/free-tier allowances during early usage:
- **Cloud Firestore (Enterprise free tier)**: Daily read, write, and real-time update unit caps reset at midnight Pacific. Avoid writing on keystrokes, pointer moves, or every animation frame; keep queries bounded with `limit(...)`.
- **Realtime Database**: Connection and bandwidth limits apply. Drawing strokes are batched and throttled (incremental events, not full bitmaps).
- **Cloud Functions (v2)**: Production deployment of Cloud Functions typically requires upgrading your Firebase project to the **Blaze** pay-as-you-go plan (which still includes a monthly free invocation allowance). You can test all Functions locally for free using the **Firebase Emulator Suite**.
- **Cloud Storage & FCM**: Review current limits at [firebase.google.com/pricing](https://firebase.google.com/pricing).

## 4. End-to-End Encryption & Key Recovery
- Private notes and memories support optional client-side **Web Crypto API (AES-256-GCM + PBKDF2 SHA-256, 150,000 iterations)** encryption before upload.
- Plaintext encryption passphrases are **never** stored in Firestore, Realtime Database, Cloud Functions, or Cloud Storage.
- **Important:** Only content explicitly encrypted on the client with your shared passphrase is end-to-end encrypted. Losing your passphrase permanently prevents decrypting those items.

## 5. Local Development with Firebase Emulator Suite
```bash
firebase emulators:start
# In another terminal with VITE_USE_FIREBASE_EMULATORS=true:
npm run dev
# Run security rules & engine checks:
npm test
npx eslint firestore.rules
```

## 6. Cross-Platform Widgets & Quick Actions (Android & iOS)

### Android (App Widgets / Jetpack Glance + WorkManager + Notification Channels)
Companion source files:
- `android/app/src/main/java/app/ustwo/widgets/UsTwoLittleSpaceWidget.kt`
- `android/app/src/main/java/app/ustwo/widgets/UsTwoQuickActionReceiver.kt`
- `android/app/src/main/java/app/ustwo/widgets/UsTwoNotificationHelper.kt`
- `android/app/src/main/res/layout/ustwo_widget_layout.xml`
- `android/app/src/main/res/xml/ustwo_widget_info.xml`

Features & Setup:
- Shows latest shared drawing preview, partner activity, relationship status, and interactive **❤️ Love You** / **🥺 Miss You** buttons (`>=48dp` targets).
- Deep link `ustwo://little-space` opens Our Little Space inside the app.
- Register `UsTwoQuickActionReceiver` and `UsTwoLittleSpaceWidget` in `AndroidManifest.xml` after running `npx cap add android`, and call `UsTwoNotificationHelper.ensureChannels(context)` on app startup.
- Dedicated Android channels (`ustwo_love_you`, `ustwo_miss_you`) provide gentle vibration patterns and honor system Do Not Disturb settings.
- Lock-screen widgets (`home_screen|keyguard`) hide partner name, preview text, and drawing preview by default unless opted in inside Settings.

### iOS (WidgetKit + SwiftUI + App Intents + APNs)
Companion source files:
- `ios/UsTwoWidget/UsTwoWidget.swift`
- `ios/UsTwoWidget/UsTwoQuickActions.swift`
- `ios/UsTwoWidget/UsTwoWidget.entitlements`
- `ios/UsTwoWidget/Info.plist`

Features & Setup:
- Supports Home Screen (`.systemSmall`, `.systemMedium`) and Lock Screen (`.accessoryCircular`, `.accessoryRectangular`, `.accessoryInline`) widget families.
- Supports dark and light burgundy/blush liquid-glass appearances.
- Interactive **Love You** / **Miss You** buttons use **iOS 17+ App Intents** (`LoveYouIntent`, `MissYouIntent`) with `UIImpactFeedbackGenerator`, 20s local debounce, and authenticated calls to the `sendQuickAction` Cloud Function endpoint.
- In Xcode, add a **Widget Extension** target, attach `UsTwoWidget.entitlements`, enable **App Groups** (`group.app.ustwo.private`) on both the main app and widget extension, enable **Push Notifications** & **Background Modes → Remote notifications**, and upload your **APNs `.p8` key** strictly inside Firebase Console → Project Settings → Cloud Messaging (never commit keys or secrets to frontend code).

### Honest Platform Limitations
- Android and iOS widgets do **not** have identical capabilities: iOS Lock Screen accessory widgets are monochrome and cannot render full-color drawings; Android lock-screen widget placement depends on OS version and OEM support.
- Full freehand drawing remains inside the UsTwo app; widgets provide previews and quick actions.
- Background refreshes and push-triggered updates are best-effort and subject to OS battery optimization, Focus/DND modes, and APNs/FCM delivery.

## 7. Google Sign-In & Anonymous-to-Google Account Linking
- Web uses `signInWithPopup` / `linkWithPopup` (`src/lib/firebaseAuth.ts`) so existing anonymous partners can link Google **without** creating a duplicate account or losing their relationship connection.
- On `auth/credential-already-in-use`, UsTwo displays explicit recovery guidance and **never** auto-merges accounts without verified ownership.
- **Native mobile**: Enable Google Sign-In SHA-1/SHA-256 fingerprints in Firebase Console for Android, and reversed client ID URL scheme in Xcode `Info.plist` for iOS.
- **App Store requirement**: When distributing on the iOS App Store with Google Sign-In enabled, Apple requires offering **Sign in with Apple** alongside it.

## 8. Miss You & Love You Cloud Function (`sendQuickAction`)
- Authenticates caller and verifies relationship membership.
- Applies server-side cooldown (20s per user/action) and rolling rate limit (12 per 10 min) via `_rateLimits`.
- Writes immutable `relationships/{relationshipId}/activityEvents/{eventId}` (read-only for members via `firestore.rules`).
- Pings `widgetStatus/{relationshipId}` in RTDB (metadata only — never drawing strokes or sensitive text).
- Sends FCM + APNs pushes respecting each user's independent `loveYouAlerts`, `missYouAlerts`, `notificationSound`, and `widgetShowPartnerNameOnLock` preferences.

## 9. Real-Device Verification Checklist
- [ ] Enable Anonymous Auth & Google Auth in Firebase Console → Authentication → Sign-in method.
- [ ] Pair two devices with a single-use invite code; confirm a third device cannot join.
- [ ] Send **Love You** and **Miss You** from the app home screen and verify: confirmation toast, haptic pulse, 20s duplicate cooldown, private activity log entry, and instant delivery to partner.
- [ ] Toggle off **Love You alerts** independently and confirm **Miss You** still delivers.
- [ ] Toggle **Partner name on lock screen** off and verify notification/widget copy masks the partner name.
- [ ] Verify Google account linking keeps the same UID and partner connection intact, and test `auth/credential-already-in-use` handling with an already-linked account.
- [ ] On Android device: verify `ustwo_love_you` & `ustwo_miss_you` channels, DND behavior, widget preview, and deep link `ustwo://little-space`.
- [ ] On iOS 17+ device: verify App Group sync, Lock Screen accessory widgets, Home Screen interactive App Intents, and APNs delivery.
- [ ] Click **Revoke sessions & alerts** in Settings and verify old session tokens are immediately rejected.

## 10. Security Rules Review Reminder
Always review, test with the Emulator Suite, and harden `firestore.rules`, `database.rules.json`, and `storage.rules` before sharing your app broadly.


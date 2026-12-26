import { onDisconnect, onValue, ref, serverTimestamp, set } from 'firebase/database';
import { getDownloadURL, ref as storageRef, uploadString } from 'firebase/storage';
import { doc, setDoc, serverTimestamp as fsServerTimestamp } from 'firebase/firestore';
import { db, rtdb, storage, auth } from './firebase.ts';
import { handleFirestoreError, OperationType } from './firestoreErrors.ts';
import type { DrawStroke } from '../shared/types.ts';

/**
 * Syncs live presence and connection state into Firebase Realtime Database
 * with automatic `onDisconnect` cleanup.
 */
export function bindRealtimePresence(relationshipId: string, uid: string, activity: 'idle' | 'drawing' | 'playing') {
  const connectedRef = ref(rtdb, '.info/connected');
  const myPresenceRef = ref(rtdb, `presence/${relationshipId}/${uid}`);

  const unsubscribe = onValue(connectedRef, (snap) => {
    if (snap.val() === true) {
      onDisconnect(myPresenceRef).set({
        online: false,
        activity: 'idle',
        lastActiveAt: serverTimestamp(),
      });
      set(myPresenceRef, {
        online: true,
        activity,
        lastActiveAt: serverTimestamp(),
      }).catch(() => {});
    }
  });

  return unsubscribe;
}

/**
 * Publishes an incremental drawing stroke event to Firebase Realtime Database
 * instead of uploading full canvas bitmaps on every move.
 */
export async function emitRtdbDrawingEvent(
  relationshipId: string,
  eventId: string,
  type: 'stroke:start' | 'stroke:move' | 'stroke:end' | 'eraser' | 'undo' | 'redo' | 'reset' | 'snapshot',
  version: number,
  payload?: Partial<DrawStroke>,
) {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const eventRef = ref(rtdb, `drawingEvents/${relationshipId}/${eventId}`);
  await set(eventRef, {
    eventId,
    authorId: uid,
    type,
    version,
    payload: payload ?? null,
    ts: serverTimestamp(),
  });
}

/**
 * Uploads a saved PNG snapshot of Our Little Space to Cloud Storage for Firebase
 * and records only metadata + storagePath in Cloud Firestore.
 */
export async function saveDrawingSnapshotToFirebase(
  relationshipId: string,
  drawingId: string,
  title: string,
  pngDataUrl: string,
  strokeCount: number,
  snapshotVersion: number,
) {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in required.');
  const storagePath = `relationships/${relationshipId}/drawings/${drawingId}.png`;
  const fileRef = storageRef(storage, storagePath);
  await uploadString(fileRef, pngDataUrl, 'data_url', { contentType: 'image/png' });
  const downloadUrl = await getDownloadURL(fileRef);

  const docPath = `relationships/${relationshipId}/drawings/${drawingId}`;
  try {
    await setDoc(doc(db, docPath), {
      relationshipId,
      authorId: uid,
      title: title.trim().slice(0, 60) || 'Shared Sketch',
      storagePath,
      strokeCount,
      snapshotVersion,
      favourite: false,
      createdAt: fsServerTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }

  return { storagePath, downloadUrl };
}

import { initializeApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import type { LeaderboardEntry, PlayerProgress } from './game/types';

// Provided Firebase configuration for explorar
const firebaseConfig = {
  apiKey: 'AIzaSyATOvUxEckr5WbevB-Yz67TJtsv8VKTw8s',
  authDomain: 'computer-lap.firebaseapp.com',
  projectId: 'computer-lap',
  storageBucket: 'computer-lap.firebasestorage.app',
  messagingSenderId: '341124709075',
  appId: '1:341124709075:web:e5d85396406009ea407226',
  measurementId: 'G-EPQ74VT1W5',
};

const app = initializeApp(firebaseConfig);

// Safely initialize Analytics (only when supported in browser context)
isAnalyticsSupported()
  .then((supported) => {
    if (supported) {
      getAnalytics(app);
    }
  })
  .catch(() => {
    // Ignore analytics initialization errors in restricted iframes/ad-blockers
  });

export const auth = getAuth(app);
export const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

export type AppUser = {
  uid: string;
  displayName: string;
  email: string | null;
  photoURL: string | null;
  isGuest: boolean;
};

export function toAppUser(user: User): AppUser {
  const fallbackName = user.email ? user.email.split('@')[0] : 'Rider';
  return {
    uid: user.uid,
    displayName: user.displayName || fallbackName,
    email: user.email,
    photoURL: user.photoURL,
    isGuest: false,
  };
}

export function subscribeToAuth(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, callback);
}

export function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Auth. Add it in Firebase Console → Authentication → Settings → Authorized domains, or continue as Guest for now.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled in Firebase Console yet. Enable it under Authentication → Sign-in method, or continue as Guest.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing.';
    case 'auth/popup-blocked':
      return 'Pop-up was blocked by the browser. Allow pop-ups or use Email sign-in.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return error instanceof Error ? error.message : 'Unable to sign in right now.';
  }
}

export async function signInWithGoogle(): Promise<AppUser> {
  const result = await signInWithPopup(auth, googleProvider);
  return toAppUser(result.user);
}

export async function signInWithEmail(email: string, password: string): Promise<AppUser> {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return toAppUser(result.user);
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string
): Promise<AppUser> {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (name.trim()) {
    await updateProfile(result.user, { displayName: name.trim() });
  }
  return toAppUser(result.user);
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

// Local storage helpers for instant progress & offline resilience
const PROGRESS_KEY = 'explorar_progress_v1';
const LOCAL_LEADERBOARD_KEY = 'explorar_leaderboard_v1';
const SKIN_KEY = 'explorar_bike_skin_v1';

export function loadLocalProgress(): PlayerProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as PlayerProgress) : {};
  } catch {
    return {};
  }
}

export function saveLocalProgress(progress: PlayerProgress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadBikeSkinId(): string {
  try {
    return localStorage.getItem(SKIN_KEY) || 'crimson';
  } catch {
    return 'crimson';
  }
}

export function saveBikeSkinId(skinId: string): void {
  try {
    localStorage.setItem(SKIN_KEY, skinId);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalLeaderboard(trackId: string): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_LEADERBOARD_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, LeaderboardEntry[]>) : {};
    return (all[trackId] || []).sort((a, b) => a.time - b.time).slice(0, 15);
  } catch {
    return [];
  }
}

function saveLocalLeaderboardEntry(entry: LeaderboardEntry): void {
  try {
    const raw = localStorage.getItem(LOCAL_LEADERBOARD_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, LeaderboardEntry[]>) : {};
    const list = all[entry.trackId] || [];
    const existingIdx = list.findIndex((item) => item.uid === entry.uid);
    if (existingIdx >= 0) {
      if (entry.time < list[existingIdx].time) {
        list[existingIdx] = entry;
      }
    } else {
      list.push(entry);
    }
    all[entry.trackId] = list.sort((a, b) => a.time - b.time).slice(0, 20);
    localStorage.setItem(LOCAL_LEADERBOARD_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage errors
  }
}

export async function recordTrackResult(
  user: AppUser,
  trackId: string,
  time: number,
  stars: number,
  flips: number
): Promise<boolean> {
  const entry: LeaderboardEntry = {
    id: `${trackId}_${user.uid}`,
    trackId,
    uid: user.uid,
    playerName: user.displayName,
    time: Number(time.toFixed(2)),
    stars,
    flips,
    updatedAt: Date.now(),
    isGuest: user.isGuest,
  };

  saveLocalLeaderboardEntry(entry);

  if (user.isGuest) {
    return false;
  }

  try {
    const docRef = doc(db, 'explorar_records', entry.id);
    await setDoc(
      docRef,
      {
        trackId: entry.trackId,
        uid: entry.uid,
        playerName: entry.playerName,
        time: entry.time,
        stars: entry.stars,
        flips: entry.flips,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  } catch {
    // Firestore rules may restrict writes until configured by project owner
    return false;
  }
}

export async function fetchTrackLeaderboard(trackId: string): Promise<{
  entries: LeaderboardEntry[];
  source: 'cloud' | 'local';
}> {
  const localEntries = loadLocalLeaderboard(trackId);
  try {
    const q = query(
      collection(db, 'explorar_records'),
      where('trackId', '==', trackId),
      orderBy('time', 'asc'),
      limit(15)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const cloudEntries: LeaderboardEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          trackId: String(data.trackId || trackId),
          uid: String(data.uid || d.id),
          playerName: String(data.playerName || 'Rider'),
          time: Number(data.time || 99.9),
          stars: Number(data.stars || 1),
          flips: Number(data.flips || 0),
          updatedAt: Date.now(),
          isGuest: false,
        };
      });
      // Merge local guest runs if faster or not present
      const map = new Map<string, LeaderboardEntry>();
      for (const e of [...cloudEntries, ...localEntries]) {
        const prev = map.get(e.uid);
        if (!prev || e.time < prev.time) {
          map.set(e.uid, e);
        }
      }
      return {
        entries: Array.from(map.values()).sort((a, b) => a.time - b.time).slice(0, 15),
        source: 'cloud',
      };
    }
    return { entries: localEntries, source: 'cloud' };
  } catch {
    return { entries: localEntries, source: 'local' };
  }
}

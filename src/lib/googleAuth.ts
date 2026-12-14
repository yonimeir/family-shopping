import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  deleteUser,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { deleteDoc, doc, getDoc, getFirestore, setDoc } from 'firebase/firestore';
import { firebaseConfig, isFirebaseConfigured } from '../backend/config';
import {
  getNativeAppVersion,
  isNativeGoogleSignInSupported,
  requestNativeGoogleIdToken,
} from './nativeBridge';

export interface GoogleAccountInfo {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  isGoogle: boolean;
}

export interface GoogleSignInResult {
  ok: boolean;
  user?: GoogleAccountInfo;
  restoredFamilyId?: string;
  restoredHomeName?: string;
  redirected?: boolean;
  error?: string;
}

function getFirebaseHandles() {
  if (!isFirebaseConfigured) return null;
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return { auth: getAuth(app), db: getFirestore(app) };
}

function isGoogleUser(user: User | null): boolean {
  if (!user || user.isAnonymous) return false;
  return user.providerData.some((p) => p.providerId === 'google.com') || Boolean(user.email);
}

function toAccountInfo(user: User | null): GoogleAccountInfo | null {
  if (!user || !isGoogleUser(user)) return null;
  return {
    uid: user.uid,
    email: user.email || '',
    displayName: user.displayName || '',
    photoURL: user.photoURL || '',
    isGoogle: true,
  };
}

function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function formatAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'הכניסה בוטלה';
  }
  if (code === 'auth/popup-blocked') {
    return 'הדפדפן חסם את חלון הכניסה של Google — אפשרו חלונות קופצים (Pop-ups) בדפדפן ונסו שוב.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'חיבור Google עדיין לא הופעל ב-Firebase Console (Authentication → Sign-in method → Google).';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'הדומיין הנוכחי לא מאושר ב-Firebase Auth (Authorized domains).';
  }
  if (code === 'auth/network-request-failed') {
    return 'אין חיבור אינטרנט כרגע. נסו שוב בעוד רגע.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'לצורך אבטחה יש להתחבר מחדש עם Google לפני מחיקת החשבון.';
  }
  return 'לא ניתן להשלים את ההתחברות כרגע. נסו שוב.';
}

export function getCurrentGoogleAccount(): GoogleAccountInfo | null {
  const h = getFirebaseHandles();
  if (!h) return null;
  return toAccountInfo(h.auth.currentUser);
}

export function subscribeGoogleAccount(cb: (acc: GoogleAccountInfo | null) => void): () => void {
  const h = getFirebaseHandles();
  if (!h) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(h.auth, (user) => {
    cb(toAccountInfo(user));
  });
}

export async function saveUserHomeBackup(familyId: string, homeName?: string): Promise<void> {
  const h = getFirebaseHandles();
  const cleanFid = familyId.trim();
  if (!h || !cleanFid) return;
  const user = h.auth.currentUser;
  if (!user || !isGoogleUser(user)) return;

  const payload: Record<string, string | number> = {
    familyId: cleanFid,
    updatedAt: Date.now(),
  };
  if (homeName?.trim()) payload.homeName = homeName.trim().slice(0, 80);
  if (user.displayName?.trim()) payload.displayName = user.displayName.trim().slice(0, 80);
  if (user.email?.trim()) payload.email = user.email.trim().slice(0, 200);

  await setDoc(doc(h.db, 'users', user.uid), payload, { merge: true });
}

async function reconcileUserHome(
  user: User,
  currentFamilyId?: string | null,
  currentHomeName?: string
): Promise<{ restoredFamilyId?: string; restoredHomeName?: string }> {
  const h = getFirebaseHandles();
  if (!h) return {};

  const userRef = doc(h.db, 'users', user.uid);
  const snap = await getDoc(userRef);
  if (snap.exists()) {
    const data = snap.data() as { familyId?: string; homeName?: string };
    const savedFid = typeof data.familyId === 'string' ? data.familyId.trim() : '';
    const savedHome = typeof data.homeName === 'string' ? data.homeName.trim() : '';
    if (savedFid) {
      // Ensure this Google UID is registered as a member of its backed-up home
      try {
        await setDoc(doc(h.db, 'families', savedFid, 'members', user.uid), { joinedAt: Date.now() }, { merge: true });
      } catch {
        /* membership will retry on backend connect */
      }
      if (!currentFamilyId || currentFamilyId !== savedFid) {
        return { restoredFamilyId: savedFid, restoredHomeName: savedHome || undefined };
      }
      return {};
    }
  }

  if (currentFamilyId?.trim()) {
    await saveUserHomeBackup(currentFamilyId, currentHomeName);
  }
  return {};
}

export async function consumeGoogleRedirectResult(
  currentFamilyId?: string | null,
  currentHomeName?: string
): Promise<GoogleSignInResult | null> {
  const h = getFirebaseHandles();
  if (!h) return null;
  try {
    const cred = await getRedirectResult(h.auth);
    if (!cred?.user) return null;
    const restored = await reconcileUserHome(cred.user, currentFamilyId, currentHomeName);
    return {
      ok: true,
      user: toAccountInfo(cred.user) ?? undefined,
      ...restored,
    };
  } catch (err) {
    return { ok: false, error: formatAuthError(err) };
  }
}

export async function signInWithGoogle(
  currentFamilyId?: string | null,
  currentHomeName?: string
): Promise<GoogleSignInResult> {
  const h = getFirebaseHandles();
  if (!h) {
    return { ok: false, error: 'חיבור ענן (Firebase) אינו מוגדר.' };
  }

  const current = h.auth.currentUser;

  // Native Android APK path: use Android Credential Manager (works seamlessly inside WebView & Google Play).
  if (isNativeGoogleSignInSupported()) {
    const nativeRes = await requestNativeGoogleIdToken();
    if (!nativeRes.ok) {
      return { ok: false, error: nativeRes.error };
    }
    try {
      const credential = GoogleAuthProvider.credential(nativeRes.idToken);
      let signedInUser: User;
      if (current && current.isAnonymous) {
        try {
          const linked = await linkWithCredential(current, credential);
          signedInUser = linked.user;
        } catch (linkErr) {
          const code =
            linkErr && typeof linkErr === 'object' && 'code' in linkErr
              ? String((linkErr as { code?: unknown }).code || '')
              : '';
          if (
            code === 'auth/credential-already-in-use' ||
            code === 'auth/email-already-in-use' ||
            code === 'auth/provider-already-linked'
          ) {
            const cred = await signInWithCredential(h.auth, credential);
            signedInUser = cred.user;
          } else {
            throw linkErr;
          }
        }
      } else {
        const cred = await signInWithCredential(h.auth, credential);
        signedInUser = cred.user;
      }
      const restored = await reconcileUserHome(signedInUser, currentFamilyId, currentHomeName);
      return {
        ok: true,
        user: toAccountInfo(signedInUser) ?? undefined,
        ...restored,
      };
    } catch (err) {
      return { ok: false, error: formatAuthError(err) };
    }
  }

  // Older Android APK without native Credential Manager bridge: tell user to update to 1.8+.
  if (getNativeAppVersion() !== null) {
    return {
      ok: false,
      error: 'יש לעדכן את אפליקציית האנדרואיד לגרסה החדשה (1.8) כדי להתחבר עם Google.',
    };
  }

  const provider = createGoogleProvider();

  try {
    let signedInUser: User;
    if (current && current.isAnonymous) {
      try {
        const linked = await linkWithPopup(current, provider);
        signedInUser = linked.user;
      } catch (linkErr) {
        const code =
          linkErr && typeof linkErr === 'object' && 'code' in linkErr
            ? String((linkErr as { code?: unknown }).code || '')
            : '';
        if (
          code === 'auth/credential-already-in-use' ||
          code === 'auth/email-already-in-use' ||
          code === 'auth/provider-already-linked'
        ) {
          const pendingCred = GoogleAuthProvider.credentialFromError(linkErr as Parameters<typeof GoogleAuthProvider.credentialFromError>[0]);
          if (pendingCred) {
            const cred = await signInWithCredential(h.auth, pendingCred);
            signedInUser = cred.user;
          } else {
            const cred = await signInWithPopup(h.auth, provider);
            signedInUser = cred.user;
          }
        } else {
          throw linkErr;
        }
      }
    } else {
      const cred = await signInWithPopup(h.auth, provider);
      signedInUser = cred.user;
    }

    const restored = await reconcileUserHome(signedInUser, currentFamilyId, currentHomeName);
    return {
      ok: true,
      user: toAccountInfo(signedInUser) ?? undefined,
      ...restored,
    };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
    const canRedirectSafely =
      typeof location !== 'undefined' &&
      Boolean(firebaseConfig.authDomain) &&
      location.hostname === firebaseConfig.authDomain;
    if (
      canRedirectSafely &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      try {
        await signInWithRedirect(h.auth, provider);
        return { ok: true, redirected: true };
      } catch (redirErr) {
        return { ok: false, error: formatAuthError(redirErr) };
      }
    }
    return { ok: false, error: formatAuthError(err) };
  }
}

export async function signOutGoogle(): Promise<void> {
  const h = getFirebaseHandles();
  if (!h) return;
  await signOut(h.auth);
}

export async function deleteGoogleAccount(familyId?: string | null): Promise<{ ok: boolean; error?: string }> {
  const h = getFirebaseHandles();
  if (!h || !h.auth.currentUser) {
    return { ok: false, error: 'אין חשבון מחובר למחיקה.' };
  }
  const user = h.auth.currentUser;
  const uid = user.uid;

  try {
    await deleteDoc(doc(h.db, 'users', uid)).catch(() => {});
    if (familyId?.trim()) {
      await deleteDoc(doc(h.db, 'families', familyId.trim(), 'members', uid)).catch(() => {});
    }
    try {
      await deleteUser(user);
    } catch (delErr) {
      const code =
        delErr && typeof delErr === 'object' && 'code' in delErr
          ? String((delErr as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/requires-recent-login' && isGoogleUser(user)) {
        if (isNativeGoogleSignInSupported()) {
          const nativeRes = await requestNativeGoogleIdToken();
          if (!nativeRes.ok) return { ok: false, error: nativeRes.error };
          await reauthenticateWithCredential(user, GoogleAuthProvider.credential(nativeRes.idToken));
        } else {
          await reauthenticateWithPopup(user, createGoogleProvider());
        }
        await deleteUser(user);
      } else {
        throw delErr;
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: formatAuthError(err) };
  }
}

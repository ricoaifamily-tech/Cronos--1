import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const TARGET_DRIVE_ACCOUNT = 'Abirmiddya0000@gmail.com';

let firebaseApp: FirebaseApp | null = null;
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export function isFirebasePopupAvailable(): boolean {
  return Boolean(firebaseConfig?.apiKey && firebaseConfig?.authDomain);
}

function getFirebaseAuth() {
  if (!isFirebasePopupAvailable()) {
    throw new Error(
      'Firebase popup key is not configured for this preview. Use the Google Token / OTP Playground step below to authorize Abirmiddya0000@gmail.com.'
    );
  }
  if (!firebaseApp) {
    firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  }
  return getAuth(firebaseApp);
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, accessToken: string) => void,
  onAuthCleared?: () => void
): () => void {
  if (!isFirebasePopupAvailable()) {
    return () => {};
  }
  const auth = getFirebaseAuth();
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthCleared?.();
    }
  });
}

export async function signInGoogleDrivePopup(): Promise<{
  user: User;
  accessToken: string;
}> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_READONLY_SCOPE);
  provider.setCustomParameters({
    login_hint: TARGET_DRIVE_ACCOUNT,
    prompt: 'select_account',
  });

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google sign-in succeeded but no Drive access token was returned.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getCachedDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  if (!isFirebasePopupAvailable()) return;
  const auth = getFirebaseAuth();
  await auth.signOut();
}

export function buildDriveOAuthPlaygroundUrl(): string {
  const scopes = encodeURIComponent(
    'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file'
  );
  return `https://developers.google.com/oauthplayground/#step1&scopes=${scopes}`;
}

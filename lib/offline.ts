// Offline start for the home-screen app. Without a connection the session
// check fails and next-auth reports "signed out"; the account that was signed
// in on this device is remembered so the library and notes still open from
// their offline copies. Signing out forgets it.

const KEY = 'notes:account';

export function rememberAccount(email: string | null | undefined) {
  if (!email) return;
  try {
    localStorage.setItem(KEY, email);
  } catch {
    /* storage blocked: offline start just isn't available */
  }
}

export function forgetAccount() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to forget */
  }
}

/** The account to open offline, only while the device is actually offline. */
export function offlineAccount(): string | null {
  if (typeof navigator === 'undefined' || navigator.onLine) return null;
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Register the service worker (production only; it would cache dev bundles). */
export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') return;
  const go = () => navigator.serviceWorker.register('/notes/sw.js', { scope: '/notes' }).catch(() => {});
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}

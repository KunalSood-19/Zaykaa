/**
 * Reads the `?auth=register|login` deep-link flag used by the landing page so a
 * partner or customer lands directly on the right form instead of a blank login.
 *
 * @returns {'register'|'login'|null}
 */
export function authTabFromUrl() {
  try {
    const tab = new URLSearchParams(window.location.search).get('auth');
    if (tab === 'register') return 'register';
    if (tab === 'login') return 'login';
    return null;
  } catch {
    return null;
  }
}

/**
 * Removes the auth flag from the address bar after it has been consumed so a
 * refresh or a modal close does not reopen the form unexpectedly.
 */
export function clearAuthDeepLink() {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('auth')) return;
    url.searchParams.delete('auth');
    const search = url.searchParams.toString();
    window.history.replaceState(
      {},
      '',
      `${url.pathname}${search ? `?${search}` : ''}${url.hash}`
    );
  } catch {
    // History can be unavailable in some embedded contexts.
  }
}

// End of authDeepLink.js

// Auth: Parses portal deep-link parameters for password reset and verification flows.

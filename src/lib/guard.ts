import type { SSOJetAuth } from './auth.svelte.js'
import { autoLogin, clearAutoLogin } from './loop.js'
import type { LoginOptions } from './types.js'

export interface RequireAuthOptions {
  /**
   * The page to come back to after login. In a SvelteKit `load`, pass its
   * `url`: during a client-side navigation `window.location` is still the
   * previous page. A `URL` contributes its path and query. Defaults to
   * `loginOptions.returnTo`, else the current page.
   * Must be same-origin; anything else falls back to the current page.
   */
  returnTo?: string | URL
  /** Send a signed-out user to login. Default `true`. */
  redirectToLogin?: boolean
  /** Passed to `login()` (`connectionId`, `loginHint`, `params`). */
  loginOptions?: LoginOptions
}

/**
 * Guards a page from code: a SvelteKit `load` function, an `$effect`, or a
 * router hook. Works without SvelteKit.
 *
 * Waits for the first session check, then:
 * - signed in: resolves `true`;
 * - signed out: sends the browser to login and **never settles**, so the
 *   protected page does not render while the browser leaves;
 * - signed out but not redirecting: resolves `false`. That is after a failed
 *   session check (an outage must not become a redirect loop), on a second
 *   automatic login within 30 seconds (the session cookie is being refused;
 *   see `isLoginLoopDetected()`), or with `redirectToLogin: false`.
 *
 * On the server it resolves `false` without fetching: only the browser has
 * the session cookie. Protect pages with `export const ssr = false`, or call
 * this only in the browser.
 */
export async function requireAuth(
  auth: SSOJetAuth,
  options: RequireAuthOptions = {},
): Promise<boolean> {
  if (typeof window === 'undefined') return false
  await auth.whenReady()
  if (auth.isAuthenticated) {
    clearAutoLogin(auth)
    return true
  }
  if (auth.error || options.redirectToLogin === false) return false

  // Path and query only: SvelteKit throws when `url.hash` is read in a load.
  const returnTo =
    options.returnTo instanceof URL
      ? `${options.returnTo.pathname}${options.returnTo.search}`
      : (options.returnTo ?? options.loginOptions?.returnTo)
  const loginOptions: LoginOptions = {
    ...options.loginOptions,
    ...(returnTo !== undefined ? { returnTo } : {}),
  }
  if (!autoLogin(auth, loginOptions)) return false
  // The browser is navigating away: hold the caller (and the page) here.
  return new Promise<boolean>(() => {})
}

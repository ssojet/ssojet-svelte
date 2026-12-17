import type { Snippet } from 'svelte'
import type { HTMLButtonAttributes } from 'svelte/elements'
import type { SSOJetSvelteError } from './errors.js'
import type { LogoutMethod } from './url.js'

/** The signed-in user, as returned by `GET /auth/session`. */
export interface SSOJetUser {
  /** Stable user identifier (the ID token's `sub`). */
  sub: string
  email?: string
  name?: string
  /** Every other claim about the user from the ID token. Never a token. */
  claims: Record<string, unknown>
}

/** Body of `GET /auth/session`. The same in every SSOJet backend adapter. */
export type SessionResponse =
  | { isAuthenticated: true; user: SSOJetUser; expiresAt?: number }
  | { isAuthenticated: false; user: null }

/** Options for `login()`. */
export interface LoginOptions {
  /** Same-origin path to land on after login, e.g. `/dashboard`. Defaults to the current page. */
  returnTo?: string
  /** Send the user straight to one customer's identity provider. */
  connectionId?: string
  /** Route by email domain to the right customer's identity provider. */
  loginHint?: string
  /** Extra query parameters for `/auth/login`. The backend decides which it forwards. */
  params?: Record<string, string>
}

/** Options for `logout()`. */
export interface LogoutOptions {
  /** Same-origin path to land on after logout. Defaults to `/`. */
  returnTo?: string
  /** Overrides the `logoutMethod` option for this call. */
  method?: LogoutMethod
}

/** Options for `createSSOJet()`, also accepted as `<SSOJetProvider>` props. */
export interface SSOJetOptions {
  /**
   * Where the backend running an SSOJet adapter (e.g. `@ssojet/hono`) lives.
   * `""` (default) for the same origin, a path prefix such as `/api`, or an
   * absolute URL such as `https://api.example.com`. Read once, at creation.
   */
  baseUrl?: string
  /** Re-check the session when the window regains focus. Default `true`. Read once. */
  refetchOnWindowFocus?: boolean
  /**
   * How to send the browser to login/logout. Defaults to
   * `window.location.assign`. Override for tests or a custom navigation.
   * Not used by a `'post'` logout, which submits a form instead.
   */
  onRedirect?: (url: string) => void
  /**
   * How `logout()` and `<SignOutButton>` reach `/auth/logout`. Default
   * `'get'`, which works with every backend adapter. `'post'` is safe against
   * cross-site logout and needs a backend adapter that accepts
   * `POST /auth/logout`. The default becomes `'post'` in the next major
   * version. Read once, at creation.
   */
  logoutMethod?: LogoutMethod
  /** The `fetch` to use. Defaults to the global `fetch`. */
  fetch?: typeof fetch
}

/**
 * The reactive auth state. Every field is reactive when read in a template,
 * `$derived` or `$effect`; read it through the object (`auth.user`), since
 * destructuring copies the current value. The methods are bound and safe to
 * destructure.
 */
export interface AuthState {
  readonly user: SSOJetUser | null
  readonly isAuthenticated: boolean
  /** True only until the first session check finishes (and always during SSR). */
  readonly isLoading: boolean
  /** The last session-check error, or null. */
  readonly error: SSOJetSvelteError | null
  /** Navigate the browser to the backend's login route. */
  login: (options?: LoginOptions) => void
  /**
   * Send the browser to the backend's logout route: a navigation, or with
   * `logoutMethod: 'post'` a form submission.
   */
  logout: (options?: LogoutOptions) => void
  /** Ask the backend again who is signed in. Concurrent calls share one request. */
  refresh: () => Promise<void>
}

/** Props shared by `<SignedIn>` and `<SignedOut>`. */
export interface SignedProps {
  children?: Snippet
}

type ButtonAttributes = Omit<HTMLButtonAttributes, 'onclick' | 'type' | 'children'>

export interface SignInButtonProps extends ButtonAttributes, Omit<LoginOptions, 'params'> {
  params?: Record<string, string>
  /** Button content. Defaults to "Log in". */
  children?: Snippet
}

export interface SignOutButtonProps extends ButtonAttributes, LogoutOptions {
  /** Button content. Defaults to "Log out". */
  children?: Snippet
}

export interface ProtectedRouteProps {
  children?: Snippet
  /** Shown while the session is checked and while redirecting to login. */
  fallback?: Snippet
  /**
   * Shown when the user is signed out and no redirect happens: when
   * `redirectToLogin` is false, after a failed session check, or when login
   * is not sticking (the session cookie is refused). Defaults to `fallback`.
   */
  unauthenticated?: Snippet
  /** Send a signed-out user to login automatically. Default `true`. */
  redirectToLogin?: boolean
  /** Passed to `login()` on the automatic redirect. `returnTo` defaults to this page. */
  loginOptions?: LoginOptions
}

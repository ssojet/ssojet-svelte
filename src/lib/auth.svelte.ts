import { SSOJetSvelteError } from './errors.js'
import { fetchSession, isAbort } from './session.js'
import type {
  AuthState,
  LoginOptions,
  LogoutOptions,
  SessionResponse,
  SSOJetOptions,
  SSOJetUser,
} from './types.js'
import {
  buildUrl,
  checkLogoutMethod,
  currentPath,
  type LogoutMethod,
  normalizeBaseUrl,
  pickLogoutMethod,
  postLogout,
  safeReturnTo,
} from './url.js'

const FOCUS_THROTTLE_MS = 5_000
/** setTimeout overflows past ~24.8 days; re-check at least daily anyway. */
const MAX_TIMER_MS = 24 * 60 * 60 * 1000
const SIGNED_OUT: SessionResponse = { isAuthenticated: false, user: null }

/** True in a browser. False during server-side rendering, where nothing is checked. */
function inBrowser(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
}

/**
 * Who is signed in, as reactive state, plus `login`, `logout` and `refresh`.
 *
 * Create one with `createSSOJet()`. It asks the backend's `GET /auth/session`
 * and never sees a token. Nothing happens on creation: `start()` (called for
 * you by `<SSOJetProvider>` and `setSSOJetContext()`) runs the first check and
 * the focus and expiry re-checks; `whenReady()` and `refresh()` check on demand.
 * During server-side rendering it stays `isLoading` and never fetches.
 */
export class SSOJetAuth implements AuthState {
  /** The validated backend base URL. */
  readonly baseUrl: string
  /** The `logoutMethod` option: how `logout()` reaches the backend by default. */
  readonly logoutMethod: LogoutMethod

  readonly #options: SSOJetOptions
  readonly #refetchOnWindowFocus: boolean
  #session = $state.raw<SessionResponse | null>(null)
  #isLoading = $state(true)
  #error = $state.raw<SSOJetSvelteError | null>(null)

  #inflight: Promise<void> | null = null
  #lastCheckAt = 0
  #starts = 0
  #expiryTimer: ReturnType<typeof setTimeout> | undefined

  constructor(options: SSOJetOptions = {}) {
    // A bad baseUrl is a programming error: fail loudly at creation rather
    // than navigate the window somewhere unexpected later.
    this.baseUrl = normalizeBaseUrl(options.baseUrl)
    this.logoutMethod = checkLogoutMethod(options.logoutMethod ?? 'get')
    this.#refetchOnWindowFocus = options.refetchOnWindowFocus !== false
    // `fetch` and `onRedirect` are read on each use, so a getter (or a
    // component's props object) can change them later.
    this.#options = options
  }

  /** The signed-in user, or null. */
  get user(): SSOJetUser | null {
    const s = this.#session
    return s?.isAuthenticated ? s.user : null
  }

  /** True once the backend confirms a session. */
  get isAuthenticated(): boolean {
    return this.#session?.isAuthenticated === true
  }

  /** True only until the first session check finishes (and always during SSR). */
  get isLoading(): boolean {
    return this.#isLoading
  }

  /** The last session-check error, or null. */
  get error(): SSOJetSvelteError | null {
    return this.#error
  }

  /** Ask the backend again who is signed in. Concurrent calls share one request. */
  refresh = (): Promise<void> => {
    // During server-side rendering there is no browser cookie: do not ask.
    // This also keeps a module-level instance from carrying one request's
    // answer into another's on the server.
    if (!inBrowser()) return Promise.resolve()
    if (this.#inflight) return this.#inflight
    this.#lastCheckAt = Date.now()
    const custom = this.#options.fetch
    const impl: typeof fetch = custom ?? ((input, init) => globalThis.fetch(input, init))
    const p = fetchSession(this.baseUrl, impl)
      .then((session) => {
        this.#session = session
        this.#error = null
        this.#isLoading = false
        this.#scheduleExpiryCheck()
      })
      .catch((err: unknown) => {
        if (isAbort(err)) return
        const error =
          err instanceof SSOJetSvelteError
            ? err
            : new SSOJetSvelteError('network_error', 'Session check failed', { cause: err })
        // Keep what we last knew (no flicker on a transient failure); only the
        // first check falls back to signed out.
        if (this.#session === null) this.#session = SIGNED_OUT
        this.#error = error
        this.#isLoading = false
      })
      .finally(() => {
        this.#inflight = null
      })
    this.#inflight = p
    return p
  }

  /**
   * Resolves once the first session check is done, starting it if needed.
   * Resolves immediately on the server, where nothing is checked.
   */
  whenReady = (): Promise<void> => {
    if (!inBrowser() || !this.#isLoading) return Promise.resolve()
    return this.#inflight ?? this.refresh()
  }

  /**
   * Starts checking: the first session check, re-checks on window focus and
   * back/forward-cache restore, and a re-check when the session expires.
   * Returns a function that stops it. Calls are counted, so nested providers
   * sharing one instance stop only when the last one does. A no-op on the server.
   */
  start = (): (() => void) => {
    if (!inBrowser()) return () => {}
    this.#starts++
    if (this.#starts === 1) {
      // Skip a check that has just been made (e.g. by `whenReady()` in a load function).
      if (this.#isLoading || Date.now() - this.#lastCheckAt >= FOCUS_THROTTLE_MS) {
        void this.refresh()
      }
      if (this.#refetchOnWindowFocus) {
        window.addEventListener('focus', this.#onFocus)
        document.addEventListener('visibilitychange', this.#onVisibility)
        window.addEventListener('pageshow', this.#onPageShow)
      }
      this.#scheduleExpiryCheck()
    }
    let stopped = false
    return () => {
      if (stopped) return
      stopped = true
      this.#starts--
      if (this.#starts > 0) return
      clearTimeout(this.#expiryTimer)
      window.removeEventListener('focus', this.#onFocus)
      document.removeEventListener('visibilitychange', this.#onVisibility)
      window.removeEventListener('pageshow', this.#onPageShow)
    }
  }

  /** Send the browser to the backend's login route. */
  login = (options: LoginOptions = {}): void => {
    this.#navigate(
      buildUrl(this.baseUrl, '/auth/login', {
        ...options.params,
        ...(options.connectionId === undefined ? {} : { connection_id: options.connectionId }),
        ...(options.loginHint === undefined ? {} : { login_hint: options.loginHint }),
        returnTo: safeReturnTo(options.returnTo, currentPath()),
      }),
    )
  }

  /**
   * Send the browser to the backend's logout route: a navigation, or with
   * `logoutMethod: 'post'` a form submission (nothing on the server). State is
   * left as it is: the navigation ends the session and leaves the page, and clearing the user
   * first would make `<ProtectedRoute>` start a login that overrides this logout.
   */
  logout = (options: LogoutOptions = {}): void => {
    const returnTo = safeReturnTo(options.returnTo, '/')
    if (pickLogoutMethod(options.method, this.logoutMethod) === 'get') {
      this.#navigate(buildUrl(this.baseUrl, '/auth/logout', { returnTo }))
    } else postLogout(this.baseUrl, returnTo)
  }

  #navigate(url: string): void {
    const go = this.#options.onRedirect
    if (go) go(url)
    else if (inBrowser()) window.location.assign(url)
  }

  /** Re-check when the backend says the session's tokens expire. Only while started. */
  #scheduleExpiryCheck(): void {
    clearTimeout(this.#expiryTimer)
    const s = this.#session
    if (this.#starts === 0 || !s?.isAuthenticated || s.expiresAt === undefined) return
    const ms = Math.min(Math.max(s.expiresAt * 1000 - Date.now() + 1_000, 1_000), MAX_TIMER_MS)
    this.#expiryTimer = setTimeout(() => void this.refresh(), ms)
  }

  #onFocus = (): void => {
    if (Date.now() - this.#lastCheckAt >= FOCUS_THROTTLE_MS) void this.refresh()
  }

  #onVisibility = (): void => {
    if (document.visibilityState === 'visible') this.#onFocus()
  }

  #onPageShow = (e: PageTransitionEvent): void => {
    if (e.persisted) void this.refresh()
  }
}

/**
 * Creates the auth state. Safe to call anywhere, including at module level
 * and during server-side rendering: it touches no browser API until started.
 *
 * Throws `invalid_config` for an unsafe `baseUrl`.
 */
export function createSSOJet(options: SSOJetOptions = {}): SSOJetAuth {
  return new SSOJetAuth(options)
}

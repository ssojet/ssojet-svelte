import type { LoginOptions } from './types.js'

/** sessionStorage key: when the SDK last sent the browser to login on its own. */
export const AUTO_LOGIN_KEY = 'ssojet:auto-login-at'
/** A second automatic redirect within this window means login is not sticking. */
export const LOOP_WINDOW_MS = 30_000

/**
 * Per-instance fallback for when sessionStorage is unavailable. It still stops
 * a loop within one page, though not across the round trip to the IdP.
 */
const memory = new WeakMap<object, number>()

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    // Storage can throw (privacy modes, sandboxed iframes).
    return null
  }
}

function lastAutoLogin(owner?: object): number {
  let stored: string | null = null
  try {
    stored = storage()?.getItem(AUTO_LOGIN_KEY) ?? null
  } catch {
    stored = null
  }
  const fromStorage = Number(stored ?? 0)
  const fromMemory = owner ? (memory.get(owner) ?? 0) : 0
  return Math.max(Number.isFinite(fromStorage) ? fromStorage : 0, fromMemory)
}

/**
 * True when an automatic login happened less than 30 seconds ago: login is
 * not sticking (the browser is refusing the session cookie). Show a message
 * instead of a blank page.
 */
export function isLoginLoopDetected(): boolean {
  const last = lastAutoLogin()
  return last > 0 && Date.now() - last < LOOP_WINDOW_MS
}

/**
 * Sends the browser to login unless that already happened within the loop
 * window. Returns false, without navigating, when it would loop.
 */
export function autoLogin(
  auth: { login: (options?: LoginOptions) => void },
  options?: LoginOptions,
): boolean {
  const last = lastAutoLogin(auth)
  if (last && Date.now() - last < LOOP_WINDOW_MS) return false
  const now = Date.now()
  memory.set(auth, now)
  try {
    storage()?.setItem(AUTO_LOGIN_KEY, String(now))
  } catch {
    // Quota or privacy mode: the in-memory marker still applies.
  }
  auth.login(options)
  return true
}

/** Forgets the marker once a login has worked. */
export function clearAutoLogin(auth: object): void {
  memory.delete(auth)
  try {
    storage()?.removeItem(AUTO_LOGIN_KEY)
  } catch {
    // Nothing to clear.
  }
}

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSOJet } from '../src/lib/auth.svelte.js'
import { requireAuth } from '../src/lib/guard.js'
import {
  AUTO_LOGIN_KEY,
  autoLogin,
  clearAutoLogin,
  isLoginLoopDetected,
  LOOP_WINDOW_MS,
} from '../src/lib/loop.js'
import { deferred, jsonResponse, mockFetch, SIGNED_IN, SIGNED_OUT } from './helpers.js'

const PENDING = Symbol('pending')

/** Resolves to the promise's value, or PENDING if it has not settled shortly after. */
async function outcome<T>(p: Promise<T>): Promise<T | typeof PENDING> {
  return Promise.race([p, new Promise<typeof PENDING>((r) => setTimeout(() => r(PENDING), 30))])
}

function setup(body: unknown, status = 200) {
  const onRedirect = vi.fn()
  const fetch = mockFetch(body instanceof Error ? body : jsonResponse(body, status))
  return { auth: createSSOJet({ fetch, onRedirect }), onRedirect, fetch }
}

beforeEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/previous?page=1')
})

describe('requireAuth', () => {
  it('resolves true for a signed-in user, without redirecting', async () => {
    const { auth, onRedirect, fetch } = setup(SIGNED_IN)
    expect(await requireAuth(auth)).toBe(true)
    expect(onRedirect).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('waits for the first check rather than deciding while loading', async () => {
    const slow = deferred<Response>()
    const onRedirect = vi.fn()
    const auth = createSSOJet({ fetch: mockFetch(() => slow.promise), onRedirect })
    const p = requireAuth(auth)
    expect(await outcome(p)).toBe(PENDING)
    expect(onRedirect).not.toHaveBeenCalled()
    slow.resolve(jsonResponse(SIGNED_IN))
    expect(await p).toBe(true)
  })

  it('sends a signed-out user to login and never settles', async () => {
    const { auth, onRedirect } = setup(SIGNED_OUT)
    expect(await outcome(requireAuth(auth))).toBe(PENDING)
    expect(onRedirect).toHaveBeenCalledTimes(1)
    expect(onRedirect).toHaveBeenCalledWith(
      `/auth/login?returnTo=${encodeURIComponent('/previous?page=1')}`,
    )
    expect(window.sessionStorage.getItem(AUTO_LOGIN_KEY)).not.toBeNull()
  })

  it('returns to the given URL (path and query, as in a SvelteKit load)', async () => {
    const { auth, onRedirect } = setup(SIGNED_OUT)
    const url = new URL('https://app.example/admin/users?page=2')
    // SvelteKit throws when a load reads url.hash: it must not be touched.
    Object.defineProperty(url, 'hash', {
      get() {
        throw new Error('url.hash read')
      },
    })
    await outcome(requireAuth(auth, { returnTo: url }))
    expect(onRedirect).toHaveBeenCalledWith(
      `/auth/login?returnTo=${encodeURIComponent('/admin/users?page=2')}`,
    )
  })

  it('returns to a given path, and refuses an off-site one', async () => {
    const a = setup(SIGNED_OUT)
    await outcome(requireAuth(a.auth, { returnTo: '/next' }))
    expect(a.onRedirect).toHaveBeenCalledWith('/auth/login?returnTo=%2Fnext')

    window.sessionStorage.clear()
    const b = setup(SIGNED_OUT)
    await outcome(requireAuth(b.auth, { returnTo: '//evil.example/x' }))
    expect(b.onRedirect).toHaveBeenCalledWith(
      `/auth/login?returnTo=${encodeURIComponent('/previous?page=1')}`,
    )
  })

  it('passes loginOptions, with returnTo taking precedence', async () => {
    const { auth, onRedirect } = setup(SIGNED_OUT)
    await outcome(
      requireAuth(auth, {
        returnTo: '/wins',
        loginOptions: { returnTo: '/loses', connectionId: 'c1', loginHint: 'a@b.co' },
      }),
    )
    const url = new URL(onRedirect.mock.calls[0]![0], 'https://app.example')
    expect(url.searchParams.get('returnTo')).toBe('/wins')
    expect(url.searchParams.get('connection_id')).toBe('c1')
    expect(url.searchParams.get('login_hint')).toBe('a@b.co')
  })

  it('uses loginOptions.returnTo when no returnTo is given', async () => {
    const { auth, onRedirect } = setup(SIGNED_OUT)
    await outcome(requireAuth(auth, { loginOptions: { returnTo: '/from-options' } }))
    expect(onRedirect).toHaveBeenCalledWith('/auth/login?returnTo=%2Ffrom-options')
  })

  it.each([
    ['a network error', new TypeError('offline'), 200],
    ['a 500', {}, 500],
    ['an invalid response', { nope: true }, 200],
  ])('resolves false, without redirecting, after %s', async (_l, body, status) => {
    const { auth, onRedirect } = setup(body, status)
    expect(await requireAuth(auth)).toBe(false)
    expect(onRedirect).not.toHaveBeenCalled()
  })

  it('resolves false without redirecting when redirectToLogin is false', async () => {
    const { auth, onRedirect } = setup(SIGNED_OUT)
    expect(await requireAuth(auth, { redirectToLogin: false })).toBe(false)
    expect(onRedirect).not.toHaveBeenCalled()
  })

  it('stops a login loop: false on a second automatic login within 30 seconds', async () => {
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now() - 2_000))
    const { auth, onRedirect } = setup(SIGNED_OUT)
    expect(await requireAuth(auth)).toBe(false)
    expect(onRedirect).not.toHaveBeenCalled()
    expect(isLoginLoopDetected()).toBe(true)
  })

  it('two guards on one page redirect only once', async () => {
    const { auth, onRedirect } = setup(SIGNED_OUT)
    const first = requireAuth(auth)
    const second = requireAuth(auth)
    expect(await outcome(first)).toBe(PENDING)
    expect(await second).toBe(false)
    expect(onRedirect).toHaveBeenCalledTimes(1)
  })

  it('redirects again once the loop window has passed', async () => {
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now() - LOOP_WINDOW_MS - 1))
    const { auth, onRedirect } = setup(SIGNED_OUT)
    expect(await outcome(requireAuth(auth))).toBe(PENDING)
    expect(onRedirect).toHaveBeenCalledTimes(1)
  })

  it('clears the loop marker once signed in', async () => {
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now()))
    const { auth } = setup(SIGNED_IN)
    expect(await requireAuth(auth)).toBe(true)
    expect(window.sessionStorage.getItem(AUTO_LOGIN_KEY)).toBeNull()
    expect(isLoginLoopDetected()).toBe(false)
  })

  it('does not fetch again once the state is known', async () => {
    const { auth, fetch } = setup(SIGNED_IN)
    await auth.refresh()
    expect(await requireAuth(auth)).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('login-loop marker', () => {
  it('isLoginLoopDetected() is false with no marker, true within 30 s, false after', () => {
    expect(isLoginLoopDetected()).toBe(false)
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now() - 29_000))
    expect(isLoginLoopDetected()).toBe(true)
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now() - 31_000))
    expect(isLoginLoopDetected()).toBe(false)
  })

  it('ignores a garbage marker', () => {
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, 'not a number')
    expect(isLoginLoopDetected()).toBe(false)
    const login = vi.fn()
    expect(autoLogin({ login })).toBe(true)
    expect(login).toHaveBeenCalledTimes(1)
  })

  it('autoLogin() survives a storage that throws on write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const login = vi.fn()
    const owner = { login }
    expect(autoLogin(owner)).toBe(true)
    expect(autoLogin(owner)).toBe(false) // the in-memory marker still applies
    expect(login).toHaveBeenCalledTimes(1)
  })

  it('clearAutoLogin() survives a storage that throws', () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    expect(() => clearAutoLogin({})).not.toThrow()
  })

  it('isLoginLoopDetected() survives a storage that throws on read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    expect(isLoginLoopDetected()).toBe(false)
  })
})

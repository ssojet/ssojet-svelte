import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSOJet, SSOJetAuth } from '../src/lib/auth.svelte.js'
import { SSOJetSvelteError } from '../src/lib/errors.js'
import type { SSOJetOptions } from '../src/lib/types.js'
import { deferred, jsonResponse, mockFetch, SIGNED_IN, SIGNED_OUT, USER } from './helpers.js'

const stops: Array<() => void> = []

/** Creates and starts an instance, as a provider would. Stopped after each test. */
function started(options: SSOJetOptions) {
  const auth = createSSOJet(options)
  stops.push(auth.start())
  return auth
}

async function settled(auth: SSOJetAuth) {
  await vi.waitFor(() => expect(auth.isLoading).toBe(false))
}

beforeEach(() => {
  window.history.replaceState(null, '', '/current/page?tab=1#top')
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
})

describe('createSSOJet', () => {
  it('returns an SSOJetAuth and does nothing until started', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = createSSOJet({ fetch })
    expect(auth).toBeInstanceOf(SSOJetAuth)
    await new Promise((r) => setTimeout(r, 10))
    expect(fetch).not.toHaveBeenCalled()
    expect(auth.isLoading).toBe(true)
    expect(auth.user).toBeNull()
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.error).toBeNull()
  })

  it('works with no options at all', () => {
    expect(createSSOJet().baseUrl).toBe('')
  })

  it('normalises the baseUrl', () => {
    expect(createSSOJet({ baseUrl: 'https://api.example.com/' }).baseUrl).toBe(
      'https://api.example.com',
    )
  })

  it('refuses an unsafe baseUrl with invalid_config', () => {
    try {
      createSSOJet({ baseUrl: 'javascript:alert(1)' })
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(SSOJetSvelteError)
      expect((e as SSOJetSvelteError).code).toBe('invalid_config')
      expect((e as Error).message).toMatch(/http: or https:/)
    }
  })
})

describe('session check', () => {
  it('starts loading, then exposes the signed-in user', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = started({ fetch })
    expect(auth.isLoading).toBe(true)
    expect(auth.user).toBeNull()
    await settled(auth)
    expect(auth.isAuthenticated).toBe(true)
    expect(auth.user).toEqual(USER)
    expect(auth.error).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('exposes signed out', async () => {
    const auth = started({ fetch: mockFetch(jsonResponse(SIGNED_OUT)) })
    await settled(auth)
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.user).toBeNull()
    expect(auth.error).toBeNull()
  })

  it('treats 401 as signed out, not an error', async () => {
    const auth = started({ fetch: mockFetch(jsonResponse({}, 401)) })
    await settled(auth)
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.error).toBeNull()
  })

  it.each([
    ['network error', () => mockFetch(new TypeError('Failed to fetch')), 'network_error'],
    ['500', () => mockFetch(jsonResponse({}, 500)), 'http_error'],
    ['malformed JSON', () => mockFetch(new Response('not json')), 'invalid_response'],
    ['wrong shape', () => mockFetch(jsonResponse({ ok: true })), 'invalid_response'],
  ])('on %s: signed out with a typed error, no console noise', async (_l, make, code) => {
    const spy = vi.spyOn(console, 'error')
    const warn = vi.spyOn(console, 'warn')
    const auth = started({ fetch: make() })
    await settled(auth)
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.error).toBeInstanceOf(SSOJetSvelteError)
    expect(auth.error?.code).toBe(code)
    expect(spy).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('wraps a non-SSOJet failure from a custom fetch as network_error', async () => {
    const fetch = vi.fn(() => {
      throw 'boom'
    }) as unknown as typeof globalThis.fetch
    const auth = started({ fetch })
    await settled(auth)
    expect(auth.error?.code).toBe('network_error')
  })

  it('uses the global fetch when none is given, with cookies', async () => {
    const global = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(SIGNED_IN))
    const auth = started({})
    await settled(auth)
    expect(auth.isAuthenticated).toBe(true)
    expect(global).toHaveBeenCalledWith(
      '/auth/session',
      expect.objectContaining({ credentials: 'include', cache: 'no-store' }),
    )
  })

  it('uses the baseUrl', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_OUT))
    started({ fetch, baseUrl: 'https://api.example.com/' })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(fetch.mock.calls[0]![0]).toBe('https://api.example.com/auth/session')
  })

  it('reads fetch on each use (a getter can swap it)', async () => {
    const first = mockFetch(jsonResponse(SIGNED_OUT))
    const second = mockFetch(jsonResponse(SIGNED_IN))
    let current = first
    const auth = started({
      get fetch() {
        return current
      },
    })
    await settled(auth)
    current = second
    await auth.refresh()
    expect(auth.isAuthenticated).toBe(true)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('is reactive: an $effect sees each change', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_OUT), jsonResponse(SIGNED_IN))
    const auth = started({ fetch })
    const seen: string[] = []
    const cleanup = $effect.root(() => {
      $effect(() => {
        seen.push(auth.isLoading ? 'loading' : auth.isAuthenticated ? 'in' : 'out')
      })
    })
    flushSync()
    await settled(auth)
    flushSync()
    await auth.refresh()
    flushSync()
    cleanup()
    expect(seen).toEqual(['loading', 'out', 'in'])
  })

  it('an aborted check leaves the state alone', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    const auth = started({ fetch: mockFetch(abort) })
    await new Promise((r) => setTimeout(r, 10))
    expect(auth.isLoading).toBe(true)
    expect(auth.error).toBeNull()
  })
})

describe('start()', () => {
  it('counts starts: one check, listeners removed only after the last stop', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = createSSOJet({ fetch })
    const stopA = auth.start()
    const stopB = auth.start()
    await settled(auth)
    expect(fetch).toHaveBeenCalledTimes(1)

    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 6_000)
    stopA()
    stopA() // idempotent
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))

    vi.spyOn(Date, 'now').mockReturnValue(now + 20_000)
    stopB()
    window.dispatchEvent(new Event('focus'))
    await new Promise((r) => setTimeout(r, 10))
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('does not repeat a check made moments ago by whenReady()', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = createSSOJet({ fetch })
    await auth.whenReady()
    stops.push(auth.start())
    await new Promise((r) => setTimeout(r, 10))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('re-checks when started again after a pause', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = createSSOJet({ fetch })
    auth.start()()
    await settled(auth)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6_000)
    stops.push(auth.start())
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })
})

describe('refresh', () => {
  it('refresh() re-checks and updates the user', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_OUT), jsonResponse(SIGNED_IN))
    const auth = started({ fetch })
    await settled(auth)
    expect(auth.isAuthenticated).toBe(false)
    await auth.refresh()
    expect(auth.isAuthenticated).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('refresh() works without start()', async () => {
    const auth = createSSOJet({ fetch: mockFetch(jsonResponse(SIGNED_IN)) })
    await auth.refresh()
    expect(auth.user).toEqual(USER)
  })

  it('clears a previous error once a check succeeds', async () => {
    const fetch = mockFetch(new TypeError('offline'), jsonResponse(SIGNED_IN))
    const auth = started({ fetch })
    await settled(auth)
    expect(auth.error?.code).toBe('network_error')
    await auth.refresh()
    expect(auth.error).toBeNull()
    expect(auth.isAuthenticated).toBe(true)
  })

  it('keeps the user (no flicker) when a later check fails', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN), new TypeError('offline'))
    const auth = started({ fetch })
    await vi.waitFor(() => expect(auth.isAuthenticated).toBe(true))
    await auth.refresh()
    expect(auth.isAuthenticated).toBe(true)
    expect(auth.user).toEqual(USER)
    expect(auth.error?.code).toBe('network_error')
  })

  it('does not show a loading state during a refresh', async () => {
    const slow = deferred<Response>()
    const fetch = mockFetch(jsonResponse(SIGNED_IN), () => slow.promise)
    const auth = started({ fetch })
    await vi.waitFor(() => expect(auth.isAuthenticated).toBe(true))
    const p = auth.refresh()
    expect(auth.isLoading).toBe(false)
    expect(auth.isAuthenticated).toBe(true)
    slow.resolve(jsonResponse(SIGNED_IN))
    await p
  })

  it('shares one request between concurrent refresh() calls', async () => {
    const slow = deferred<Response>()
    const fetch = mockFetch(jsonResponse(SIGNED_IN), () => slow.promise)
    const auth = started({ fetch })
    await settled(auth)
    const a = auth.refresh()
    const b = auth.refresh()
    expect(a).toBe(b)
    slow.resolve(jsonResponse(SIGNED_IN))
    await Promise.all([a, b])
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('whenReady() waits for the first check and shares it', async () => {
    const slow = deferred<Response>()
    const fetch = mockFetch(() => slow.promise)
    const auth = started({ fetch })
    const ready = auth.whenReady()
    expect(auth.isLoading).toBe(true)
    slow.resolve(jsonResponse(SIGNED_IN))
    await ready
    expect(auth.isAuthenticated).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    await auth.whenReady() // already done: no new request
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('re-checks on window focus, throttled', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = started({ fetch })
    await settled(auth)
    window.dispatchEvent(new Event('focus'))
    expect(fetch).toHaveBeenCalledTimes(1) // within the throttle window

    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 6_000)
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })

  it('re-checks when the tab becomes visible, throttled', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = started({ fetch })
    await settled(auth)
    const visibility = vi.spyOn(document, 'visibilityState', 'get')
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6_000)
    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(fetch).toHaveBeenCalledTimes(1)
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })

  it('does not re-check on focus when refetchOnWindowFocus is false', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = started({ fetch, refetchOnWindowFocus: false })
    await settled(auth)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
    window.dispatchEvent(new Event('focus'))
    const ev = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(ev, 'persisted', { value: true })
    window.dispatchEvent(ev)
    await new Promise((r) => setTimeout(r, 10))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('re-checks when restored from the back/forward cache', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = started({ fetch })
    await settled(auth)
    const plain = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(plain, 'persisted', { value: false })
    window.dispatchEvent(plain)
    expect(fetch).toHaveBeenCalledTimes(1)
    const ev = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(ev, 'persisted', { value: true })
    window.dispatchEvent(ev)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  })

  it('re-checks when the session expires, and not after stop()', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const expiresAt = Math.floor(Date.now() / 1000) + 60
    const fetch = mockFetch(jsonResponse({ ...SIGNED_IN, expiresAt }), jsonResponse(SIGNED_OUT))
    const auth = createSSOJet({ fetch })
    const stop = auth.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(auth.isAuthenticated).toBe(true)
    await vi.advanceTimersByTimeAsync(59_000)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2_500)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(auth.isAuthenticated).toBe(false)

    // A new session with an expiry, then stop(): the timer is cleared.
    fetch.mockResolvedValue(jsonResponse({ ...SIGNED_IN, expiresAt: expiresAt + 600 }))
    await auth.refresh()
    stop()
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('caps the expiry timer at one day and floors it at one second', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const far = Math.floor(Date.now() / 1000) + 365 * 24 * 3600
    const past = Math.floor(Date.now() / 1000) - 3600
    const fetch = mockFetch(
      jsonResponse({ ...SIGNED_IN, expiresAt: far }),
      jsonResponse({ ...SIGNED_IN, expiresAt: past }),
      jsonResponse(SIGNED_IN),
    )
    stops.push(createSSOJet({ fetch }).start())
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000)
    expect(fetch).toHaveBeenCalledTimes(2) // the day cap fired
    await vi.advanceTimersByTimeAsync(999)
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(3) // the one-second floor
  })
})

describe('login and logout', () => {
  async function ready(options: SSOJetOptions = {}) {
    const onRedirect = vi.fn()
    const fetch = vi.fn(async () => jsonResponse(SIGNED_IN))
    const auth = started({ fetch, onRedirect, ...options })
    await settled(auth)
    return { auth, onRedirect, fetch }
  }

  it('login() navigates to /auth/login and returns to the current page by default', async () => {
    const { auth, onRedirect, fetch } = await ready()
    auth.login()
    expect(onRedirect).toHaveBeenCalledWith(
      `/auth/login?returnTo=${encodeURIComponent('/current/page?tab=1#top')}`,
    )
    expect(fetch).toHaveBeenCalledTimes(1) // navigation, not a fetch
  })

  it('login() encodes returnTo, connectionId, loginHint and params', async () => {
    const { auth, onRedirect } = await ready({ baseUrl: 'https://api.example.com' })
    auth.login({
      returnTo: '/a b?x=1&y=2',
      connectionId: 'conn_1',
      loginHint: 'ada@acme.com',
      params: { prompt: 'login' },
    })
    const url = new URL(onRedirect.mock.calls[0]![0])
    expect(url.origin + url.pathname).toBe('https://api.example.com/auth/login')
    expect(url.searchParams.get('returnTo')).toBe('/a b?x=1&y=2')
    expect(url.searchParams.get('connection_id')).toBe('conn_1')
    expect(url.searchParams.get('login_hint')).toBe('ada@acme.com')
    expect(url.searchParams.get('prompt')).toBe('login')
  })

  it('keeps connection_id and login_hint from params when the options are not set', async () => {
    const { auth, onRedirect } = await ready()
    auth.login({ params: { connection_id: 'p_conn', login_hint: 'p@acme.com' } })
    const url = new URL(onRedirect.mock.calls[0]![0], 'https://app.example')
    expect(url.searchParams.get('connection_id')).toBe('p_conn')
    expect(url.searchParams.get('login_hint')).toBe('p@acme.com')
  })

  it('params cannot override returnTo, connection_id or login_hint', async () => {
    const { auth, onRedirect } = await ready()
    auth.login({
      returnTo: '/safe',
      params: { returnTo: 'https://evil.example', connection_id: 'x', login_hint: 'y' },
      connectionId: 'real',
      loginHint: 'ada@acme.com',
    })
    const url = new URL(onRedirect.mock.calls[0]![0], 'https://app.example')
    expect(url.searchParams.get('returnTo')).toBe('/safe')
    expect(url.searchParams.get('connection_id')).toBe('real')
    expect(url.searchParams.get('login_hint')).toBe('ada@acme.com')
  })

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])(
    'login() never puts an off-site returnTo (%s) in the URL',
    async (bad) => {
      const { auth, onRedirect } = await ready()
      auth.login({ returnTo: bad })
      const url = new URL(onRedirect.mock.calls[0]![0], 'https://app.example')
      expect(url.searchParams.get('returnTo')).toBe('/current/page?tab=1#top')
    },
  )

  it('logout() navigates to /auth/logout without first clearing state', async () => {
    const { auth, onRedirect } = await ready()
    auth.logout({ returnTo: '/bye' })
    expect(onRedirect).toHaveBeenCalledWith('/auth/logout?returnTo=%2Fbye')
    expect(onRedirect).toHaveBeenCalledTimes(1)
    expect(auth.isAuthenticated).toBe(true)
    expect(auth.user).toEqual(USER)
  })

  it('logout() defaults returnTo to / and rejects off-site targets', async () => {
    const { auth, onRedirect } = await ready()
    auth.logout({ returnTo: 'https://evil.example' })
    auth.logout()
    expect(onRedirect).toHaveBeenNthCalledWith(1, '/auth/logout?returnTo=%2F')
    expect(onRedirect).toHaveBeenNthCalledWith(2, '/auth/logout?returnTo=%2F')
  })

  it('login and logout are bound: safe to destructure', async () => {
    const { auth, onRedirect } = await ready({ baseUrl: '/api' })
    const { login, logout, refresh } = auth
    login({ returnTo: '/x' })
    logout()
    await refresh()
    expect(onRedirect).toHaveBeenNthCalledWith(1, '/api/auth/login?returnTo=%2Fx')
    expect(onRedirect).toHaveBeenNthCalledWith(2, '/api/auth/logout?returnTo=%2F')
  })

  it('uses window.location.assign when no onRedirect is given', async () => {
    const assign = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, assign, pathname: '/p', search: '', hash: '' },
    })
    try {
      const auth = started({ fetch: vi.fn(async () => jsonResponse(SIGNED_OUT)) })
      await settled(auth)
      auth.login()
      expect(assign).toHaveBeenCalledWith('/auth/login?returnTo=%2Fp')
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })
})

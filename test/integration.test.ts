// @vitest-environment-options { "url": "http://127.0.0.1:4421/" }
//
// End to end, over real HTTP: this package in jsdom, against a separate Node
// process running Hono with the real `@ssojet/hono` adapter from npm and a
// mock OIDC identity provider (see integration/backend.mjs).
//
// jsdom cannot follow a full-page navigation, and Node's fetch keeps no
// cookies, so `Browser` below plays the browser: a cookie jar that obeys the
// fetch `credentials` mode, and top-level navigations that follow redirects
// across origins.
import { type ChildProcess, spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SSOJetAuth } from '../src/lib/auth.svelte.js'
import { requireAuth } from '../src/lib/guard.js'
import { AUTO_LOGIN_KEY } from '../src/lib/loop.js'
import type { SignInButtonProps } from '../src/lib/types.js'
import App from './fixtures/App.svelte'

const APP = 'http://127.0.0.1:4421'
const IDP = 'http://127.0.0.1:4422'
const nodeFetch = globalThis.fetch

class Browser {
  readonly jar = new Map<string, string>()
  readonly requests: Array<{ url: string; credentials: RequestCredentials | undefined }> = []

  /** The `fetch` the SDK uses: cookies only as the credentials mode allows. */
  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input), APP)
    this.requests.push({ url: url.href, credentials: init?.credentials })
    const mode = init?.credentials ?? 'same-origin'
    const send = mode === 'include' || (mode === 'same-origin' && url.origin === APP)
    const headers = new Headers(init?.headers)
    if (send && url.origin === APP && this.jar.size) headers.set('cookie', this.cookieHeader())
    const res = await nodeFetch(url, { ...init, headers, redirect: 'manual' })
    if (send) this.store(url, res)
    return res
  }

  /** A top-level navigation: follows redirects, returns where the browser lands. */
  async navigate(target: string): Promise<{ url: URL; hops: URL[]; body: string }> {
    let url = new URL(target, APP)
    const hops: URL[] = []
    for (let i = 0; i < 10; i++) {
      hops.push(url)
      const headers = new Headers({ accept: 'text/html' })
      if (url.origin === APP && this.jar.size) headers.set('cookie', this.cookieHeader())
      const res = await nodeFetch(url, { headers, redirect: 'manual' })
      this.store(url, res)
      const location = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && location) {
        url = new URL(location, url)
        continue
      }
      return { url, hops, body: await res.text() }
    }
    throw new Error('too many redirects')
  }

  setCookies: string[] = []

  private store(url: URL, res: Response) {
    if (url.origin !== APP) return
    for (const line of res.headers.getSetCookie()) {
      this.setCookies.push(line)
      const [pair = '', ...attrs] = line.split(';').map((s) => s.trim())
      const eq = pair.indexOf('=')
      const name = pair.slice(0, eq)
      const value = pair.slice(eq + 1)
      const expired = attrs.some((a) => /^max-age=0$/i.test(a)) || value === ''
      if (expired) this.jar.delete(name)
      else this.jar.set(name, value)
    }
  }

  private cookieHeader() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ')
  }
}

let backend: ChildProcess
let log = ''

beforeAll(async () => {
  backend = spawn(
    process.execPath,
    // jsdom replaces the global URL, so build the path from the file name.
    [join(dirname(fileURLToPath(import.meta.url)), 'integration', 'backend.mjs')],
    { env: { ...process.env, APP_PORT: '4421', IDP_PORT: '4422' }, stdio: 'pipe' },
  )
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`backend did not start:\n${log}`)), 15_000)
    backend.stdout?.on('data', (d) => {
      log += d
      if (log.includes('ready')) {
        clearTimeout(timer)
        resolve()
      }
    })
    backend.stderr?.on('data', (d) => {
      log += d
    })
    backend.once('exit', (code) => reject(new Error(`backend exited ${code}:\n${log}`)))
  })
}, 20_000)

afterAll(() => {
  backend?.kill()
})

let browser: Browser

beforeEach(() => {
  browser = new Browser()
  window.history.replaceState(null, '', '/')
})

/** Loads the app at `path`, as a fresh page would, and waits for the first check. */
async function openPage(
  path: string,
  extra: { signIn?: Omit<SignInButtonProps, 'children'>; protect?: boolean } = {},
) {
  window.history.replaceState(null, '', path)
  const onRedirect = vi.fn<(url: string) => void>()
  let auth!: SSOJetAuth
  const view = render(App, {
    options: { fetch: browser.fetch, onRedirect },
    onAuth: (a: SSOJetAuth) => {
      auth = a
    },
    ...extra,
  })
  await waitFor(() => expect(auth.isLoading).toBe(false))
  return { auth, onRedirect, view }
}

/** Signs in through the whole flow and returns the landing URL. */
async function signIn(path = '/reports?q=1') {
  const page = await openPage(path)
  await fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
  const landing = await browser.navigate(page.onRedirect.mock.calls[0]![0])
  page.view.unmount()
  return landing
}

describe('against the real @ssojet/hono adapter', () => {
  it('signed out: the session endpoint answers signed out, SignedOut shows', async () => {
    const { auth } = await openPage('/')
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.user).toBeNull()
    expect(auth.error).toBeNull()
    expect(screen.getByTestId('state').textContent).toBe('out')
    expect(screen.getByRole('button', { name: 'Log in' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull()

    expect(browser.requests).toEqual([{ url: `${APP}/auth/session`, credentials: 'include' }])
    const raw = await nodeFetch(`${APP}/auth/session`)
    expect(raw.headers.get('cache-control')).toContain('no-store')
    expect(await raw.json()).toEqual({ isAuthenticated: false, user: null })
  })

  it('login: the redirect URL and its parameters reach the identity provider', async () => {
    const { onRedirect } = await openPage('/reports?q=1', {
      signIn: { loginHint: 'ada@acme.com', params: { connection: 'conn_1', prompt: 'login' } },
    })
    await fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    expect(onRedirect).toHaveBeenCalledTimes(1)
    const login = new URL(onRedirect.mock.calls[0]![0], APP)
    expect(login.pathname).toBe('/auth/login')
    expect(login.searchParams.get('returnTo')).toBe('/reports?q=1')
    expect(login.searchParams.get('login_hint')).toBe('ada@acme.com')

    const { hops, url } = await browser.navigate(login.href)
    // app /auth/login -> IdP /authorize -> app /auth/callback -> returnTo
    expect(hops.map((h) => `${h.origin}${h.pathname}`)).toEqual([
      `${APP}/auth/login`,
      `${IDP}/authorize`,
      `${APP}/auth/callback`,
      `${APP}/reports`,
    ])
    const authorize = hops[1]!.searchParams
    expect(authorize.get('client_id')).toBe('client-abc')
    expect(authorize.get('redirect_uri')).toBe(`${APP}/auth/callback`)
    expect(authorize.get('response_type')).toBe('code')
    expect(authorize.get('code_challenge_method')).toBe('S256')
    expect(authorize.get('scope')).toContain('openid')
    expect(authorize.get('login_hint')).toBe('ada@acme.com')
    expect(authorize.get('connection')).toBe('conn_1')
    expect(authorize.get('prompt')).toBe('login')
    expect(`${url.pathname}${url.search}`).toBe('/reports?q=1')

    // The session lives in an httpOnly cookie the page's script never sees.
    const session = browser.setCookies.find((c) => c.startsWith('__ssojet_session'))
    expect(session).toMatch(/HttpOnly/i)
    expect(session).toMatch(/SameSite=Lax/i)
  })

  it('signed in: the user is exposed, and no token reaches the browser', async () => {
    await signIn()
    const { auth } = await openPage('/reports?q=1', { protect: true })
    expect(auth.isAuthenticated).toBe(true)
    expect(auth.error).toBeNull()
    expect(auth.user).toMatchObject({ sub: 'user-1', email: 'ada@acme.com', name: 'Ada Lovelace' })
    expect(auth.user?.claims).toMatchObject({
      tenant_id: 't-1',
      iss: 'https://test-tenant.auth.ssojet.com/',
    })
    expect(auth.user?.claims).not.toHaveProperty('nonce')
    expect(screen.getByTestId('name').textContent).toBe('Ada Lovelace')
    expect(screen.getByRole('button', { name: 'Log out' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Log in' })).toBeNull()
    expect(screen.getByText('secret report')).toBeTruthy()

    const raw = await browser.fetch(`${APP}/auth/session`, { credentials: 'include' })
    const text = await raw.text()
    expect(JSON.parse(text)).toMatchObject({ isAuthenticated: true, expiresAt: expect.any(Number) })
    expect(text).not.toContain('SECRET-')
    expect(text).not.toMatch(/eyJ[\w-]+\.[\w-]+\./) // no JWT
    expect(JSON.stringify(auth.user)).not.toContain('SECRET-')
  })

  it('without credentials the session cookie is not sent: signed out', async () => {
    await signIn()
    const res = await browser.fetch(`${APP}/auth/session`, { credentials: 'omit' })
    expect(await res.json()).toEqual({ isAuthenticated: false, user: null })
  })

  it('logout: the session ends and the app sees signed out', async () => {
    await signIn()
    const { auth, onRedirect, view } = await openPage('/reports')
    expect(auth.isAuthenticated).toBe(true)
    await fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(onRedirect).toHaveBeenCalledWith('/auth/logout?returnTo=%2F')
    // The SDK leaves its state alone until the page goes.
    expect(auth.isAuthenticated).toBe(true)

    const landing = await browser.navigate(onRedirect.mock.calls[0]![0])
    expect(landing.url.href).toBe(`${APP}/`)
    expect(browser.jar.has('__ssojet_session')).toBe(false)
    view.unmount()

    const after = await openPage('/')
    expect(after.auth.isAuthenticated).toBe(false)
    expect(after.auth.user).toBeNull()
    expect(screen.getByRole('button', { name: 'Log in' })).toBeTruthy()
  })

  it('a protected page sends a signed-out user through login and back', async () => {
    const page = await openPage('/admin/users?page=2', { protect: true })
    expect(screen.queryByText('secret report')).toBeNull()
    await waitFor(() => expect(page.onRedirect).toHaveBeenCalledTimes(1))
    expect(screen.getByText('checking')).toBeTruthy()
    expect(window.sessionStorage.getItem(AUTO_LOGIN_KEY)).not.toBeNull()

    const landing = await browser.navigate(page.onRedirect.mock.calls[0]![0])
    expect(`${landing.url.pathname}${landing.url.search}`).toBe('/admin/users?page=2')
    page.view.unmount()

    const back = await openPage('/admin/users?page=2', { protect: true })
    expect(screen.getByText('secret report')).toBeTruthy()
    expect(await requireAuth(back.auth)).toBe(true)
    await waitFor(() => expect(window.sessionStorage.getItem(AUTO_LOGIN_KEY)).toBeNull())
    expect(back.onRedirect).not.toHaveBeenCalled()
  })

  it('an off-site returnTo never leaves the app, in the SDK or the adapter', async () => {
    const { onRedirect } = await openPage('/here', {
      signIn: { returnTo: 'https://evil.example/' },
    })
    await fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    const login = new URL(onRedirect.mock.calls[0]![0], APP)
    expect(login.searchParams.get('returnTo')).toBe('/here')
    expect((await browser.navigate(login.href)).url.href).toBe(`${APP}/here`)

    // Bypassing the SDK: the adapter sanitises again.
    const direct = await new Browser().navigate('/auth/login?returnTo=https%3A%2F%2Fevil.example')
    expect(direct.url.href).toBe(`${APP}/`)
  })
})

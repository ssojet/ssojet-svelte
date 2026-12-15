import { fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSOJet, type SSOJetAuth } from '../src/lib/auth.svelte.js'
import { SSOJetSvelteError } from '../src/lib/errors.js'
import { AUTO_LOGIN_KEY } from '../src/lib/loop.js'
import type { SSOJetOptions } from '../src/lib/types.js'
import Buttons from './fixtures/Buttons.svelte'
import NoProvider from './fixtures/NoProvider.svelte'
import Protected from './fixtures/Protected.svelte'
import Signed from './fixtures/Signed.svelte'
import WithContext from './fixtures/WithContext.svelte'
import WithProvider from './fixtures/WithProvider.svelte'
import { deferred, jsonResponse, mockFetch, SIGNED_IN, SIGNED_OUT, USER } from './helpers.js'

function opts(body: unknown, status = 200): Required<Pick<SSOJetOptions, 'fetch' | 'onRedirect'>> {
  return {
    fetch: mockFetch(body instanceof Error ? body : jsonResponse(body, status)),
    onRedirect: vi.fn(),
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => {
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/private?x=1')
})

describe('<SSOJetProvider>', () => {
  it('checks the session once on mount and exposes it through getSSOJet()', async () => {
    const options = opts(SIGNED_IN)
    let seen: SSOJetAuth | undefined
    render(WithProvider, { options, onAuth: (a: SSOJetAuth) => (seen = a) })
    expect(screen.getByTestId('state').textContent).toBe('loading')
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('in'))
    expect(screen.getByTestId('name').textContent).toBe(USER.name)
    expect(seen?.user).toEqual(USER)
    expect(options.fetch).toHaveBeenCalledTimes(1)
    expect(options.fetch).toHaveBeenCalledWith(
      '/auth/session',
      expect.objectContaining({ credentials: 'include' }),
    )
  })

  it('passes baseUrl through', async () => {
    const options = { ...opts(SIGNED_OUT), baseUrl: 'https://api.example.com' }
    render(WithProvider, { options })
    await waitFor(() => expect(options.fetch).toHaveBeenCalled())
    expect((options.fetch as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toBe(
      'https://api.example.com/auth/session',
    )
  })

  it('shows the error code after a failed check', async () => {
    render(WithProvider, { options: opts({}, 500) })
    await waitFor(() => expect(screen.getByTestId('error').textContent).toBe('http_error'))
    expect(screen.getByTestId('state').textContent).toBe('out')
  })

  it('refuses an unsafe baseUrl on mount', () => {
    expect(() =>
      render(WithProvider, { options: { ...opts(SIGNED_OUT), baseUrl: '//evil.example' } }),
    ).toThrow(SSOJetSvelteError)
  })

  it('uses a given auth instance instead of creating one', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = createSSOJet({ fetch })
    let seen: SSOJetAuth | undefined
    render(WithProvider, { auth, onAuth: (a: SSOJetAuth) => (seen = a) })
    expect(seen).toBe(auth)
    await waitFor(() => expect(auth.isAuthenticated).toBe(true))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('stops checking on unmount', async () => {
    const options = opts(SIGNED_IN)
    const { unmount } = render(WithProvider, { options })
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('in'))
    unmount()
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
    window.dispatchEvent(new Event('focus'))
    await sleep(10)
    expect(options.fetch).toHaveBeenCalledTimes(1)
  })

  it('renders hostile claim values as text, never HTML', async () => {
    const evil = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>'
    const fetch = mockFetch(
      jsonResponse({ isAuthenticated: true, user: { sub: 'u', name: evil, claims: {} } }),
    )
    render(WithProvider, { options: { fetch } })
    await waitFor(() => expect(screen.getByTestId('name').textContent).toBe(evil))
    expect(document.querySelector('img')).toBeNull()
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined()
  })
})

describe('setSSOJetContext / getSSOJet', () => {
  it('setSSOJetContext() provides and starts an instance', async () => {
    const fetch = mockFetch(jsonResponse(SIGNED_IN))
    const auth = createSSOJet({ fetch })
    render(WithContext, { auth })
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('in'))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('getSSOJet() throws missing_provider without a provider', () => {
    try {
      render(NoProvider)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(SSOJetSvelteError)
      expect((e as SSOJetSvelteError).code).toBe('missing_provider')
    }
  })

  it('getSSOJet() throws missing_provider outside a component', async () => {
    const { getSSOJet } = await import('../src/lib/context.js')
    try {
      getSSOJet()
      expect.unreachable()
    } catch (e) {
      expect((e as SSOJetSvelteError).code).toBe('missing_provider')
    }
  })
})

describe('SignedIn / SignedOut', () => {
  it('render nothing while loading (no flicker)', () => {
    const pending = deferred<Response>()
    render(Signed, { options: { fetch: mockFetch(() => pending.promise) } })
    expect(screen.queryByText('in')).toBeNull()
    expect(screen.queryByText('out')).toBeNull()
  })

  it('signed in: only SignedIn renders', async () => {
    render(Signed, { options: opts(SIGNED_IN) })
    await screen.findByText('in')
    expect(screen.queryByText('out')).toBeNull()
  })

  it('signed out: only SignedOut renders', async () => {
    render(Signed, { options: opts(SIGNED_OUT) })
    await screen.findByText('out')
    expect(screen.queryByText('in')).toBeNull()
  })

  it('after a failed check: SignedOut renders', async () => {
    render(Signed, { options: opts(new TypeError('offline')) })
    await screen.findByText('out')
  })
})

describe('ProtectedRoute', () => {
  it('shows the fallback while loading', () => {
    const pending = deferred<Response>()
    render(Protected, { options: { fetch: mockFetch(() => pending.promise) } })
    expect(screen.getByText('loading')).toBeTruthy()
    expect(screen.queryByText('secret')).toBeNull()
  })

  it('renders nothing while loading when there is no fallback', () => {
    const pending = deferred<Response>()
    const { container } = render(Protected, {
      options: { fetch: mockFetch(() => pending.promise) },
      withFallback: false,
    })
    expect(container.textContent?.trim()).toBe('')
  })

  it('renders children for a signed-in user, without redirecting', async () => {
    const options = opts(SIGNED_IN)
    render(Protected, { options })
    await screen.findByText('secret')
    expect(options.onRedirect).not.toHaveBeenCalled()
  })

  it('sends a signed-out user to login once, returning to this page', async () => {
    const options = opts(SIGNED_OUT)
    render(Protected, { options })
    await waitFor(() => expect(options.onRedirect).toHaveBeenCalledTimes(1))
    expect(options.onRedirect).toHaveBeenCalledWith(
      `/auth/login?returnTo=${encodeURIComponent('/private?x=1')}`,
    )
    await sleep(20)
    expect(options.onRedirect).toHaveBeenCalledTimes(1)
    expect(options.fetch).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('secret')).toBeNull()
    expect(screen.getByText('loading')).toBeTruthy()
    expect(window.sessionStorage.getItem(AUTO_LOGIN_KEY)).not.toBeNull()
  })

  it('passes loginOptions to login', async () => {
    const options = opts(SIGNED_OUT)
    render(Protected, { options, loginOptions: { connectionId: 'c1', returnTo: '/after' } })
    await waitFor(() => expect(options.onRedirect).toHaveBeenCalled())
    const url = new URL(
      (options.onRedirect as ReturnType<typeof vi.fn>).mock.calls[0]![0],
      'https://app.example',
    )
    expect(url.searchParams.get('connection_id')).toBe('c1')
    expect(url.searchParams.get('returnTo')).toBe('/after')
  })

  it('never redirects after a failed session check (no outage loop)', async () => {
    const options = opts(new TypeError('offline'))
    render(Protected, { options, unauthenticatedText: 'unavailable' })
    await screen.findByText('unavailable')
    expect(options.onRedirect).not.toHaveBeenCalled()
    expect(screen.queryByText('secret')).toBeNull()
  })

  it.each([500, 404])('never redirects after an HTTP %i', async (status) => {
    const options = opts({}, status)
    render(Protected, { options, unauthenticatedText: 'unavailable' })
    await screen.findByText('unavailable')
    expect(options.onRedirect).not.toHaveBeenCalled()
  })

  it('falls back to `fallback` when there is no `unauthenticated`', async () => {
    const options = opts(new TypeError('offline'))
    render(Protected, { options })
    await waitFor(() => expect(options.fetch).toHaveBeenCalled())
    await sleep(10)
    expect(screen.getByText('loading')).toBeTruthy()
    expect(options.onRedirect).not.toHaveBeenCalled()
  })

  it('does not redirect when redirectToLogin is false', async () => {
    const options = opts(SIGNED_OUT)
    render(Protected, { options, redirectToLogin: false, unauthenticatedText: 'please log in' })
    await screen.findByText('please log in')
    expect(options.onRedirect).not.toHaveBeenCalled()
  })

  it('stops a login loop: no second automatic redirect within 30 seconds', async () => {
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now() - 2_000))
    const options = opts(SIGNED_OUT)
    render(Protected, { options, unauthenticatedText: 'cookie blocked' })
    await screen.findByText('cookie blocked')
    expect(options.onRedirect).not.toHaveBeenCalled()
  })

  it('redirects again once the loop window has passed', async () => {
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now() - 60_000))
    const options = opts(SIGNED_OUT)
    render(Protected, { options })
    await waitFor(() => expect(options.onRedirect).toHaveBeenCalledTimes(1))
  })

  it('clears the loop marker once signed in', async () => {
    window.sessionStorage.setItem(AUTO_LOGIN_KEY, String(Date.now()))
    render(Protected, { options: opts(SIGNED_IN) })
    await screen.findByText('secret')
    await waitFor(() => expect(window.sessionStorage.getItem(AUTO_LOGIN_KEY)).toBeNull())
  })

  it('still stops a loop when sessionStorage is unavailable', async () => {
    const getter = vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const fetch = mockFetch(jsonResponse(SIGNED_OUT))
    const onRedirect = vi.fn()
    const auth = createSSOJet({ fetch, onRedirect })
    const first = render(WithContext, { auth })
    await waitFor(() => expect(auth.isLoading).toBe(false))
    const { autoLogin } = await import('../src/lib/loop.js')
    expect(autoLogin(auth)).toBe(true)
    expect(autoLogin(auth)).toBe(false) // in-memory marker
    expect(onRedirect).toHaveBeenCalledTimes(1)
    first.unmount()
    getter.mockRestore()
  })
})

describe('logout from a protected page', () => {
  it('only logs out: ProtectedRoute does not start a new login', async () => {
    const options = opts(SIGNED_IN)
    render(Protected, { options, withSignOut: true })
    await fireEvent.click(await screen.findByRole('button', { name: 'Log out' }))
    await sleep(20)
    expect(options.onRedirect).toHaveBeenCalledTimes(1)
    expect(options.onRedirect).toHaveBeenCalledWith('/auth/logout?returnTo=%2F')
  })
})

describe('buttons', () => {
  it('SignInButton starts login with its props and passes attributes through', async () => {
    const options = opts(SIGNED_OUT)
    render(Buttons, {
      options,
      signIn: {
        returnTo: '/dashboard',
        connectionId: 'c1',
        loginHint: 'ada@acme.com',
        params: { prompt: 'login' },
        class: 'btn',
        'aria-label': 'Log in',
      },
    })
    const btn = await screen.findByRole('button', { name: 'Log in' })
    expect(btn.getAttribute('type')).toBe('button')
    expect(btn.className).toBe('btn')
    await fireEvent.click(btn)
    const url = new URL(
      (options.onRedirect as ReturnType<typeof vi.fn>).mock.calls[0]![0],
      'https://app.example',
    )
    expect(url.pathname).toBe('/auth/login')
    expect(url.searchParams.get('returnTo')).toBe('/dashboard')
    expect(url.searchParams.get('connection_id')).toBe('c1')
    expect(url.searchParams.get('login_hint')).toBe('ada@acme.com')
    expect(url.searchParams.get('prompt')).toBe('login')
  })

  it('SignInButton without props returns to the current page', async () => {
    const options = opts(SIGNED_OUT)
    render(Buttons, { options })
    await fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
    expect(options.onRedirect).toHaveBeenCalledWith(
      `/auth/login?returnTo=${encodeURIComponent('/private?x=1')}`,
    )
  })

  it('SignInButton refuses an off-site returnTo', async () => {
    const options = opts(SIGNED_OUT)
    render(Buttons, { options, signIn: { returnTo: 'https://evil.example' } })
    await fireEvent.click(await screen.findByRole('button', { name: 'Log in' }))
    expect(options.onRedirect).toHaveBeenCalledWith(
      `/auth/login?returnTo=${encodeURIComponent('/private?x=1')}`,
    )
  })

  it('a button cannot be turned into a submit button', async () => {
    render(Buttons, {
      options: opts(SIGNED_OUT),
      signIn: { type: 'submit' } as unknown as Record<string, never>,
    })
    const btn = await screen.findByRole('button', { name: 'Log in' })
    expect(btn.getAttribute('type')).toBe('button')
  })

  it('passes disabled through', async () => {
    render(Buttons, { options: opts(SIGNED_OUT), signIn: { disabled: true } })
    const btn = await screen.findByRole('button', { name: 'Log in' })
    expect((btn as HTMLButtonElement).disabled).toBe(true)
  })

  it('SignOutButton logs out, with custom children', async () => {
    const options = opts(SIGNED_IN)
    render(Buttons, { options, signOut: { returnTo: '/bye' }, signOutLabel: 'Sign out' })
    await fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(options.onRedirect).toHaveBeenCalledWith('/auth/logout?returnTo=%2Fbye')
  })

  it('SignOutButton defaults to "Log out" and returnTo /', async () => {
    const options = opts(SIGNED_IN)
    render(Buttons, { options, signOut: { returnTo: '//evil.example' } })
    await fireEvent.click(await screen.findByRole('button', { name: 'Log out' }))
    expect(options.onRedirect).toHaveBeenCalledWith('/auth/logout?returnTo=%2F')
  })
})

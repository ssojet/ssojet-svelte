// Runs in Node with no DOM, with every component compiled for the server.
import { render } from 'svelte/server'
import { describe, expect, it, vi } from 'vitest'
import * as sdk from '../src/lib/index.js'
import Buttons from './fixtures/Buttons.svelte'
import Protected from './fixtures/Protected.svelte'
import Signed from './fixtures/Signed.svelte'
import SignOut from './fixtures/SignOut.svelte'
import WithContext from './fixtures/WithContext.svelte'
import WithProvider from './fixtures/WithProvider.svelte'
import { jsonResponse, mockFetch, SIGNED_IN } from './helpers.js'

function serverOptions() {
  return { fetch: mockFetch(jsonResponse(SIGNED_IN)), onRedirect: vi.fn() }
}

describe('server-side rendering', () => {
  it('has no window or document here', () => {
    expect(typeof window).toBe('undefined')
    expect(typeof document).toBe('undefined')
  })

  it('imports without touching browser globals', () => {
    expect(typeof sdk.createSSOJet).toBe('function')
    expect(typeof sdk.SSOJetProvider).toBe('function')
  })

  it('a module-level instance can be created on the server and stays loading', async () => {
    const options = serverOptions()
    const auth = sdk.createSSOJet(options)
    const stop = auth.start()
    await auth.refresh()
    await auth.whenReady()
    stop()
    expect(auth.isLoading).toBe(true)
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.user).toBeNull()
    expect(options.fetch).not.toHaveBeenCalled()
  })

  it('login and logout without onRedirect are no-ops on the server', () => {
    const auth = sdk.createSSOJet({})
    expect(() => auth.login()).not.toThrow()
    expect(() => auth.logout()).not.toThrow()
  })

  it("a 'post' logout() does nothing on the server, and does not navigate instead", () => {
    const onRedirect = vi.fn()
    const auth = sdk.createSSOJet({ onRedirect, logoutMethod: 'post' })
    expect(() => auth.logout()).not.toThrow()
    expect(() => sdk.createSSOJet({ onRedirect }).logout({ method: 'post' })).not.toThrow()
    expect(onRedirect).not.toHaveBeenCalled()
  })

  it('<SignOutButton> server-renders the same markup in both modes', () => {
    const html = (options: { logoutMethod?: 'get' | 'post' }) =>
      render(SignOut, { props: { options, props: { returnTo: '/bye', class: 'btn' } } }).body
    const before =
      '<!--[--><div data-testid="root"><button class="btn" type="button"><!--[-1-->Log out<!--]--></button><!----><!----></div><!--]-->'
    expect(html({})).toBe(before)
    expect(html({ logoutMethod: 'post' })).toBe(before)
  })

  it('renders the provider as "loading", without fetching', () => {
    const options = serverOptions()
    const { body } = render(WithProvider, { props: { options } })
    expect(body).toContain('loading')
    expect(options.fetch).not.toHaveBeenCalled()
  })

  it('renders with setSSOJetContext() too', () => {
    const auth = sdk.createSSOJet(serverOptions())
    const { body } = render(WithContext, { props: { auth } })
    expect(body).toContain('loading')
  })

  it('SignedIn and SignedOut render nothing', () => {
    const { body } = render(Signed, { props: { options: serverOptions() } })
    expect(body).not.toMatch(/<span>(in|out)<\/span>/)
  })

  it('ProtectedRoute renders the fallback, never the content, and does not redirect', () => {
    const options = serverOptions()
    const { body } = render(Protected, { props: { options } })
    expect(body).toContain('loading')
    expect(body).not.toContain('secret')
    expect(options.onRedirect).not.toHaveBeenCalled()
  })

  it('the buttons render', () => {
    const { body } = render(Buttons, { props: { options: serverOptions() } })
    expect(body).toContain('Log in')
    expect(body).toContain('Log out')
    expect(body).toContain('type="button"')
  })

  it('requireAuth() resolves false on the server, without fetching or redirecting', async () => {
    const options = serverOptions()
    const auth = sdk.createSSOJet(options)
    expect(await sdk.requireAuth(auth)).toBe(false)
    expect(options.fetch).not.toHaveBeenCalled()
    expect(options.onRedirect).not.toHaveBeenCalled()
  })

  it('isLoginLoopDetected() is false on the server', () => {
    expect(sdk.isLoginLoopDetected()).toBe(false)
  })

  it('still refuses an unsafe baseUrl on the server', () => {
    try {
      // render() is lazy: the component runs when the body is read.
      void render(WithProvider, { props: { options: { baseUrl: 'data:x' } } }).body
      expect.unreachable()
    } catch (e) {
      expect((e as sdk.SSOJetSvelteError).name).toBe('SSOJetSvelteError')
      expect((e as sdk.SSOJetSvelteError).code).toBe('invalid_config')
    }
  })
})

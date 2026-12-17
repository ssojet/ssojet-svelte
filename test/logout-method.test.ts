import { fireEvent, render, screen } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSSOJet } from '../src/lib/auth.svelte.js'
import { SSOJetSvelteError } from '../src/lib/errors.js'
import type { SignOutButtonProps, SSOJetOptions } from '../src/lib/types.js'
import SignOut from './fixtures/SignOut.svelte'
import { jsonResponse, mockFetch, SIGNED_IN } from './helpers.js'

let submit: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  // jsdom does not navigate; record the submission instead.
  submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {})
})
afterEach(() => {
  for (const f of Array.from(document.querySelectorAll('body > form'))) f.remove()
})

/** The one submitted form, as plain data. */
function submitted() {
  expect(submit).toHaveBeenCalledTimes(1)
  const form = submit.mock.contexts[0] as HTMLFormElement
  expect(form.isConnected).toBe(true)
  return {
    method: form.getAttribute('method'),
    action: form.getAttribute('action'),
    target: form.getAttribute('target'),
    hidden: form.hidden,
    fields: Array.from(form.elements).map((e) => {
      const i = e as HTMLInputElement
      return [i.type, i.name, i.value]
    }),
  }
}

function signOut(props: Omit<SignOutButtonProps, 'children'> = {}, options: SSOJetOptions = {}) {
  const onRedirect = vi.fn()
  render(SignOut, {
    props: {
      options: { fetch: mockFetch(jsonResponse(SIGNED_IN)), onRedirect, ...options },
      props,
    },
  })
  return { onRedirect, root: screen.getByTestId('root') }
}

const ALL_ATTRIBUTES = {
  returnTo: '/bye',
  class: 'btn',
  disabled: false,
  id: 'out',
  'aria-label': 'Sign out',
  'data-x': '1',
  style: 'color: red',
}

describe('backward compatibility: the default is the GET logout of earlier releases', () => {
  it('logout() navigates with window.location.assign to the exact same URLs', () => {
    const assign = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, assign, pathname: '/p', search: '', hash: '' },
    })
    try {
      const auth = createSSOJet({ baseUrl: 'https://api.example.com/v1' })
      auth.logout()
      auth.logout({ returnTo: '/bye?x=1#h' })
      auth.logout({ returnTo: 'https://evil.example' })
      expect(assign.mock.calls).toEqual([
        ['https://api.example.com/v1/auth/logout?returnTo=%2F'],
        ['https://api.example.com/v1/auth/logout?returnTo=%2Fbye%3Fx%3D1%23h'],
        ['https://api.example.com/v1/auth/logout?returnTo=%2F'],
      ])
      expect(submit).not.toHaveBeenCalled()
      expect(document.querySelectorAll('form')).toHaveLength(0)
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })

  it('<SignOutButton> renders the same DOM as before, comment anchors included', () => {
    expect(signOut().root.innerHTML).toBe(
      '<!----><button type="button">Log out<!----></button><!---->',
    )
    cleanupRoots()
    expect(signOut(ALL_ATTRIBUTES).root.innerHTML).toBe(
      '<!----><button class="btn" id="out" aria-label="Sign out" data-x="1" style="color: red;" type="button">Log out<!----></button><!---->',
    )
  })

  it('<SignOutButton> click navigates to the same URL as before', async () => {
    const { onRedirect } = signOut({ returnTo: '/bye' })
    await fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(onRedirect.mock.calls).toEqual([['/auth/logout?returnTo=%2Fbye']])
    expect(submit).not.toHaveBeenCalled()
  })
})

function cleanupRoots() {
  for (const r of screen.queryAllByTestId('root')) r.parentElement?.remove()
}

describe("logoutMethod: 'post'", () => {
  it('logout() submits one hidden POST form to /auth/logout with returnTo', () => {
    const onRedirect = vi.fn()
    const auth = createSSOJet({
      onRedirect,
      baseUrl: 'https://api.example.com',
      logoutMethod: 'post',
    })
    expect(auth.logoutMethod).toBe('post')
    auth.logout({ returnTo: '/bye?x=1' })
    expect(submitted()).toEqual({
      method: 'post',
      action: 'https://api.example.com/auth/logout',
      target: '_self',
      hidden: true,
      fields: [['hidden', 'returnTo', '/bye?x=1']],
    })
    expect(onRedirect).not.toHaveBeenCalled()
  })

  it('defaults returnTo to / and refuses an off-site one, like the GET', () => {
    createSSOJet({ logoutMethod: 'post' }).logout({ returnTo: '//evil.example' })
    expect(submitted().fields).toEqual([['hidden', 'returnTo', '/']])
  })

  it('leaves the state as it is', async () => {
    const auth = createSSOJet({ fetch: mockFetch(jsonResponse(SIGNED_IN)), logoutMethod: 'post' })
    await auth.refresh()
    auth.logout()
    expect(submit).toHaveBeenCalledTimes(1)
    expect(auth.isAuthenticated).toBe(true)
  })

  it('<SignOutButton> keeps its markup and submits a POST form on click', async () => {
    const { onRedirect, root } = signOut({ returnTo: '/bye' }, { logoutMethod: 'post' })
    expect(root.innerHTML).toBe('<!----><button type="button">Log out<!----></button><!---->')
    await fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(submitted()).toMatchObject({
      method: 'post',
      action: '/auth/logout',
      fields: [['hidden', 'returnTo', '/bye']],
    })
    expect(onRedirect).not.toHaveBeenCalled()
  })
})

describe('per-call method', () => {
  it("logout({ method: 'post' }) overrides a 'get' instance", () => {
    const onRedirect = vi.fn()
    createSSOJet({ onRedirect }).logout({ method: 'post', returnTo: '/x' })
    expect(submitted().fields).toEqual([['hidden', 'returnTo', '/x']])
    expect(onRedirect).not.toHaveBeenCalled()
  })

  it("logout({ method: 'get' }) overrides a 'post' instance", () => {
    const onRedirect = vi.fn()
    createSSOJet({ onRedirect, logoutMethod: 'post' }).logout({ method: 'get' })
    expect(onRedirect).toHaveBeenCalledWith('/auth/logout?returnTo=%2F')
    expect(submit).not.toHaveBeenCalled()
  })

  it('<SignOutButton method> overrides the option either way', async () => {
    const a = signOut({ method: 'post' })
    await fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(submit).toHaveBeenCalledTimes(1)
    expect(a.onRedirect).not.toHaveBeenCalled()
    cleanupRoots()
    const b = signOut({ method: 'get' }, { logoutMethod: 'post' })
    await fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(b.onRedirect).toHaveBeenCalledWith('/auth/logout?returnTo=%2F')
    expect(submit).toHaveBeenCalledTimes(1)
  })
})

describe('an invalid logoutMethod option fails loudly', () => {
  it('in the options', () => {
    expect(() => createSSOJet({ logoutMethod: 'POST' as never })).toThrow(SSOJetSvelteError)
  })
})

describe('backward compatibility: unknown per-call methods are ignored, as before', () => {
  it('logout({ method }) with another value navigates like a plain logout()', () => {
    const onRedirect = vi.fn()
    const auth = createSSOJet({ onRedirect })
    for (const method of ['POST', 'delete', '', null, 1]) {
      auth.logout({ method: method as never, returnTo: '/bye' })
    }
    expect(onRedirect.mock.calls).toEqual(Array(5).fill(['/auth/logout?returnTo=%2Fbye']))
    expect(submit).not.toHaveBeenCalled()
  })

  it('<SignOutButton method> with another value is still a <button> attribute', async () => {
    const { root, onRedirect } = signOut({
      returnTo: '/bye',
      method: 'POST' as never,
      class: 'btn',
    })
    expect(root.innerHTML).toBe(
      '<!----><button method="POST" class="btn" type="button">Log out<!----></button><!---->',
    )
    await fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(onRedirect.mock.calls).toEqual([['/auth/logout?returnTo=%2Fbye']])
    expect(submit).not.toHaveBeenCalled()
  })
})

describe('unknown per-call methods with a post instance', () => {
  it('fall back to post', async () => {
    createSSOJet({ logoutMethod: 'post' }).logout({ method: 'GET' as never })
    expect(submit).toHaveBeenCalledTimes(1)
    signOut({ method: 'x' as never }, { logoutMethod: 'post' })
    await fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(submit).toHaveBeenCalledTimes(2)
  })
})

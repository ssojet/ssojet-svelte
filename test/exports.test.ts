import { describe, expect, it } from 'vitest'
import * as sdk from '../src/lib/index.js'

describe('public API', () => {
  it('exports exactly the documented runtime values', () => {
    expect(Object.keys(sdk).sort()).toEqual(
      [
        'AUTO_LOGIN_KEY',
        'ProtectedRoute',
        'SSOJetAuth',
        'SSOJetProvider',
        'SSOJetSvelteError',
        'SignInButton',
        'SignOutButton',
        'SignedIn',
        'SignedOut',
        'createSSOJet',
        'getSSOJet',
        'isLoginLoopDetected',
        'requireAuth',
        'setSSOJetContext',
      ].sort(),
    )
  })

  it('every component is a Svelte 5 component function', () => {
    for (const c of [
      sdk.SSOJetProvider,
      sdk.SignedIn,
      sdk.SignedOut,
      sdk.SignInButton,
      sdk.SignOutButton,
      sdk.ProtectedRoute,
    ]) {
      expect(typeof c).toBe('function')
    }
  })

  it('AUTO_LOGIN_KEY matches the other SSOJet SDKs', () => {
    expect(sdk.AUTO_LOGIN_KEY).toBe('ssojet:auto-login-at')
  })

  it('SSOJetSvelteError carries a code and status', () => {
    const e = new sdk.SSOJetSvelteError('http_error', 'x', { status: 502, cause: 'c' })
    expect(e).toBeInstanceOf(Error)
    expect(e.name).toBe('SSOJetSvelteError')
    expect(e.code).toBe('http_error')
    expect(e.status).toBe(502)
    expect(e.cause).toBe('c')
    expect(new sdk.SSOJetSvelteError('invalid_config', 'y').cause).toBeUndefined()
  })
})

import { getContext, hasContext, onMount, setContext } from 'svelte'
import type { SSOJetAuth } from './auth.svelte.js'
import { SSOJetSvelteError } from './errors.js'

const KEY = Symbol.for('@ssojet/svelte')

/**
 * Makes `auth` available to this component's children (`getSSOJet()` and the
 * components) and starts it for as long as the component is mounted. Call it
 * during component initialisation, e.g. in a root `+layout.svelte`.
 * `<SSOJetProvider>` does the same thing as a component.
 */
export function setSSOJetContext(auth: SSOJetAuth): SSOJetAuth {
  setContext(KEY, auth)
  // onMount never runs during server-side rendering.
  onMount(() => auth.start())
  return auth
}

/**
 * The auth state from the nearest `<SSOJetProvider>` (or `setSSOJetContext()`).
 * Call it during component initialisation. Throws `missing_provider` when
 * there is none.
 */
export function getSSOJet(): SSOJetAuth {
  let auth: SSOJetAuth | undefined
  try {
    auth = hasContext(KEY) ? getContext<SSOJetAuth>(KEY) : undefined
  } catch (cause) {
    throw new SSOJetSvelteError(
      'missing_provider',
      'getSSOJet() must be called while a component initialises',
      { cause },
    )
  }
  if (!auth) {
    throw new SSOJetSvelteError(
      'missing_provider',
      'getSSOJet() must be used inside <SSOJetProvider> or after setSSOJetContext()',
    )
  }
  return auth
}

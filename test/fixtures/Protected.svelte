<script lang="ts">
  import {
    type LoginOptions,
    ProtectedRoute,
    SignOutButton,
    type SSOJetOptions,
    SSOJetProvider,
  } from '../../src/lib/index.js'

  let {
    options = {},
    redirectToLogin,
    loginOptions,
    withFallback = true,
    unauthenticatedText,
    withSignOut = false,
  }: {
    options?: SSOJetOptions
    redirectToLogin?: boolean
    loginOptions?: LoginOptions
    withFallback?: boolean
    unauthenticatedText?: string
    withSignOut?: boolean
  } = $props()

  const routeProps = $derived({
    ...(redirectToLogin !== undefined ? { redirectToLogin } : {}),
    ...(loginOptions !== undefined ? { loginOptions } : {}),
    ...(withFallback ? { fallback } : {}),
    ...(unauthenticatedText !== undefined ? { unauthenticated } : {}),
  })
</script>

{#snippet fallback()}<span>loading</span>{/snippet}
{#snippet unauthenticated()}<span>{unauthenticatedText}</span>{/snippet}

<SSOJetProvider {...options}>
  <ProtectedRoute {...routeProps}>
    <span>secret</span>
    {#if withSignOut}<SignOutButton />{/if}
  </ProtectedRoute>
</SSOJetProvider>

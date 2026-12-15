<!--
  Renders its children only for a signed-in user. A signed-out user is sent
  to login once, then returned here.

  It never redirects after a failed session check (that would turn an outage
  into a redirect loop), and never twice within 30 seconds (a session cookie
  the browser refuses would otherwise loop forever).
-->
<script lang="ts">
  import { untrack } from 'svelte'
  import { getSSOJet } from './context.js'
  import { autoLogin, clearAutoLogin } from './loop.js'
  import type { ProtectedRouteProps } from './types.js'

  let {
    children,
    fallback,
    unauthenticated,
    redirectToLogin = true,
    loginOptions,
  }: ProtectedRouteProps = $props()

  const auth = getSSOJet()
  let redirected = false
  let loop = $state(false)
  const shouldRedirect = $derived(
    !auth.isLoading && !auth.isAuthenticated && !auth.error && redirectToLogin,
  )

  // Effects never run during server-side rendering: the browser decides.
  $effect(() => {
    if (auth.isAuthenticated) {
      clearAutoLogin(auth)
      return
    }
    if (!shouldRedirect || redirected) return
    const options = loginOptions
    // Navigating is not something this effect should track.
    untrack(() => {
      if (autoLogin(auth, options)) redirected = true
      else loop = true
    })
  })

  const showUnauthenticated = $derived(loop || auth.error !== null || !redirectToLogin)
</script>

{#if auth.isLoading}
  {@render fallback?.()}
{:else if auth.isAuthenticated}
  {@render children?.()}
{:else if showUnauthenticated}
  {@render (unauthenticated ?? fallback)?.()}
{:else}
  {@render fallback?.()}
{/if}

<script lang="ts">
  import {
    ProtectedRoute,
    SignedIn,
    SignedOut,
    SignInButton,
    type SignInButtonProps,
    SignOutButton,
    type SSOJetAuth,
    type SSOJetOptions,
    SSOJetProvider,
  } from '../../src/lib/index.js'
  import Probe from './Probe.svelte'

  let {
    options,
    signIn = {},
    onAuth,
    protect = false,
  }: {
    options: SSOJetOptions
    signIn?: Omit<SignInButtonProps, 'children'>
    onAuth?: (auth: SSOJetAuth) => void
    protect?: boolean
  } = $props()
</script>

{#snippet checking()}<span>checking</span>{/snippet}

<SSOJetProvider {...options}>
  <Probe {...onAuth ? { onAuth } : {}} />
  <SignedOut><SignInButton {...signIn} /></SignedOut>
  <SignedIn><SignOutButton /></SignedIn>
  {#if protect}
    <ProtectedRoute fallback={checking}><span>secret report</span></ProtectedRoute>
  {/if}
</SSOJetProvider>

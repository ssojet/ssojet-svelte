<script lang="ts">
  import {
    SignInButton,
    type SignInButtonProps,
    SignOutButton,
    type SignOutButtonProps,
    type SSOJetOptions,
    SSOJetProvider,
  } from '../../src/lib/index.js'

  let {
    options = {},
    signIn = {},
    signOut = {},
    signOutLabel,
  }: {
    options?: SSOJetOptions
    signIn?: Omit<SignInButtonProps, 'children'>
    signOut?: Omit<SignOutButtonProps, 'children'>
    signOutLabel?: string
  } = $props()
</script>

<SSOJetProvider {...options}>
  <SignInButton {...signIn} />
  {#if signOutLabel !== undefined}
    <SignOutButton {...signOut}>{signOutLabel}</SignOutButton>
  {:else}
    <SignOutButton {...signOut} />
  {/if}
</SSOJetProvider>

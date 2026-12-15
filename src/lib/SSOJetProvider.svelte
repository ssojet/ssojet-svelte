<!--
  Creates the auth state (or uses `auth`), makes it available to every
  component inside, and checks the session while mounted.
-->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { createSSOJet, type SSOJetAuth } from './auth.svelte.js'
  import { setSSOJetContext } from './context.js'
  import type { SSOJetOptions } from './types.js'

  interface Props extends SSOJetOptions {
    /** An instance from `createSSOJet()`, e.g. one shared with `requireAuth()`. Options are then ignored. */
    auth?: SSOJetAuth
    children?: Snippet
  }

  let { auth, children, ...options }: Props = $props()

  // `options` stays live: `fetch` and `onRedirect` are read on each use.
  // `baseUrl` and `refetchOnWindowFocus` are read once, here.
  // svelte-ignore state_referenced_locally
  setSSOJetContext(auth ?? createSSOJet(options))
</script>

{@render children?.()}

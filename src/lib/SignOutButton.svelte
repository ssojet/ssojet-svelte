<!--
  A <button> that logs out. Content defaults to "Log out".
  `method` (or the `logoutMethod` option) picks a GET navigation or a POST form
  submission; the markup is the same either way.
-->
<script lang="ts">
  import { getSSOJet } from './context.js'
  import type { SignOutButtonProps } from './types.js'

  let { returnTo, method, children, ...rest }: SignOutButtonProps = $props()
  const auth = getSSOJet()

  function onclick() {
    auth.logout({
      ...(returnTo !== undefined ? { returnTo } : {}),
      ...(method !== undefined ? { method } : {}),
    })
  }
</script>

<button {...rest} type="button" {onclick}>
  {#if children}{@render children()}{:else}Log out{/if}
</button>

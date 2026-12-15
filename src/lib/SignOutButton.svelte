<!-- A <button> that logs out. Content defaults to "Log out". -->
<script lang="ts">
  import { getSSOJet } from './context.js'
  import type { SignOutButtonProps } from './types.js'

  let { returnTo, children, ...rest }: SignOutButtonProps = $props()
  const auth = getSSOJet()

  function onclick() {
    auth.logout(returnTo !== undefined ? { returnTo } : {})
  }
</script>

<button {...rest} type="button" {onclick}>
  {#if children}{@render children()}{:else}Log out{/if}
</button>

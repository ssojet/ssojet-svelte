<!-- A <button> that starts login. Content defaults to "Log in". -->
<script lang="ts">
  import { getSSOJet } from './context.js'
  import type { SignInButtonProps } from './types.js'

  let { returnTo, connectionId, loginHint, params, children, ...rest }: SignInButtonProps =
    $props()
  const auth = getSSOJet()

  function onclick() {
    auth.login({
      ...(returnTo !== undefined ? { returnTo } : {}),
      ...(connectionId !== undefined ? { connectionId } : {}),
      ...(loginHint !== undefined ? { loginHint } : {}),
      ...(params !== undefined ? { params } : {}),
    })
  }
</script>

<button {...rest} type="button" {onclick}>
  {#if children}{@render children()}{:else}Log in{/if}
</button>

<!--
  A <button> that logs out. Content defaults to "Log out".
  `method` (or the `logoutMethod` option) picks a GET navigation or a POST form
  submission; the markup is the same either way.
-->
<script lang="ts">
  import { getSSOJet } from './context.js'
  import type { SignOutButtonProps } from './types.js'
  import { isLogoutMethod } from './url.js'

  let { returnTo, children, ...props }: SignOutButtonProps = $props()
  const auth = getSSOJet()

  // `method` stays an attribute, as in earlier releases, unless it is 'get' or
  // 'post': then it picks how to log out and is not rendered.
  const picked = $derived(isLogoutMethod(props.method) ? props.method : undefined)
  const rest = $derived.by(() => {
    if (picked === undefined) return props
    const { method: _, ...others } = props
    return others
  })

  function onclick() {
    auth.logout({
      ...(returnTo !== undefined ? { returnTo } : {}),
      ...(picked !== undefined ? { method: picked } : {}),
    })
  }
</script>

<button {...rest} type="button" {onclick}>
  {#if children}{@render children()}{:else}Log out{/if}
</button>

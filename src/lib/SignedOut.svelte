<!-- Renders its children only once the user is known to be signed out. -->
<script lang="ts">
  import { getSSOJet } from './context.js'
  import type { SignedProps } from './types.js'

  let { children }: SignedProps = $props()
  const auth = getSSOJet()
</script>

{#if !auth.isLoading && !auth.isAuthenticated}
  {@render children?.()}
{/if}

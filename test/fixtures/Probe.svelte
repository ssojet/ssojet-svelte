<script lang="ts">
  import { getSSOJet, type SSOJetAuth } from '../../src/lib/index.js'

  let { onAuth }: { onAuth?: (auth: SSOJetAuth) => void } = $props()
  const auth = getSSOJet()
  // svelte-ignore state_referenced_locally
  onAuth?.(auth)
</script>

<p data-testid="state">{auth.isLoading ? 'loading' : auth.isAuthenticated ? 'in' : 'out'}</p>
<p data-testid="name">{auth.user?.name ?? ''}</p>
<p data-testid="error">{auth.error?.code ?? ''}</p>

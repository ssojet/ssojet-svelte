<script lang="ts">
  import { type SSOJetAuth, setSSOJetContext } from '../../src/lib/index.js'
  import Probe from './Probe.svelte'

  let { auth }: { auth: SSOJetAuth } = $props()
  // svelte-ignore state_referenced_locally
  setSSOJetContext(auth)
</script>

<Probe />

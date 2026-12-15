<script lang="ts">
  import { type SSOJetAuth, type SSOJetOptions, SSOJetProvider } from '../../src/lib/index.js'
  import Probe from './Probe.svelte'

  let {
    options = {},
    auth,
    onAuth,
  }: { options?: SSOJetOptions; auth?: SSOJetAuth; onAuth?: (a: SSOJetAuth) => void } = $props()
</script>

<SSOJetProvider {...options} {...auth ? { auth } : {}}>
  <Probe {...onAuth ? { onAuth } : {}} />
</SSOJetProvider>

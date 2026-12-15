<script lang="ts">
  import { SignedIn, SignedOut, type SSOJetOptions, SSOJetProvider } from '../../src/lib/index.js'

  let { options = {} }: { options?: SSOJetOptions } = $props()
</script>

<SSOJetProvider {...options}>
  <SignedIn><span>in</span></SignedIn>
  <SignedOut><span>out</span></SignedOut>
</SSOJetProvider>

<script lang="ts">
  import {
    SignOutButton,
    type SignOutButtonProps,
    type SSOJetOptions,
    SSOJetProvider,
  } from '../../src/lib/index.js'

  let {
    options = {},
    props = {},
  }: { options?: SSOJetOptions; props?: Omit<SignOutButtonProps, 'children'> } = $props()
</script>

<div data-testid="root"><SSOJetProvider {...options}><SignOutButton {...props} /></SSOJetProvider></div>

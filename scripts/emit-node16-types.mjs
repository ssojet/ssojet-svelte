// svelte-package writes `X.svelte.d.ts` for each component. That resolves
// under `moduleResolution: "bundler"` (Vite, SvelteKit), but `node16`/`nodenext`
// look for `X.d.svelte.ts` instead. Write that too, with the same content, so
// the types resolve whichever setting a consumer uses.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

let count = 0
for (const name of readdirSync('dist')) {
  const m = name.match(/^(.+)\.svelte\.d\.ts$/)
  // Components only: `auth.svelte.d.ts` belongs to a module (auth.svelte.js).
  if (!m || !existsSync(join('dist', `${m[1]}.svelte`))) continue
  writeFileSync(join('dist', `${m[1]}.d.svelte.ts`), readFileSync(join('dist', name)))
  count++
}
if (count === 0) {
  console.log('FAIL no component declarations found in dist/')
  process.exit(1)
}
console.log(`wrote ${count} node16 component declarations`)

import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'

/** @type {import('@sveltejs/package').Config & { preprocess: unknown, compilerOptions: import('svelte/compiler').CompileOptions }} */
export default {
  // Ship plain JavaScript in the .svelte files, so any Svelte 5 compiler
  // (and any tool) reads them, not only those that strip TypeScript natively.
  preprocess: vitePreprocess({ script: true }),
  compilerOptions: { runes: true },
}

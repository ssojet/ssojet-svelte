// What a browser app ships for this package must stay small. Compiles dist/
// as a consumer's bundler would (Svelte for the browser, minified), with the
// Svelte runtime left out since the app already has it, and gzips the result.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { build } from 'vite'

const LIMIT = 5 * 1024
const out = mkdtempSync(join(tmpdir(), 'ssojet-svelte-size-'))
try {
  await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [svelte({ configFile: false })],
    resolve: { conditions: ['svelte', 'browser'] },
    build: {
      outDir: out,
      emptyOutDir: true,
      minify: true,
      lib: { entry: resolve('dist/index.js'), formats: ['es'], fileName: 'bundle' },
      rollupOptions: { external: (id) => id === 'svelte' || id.startsWith('svelte/') },
    },
  })
  const size = gzipSync(readFileSync(join(out, 'bundle.js')), { level: 9 }).length
  const ok = size <= LIMIT
  console.log(
    `${ok ? 'OK  ' : 'FAIL'} compiled browser bundle: ${size} bytes gzipped (limit ${LIMIT}, Svelte runtime excluded)`,
  )
  process.exitCode = ok ? 0 : 1
} finally {
  rmSync(out, { recursive: true, force: true })
}

// The shipped files must contain no server code and no unsafe patterns: the
// package talks to the backend over HTTP only and never touches tokens. It must
// also work without SvelteKit, so nothing may import `@sveltejs/kit` or `$app/*`.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FORBIDDEN = [
  [/@ssojet\/server-js/, 'imports @ssojet/server-js (server code in the browser)'],
  [/@ssojet\/(hono|node|express|nestjs|fastify)\b/, 'imports a server adapter'],
  [/from ['"]node:|require\(['"]node:/, 'imports a Node built-in'],
  [/@sveltejs\/kit|['"]\$app\//, 'imports SvelteKit (must work in plain Svelte)'],
  [/\{@html\b/, 'renders raw HTML with {@html}'],
  [/innerHTML|outerHTML|insertAdjacentHTML/, 'writes raw HTML'],
  [/\beval\s*\(|new Function\s*\(/, 'evaluates strings as code'],
  [/localStorage/, 'touches localStorage'],
  [/document\.cookie/, 'reads or writes cookies'],
  [/client_secret|clientSecret/, 'mentions a client secret'],
  [/console\.(log|warn|error|info|debug)/, 'logs to the console'],
]

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  )
}

let failed = false
const shipped = files('dist').filter((f) => /\.(js|svelte)$/.test(f))
if (shipped.length === 0) {
  console.log('FAIL dist/ is empty: run the build first')
  failed = true
}
for (const file of shipped) {
  const src = readFileSync(file, 'utf8')
  for (const [re, why] of FORBIDDEN) {
    if (re.test(src)) {
      console.log(`FAIL ${file}: ${why}`)
      failed = true
    }
  }
}
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const deps = Object.keys(pkg.dependencies ?? {})
if (deps.length) {
  console.log(`FAIL package.json has runtime dependencies: ${deps.join(', ')}`)
  failed = true
}
const peers = Object.keys(pkg.peerDependencies ?? {})
if (peers.join() !== 'svelte') {
  console.log(`FAIL peer dependencies must be svelte only, found: ${peers.join(', ')}`)
  failed = true
}
if (!failed) {
  console.log(
    `OK: ${shipped.length} shipped files have no server code, SvelteKit import, secrets, raw HTML or console output`,
  )
}
process.exit(failed ? 1 : 0)

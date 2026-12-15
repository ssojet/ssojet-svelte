// Installs the packed package into a fresh plain Svelte + Vite project (no
// SvelteKit) and checks that it works as a consumer would use it:
//   1. svelte-check passes with moduleResolution "bundler" and "nodenext";
//   2. a client build compiles every component through the `svelte` condition;
//   3. a server build renders the app with svelte/server, and Node runs it.
// Needs the network or a warm pnpm store. Run `pnpm build` first.
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve('.')
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const dev = pkg.devDependencies
const work = mkdtempSync(join(tmpdir(), 'ssojet-svelte-consumer-'))
const pnpm = (args, cwd) =>
  execFileSync('corepack', ['pnpm', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString()

function write(file, content) {
  mkdirSync(join(work, file, '..'), { recursive: true })
  writeFileSync(join(work, file), content)
}

let failed = false
function check(ok, label) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`)
  failed ||= !ok
}

try {
  pnpm(['pack', '--pack-destination', work], root)
  const tarball = readdirSync(work).find((f) => f.endsWith('.tgz'))
  if (!tarball) throw new Error('pnpm pack produced no tarball')

  write(
    'package.json',
    JSON.stringify({
      name: 'consumer',
      private: true,
      type: 'module',
      dependencies: {
        '@ssojet/svelte': `file:./${tarball}`,
        svelte: dev.svelte,
      },
      devDependencies: {
        '@sveltejs/vite-plugin-svelte': dev['@sveltejs/vite-plugin-svelte'],
        'svelte-check': dev['svelte-check'],
        typescript: dev.typescript,
        vite: dev.vite,
      },
      packageManager: pkg.packageManager,
    }),
  )
  const base = {
    target: 'ES2022',
    lib: ['ES2022', 'DOM'],
    strict: true,
    noEmit: true,
    skipLibCheck: false,
    verbatimModuleSyntax: true,
    types: [],
  }
  write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: { ...base, module: 'ESNext', moduleResolution: 'bundler' },
      include: ['src'],
    }),
  )
  write(
    'tsconfig.nodenext.json',
    JSON.stringify({
      compilerOptions: { ...base, module: 'NodeNext', moduleResolution: 'NodeNext' },
      include: ['src'],
    }),
  )
  write(
    'vite.config.js',
    `import { svelte } from '@sveltejs/vite-plugin-svelte'
export default { plugins: [svelte()], logLevel: 'warn' }
`,
  )
  write('index.html', '<div id="app"></div><script type="module" src="/src/main.ts"></script>')
  write(
    'src/auth.ts',
    `import { createSSOJet, requireAuth, isLoginLoopDetected, type SSOJetUser } from '@ssojet/svelte'

export const auth = createSSOJet({ baseUrl: '/api' })

export async function guard(url: URL): Promise<boolean> {
  const ok: boolean = await requireAuth(auth, { returnTo: url, loginOptions: { loginHint: 'a@b.co' } })
  return ok || isLoginLoopDetected()
}

export const name = (u: SSOJetUser | null): string => u?.name ?? u?.sub ?? ''
`,
  )
  write(
    'src/User.svelte',
    `<script lang="ts">
  import { getSSOJet } from '@ssojet/svelte'
  const auth = getSSOJet()
</script>

<p>{auth.user?.email ?? ''} {auth.error?.code ?? ''}</p>
<button onclick={() => auth.refresh()}>refresh</button>
`,
  )
  write(
    'src/App.svelte',
    `<script lang="ts">
  import {
    ProtectedRoute,
    SignedIn,
    SignedOut,
    SignInButton,
    SignOutButton,
    SSOJetProvider,
  } from '@ssojet/svelte'
  import { auth } from './auth.js'
  import User from './User.svelte'
</script>

<SSOJetProvider {auth}>
  <SignedOut><SignInButton connectionId="conn_1" class="btn" /></SignedOut>
  <SignedIn><User /><SignOutButton returnTo="/bye">Sign out</SignOutButton></SignedIn>
  <SignInButton>Always here</SignInButton>
  <ProtectedRoute loginOptions={{ returnTo: '/x' }}>
    {#snippet fallback()}<span>checking...</span>{/snippet}
    {#snippet unauthenticated()}<span>please sign in</span>{/snippet}
    <span>private</span>
  </ProtectedRoute>
</SSOJetProvider>
`,
  )
  write(
    'src/main.ts',
    `import { mount } from 'svelte'
import App from './App.svelte'
mount(App, { target: document.getElementById('app')! })
`,
  )
  write(
    'src/ssr.ts',
    `import { render } from 'svelte/server'
import App from './App.svelte'
export const html = (): string => render(App).body
`,
  )

  pnpm(['install', '--prefer-offline', '--no-frozen-lockfile'], work)
  check(
    !existsSync(join(work, 'node_modules', '@sveltejs', 'kit')),
    'SvelteKit is not installed in the consumer',
  )

  for (const tsconfig of ['tsconfig.json', 'tsconfig.nodenext.json']) {
    let ok = true
    try {
      pnpm(['exec', 'svelte-check', '--tsconfig', tsconfig, '--fail-on-warnings'], work)
    } catch (e) {
      ok = false
      console.log(String(e.stdout ?? e))
    }
    check(ok, `svelte-check passes in the consumer (${tsconfig})`)
  }

  pnpm(['exec', 'vite', 'build', '--outDir', 'dist-client'], work)
  const assets = readdirSync(join(work, 'dist-client', 'assets')).filter((f) => f.endsWith('.js'))
  const client = assets
    .map((f) => readFileSync(join(work, 'dist-client', 'assets', f), 'utf8'))
    .join('\n')
  check(client.includes('/auth/session'), 'client build compiles the package')
  check(!/@sveltejs\/kit/.test(client), 'client build does not pull in SvelteKit')

  pnpm(['exec', 'vite', 'build', '--ssr', 'src/ssr.ts', '--outDir', 'dist-ssr'], work)
  const { html } = await import(pathToFileURL(join(work, 'dist-ssr', 'ssr.js')).href)
  const body = html()
  check(body.includes('Always here'), 'server render: the buttons render')
  check(body.includes('checking...'), 'server render: ProtectedRoute shows its fallback')
  check(!body.includes('private'), 'server render: protected content is not rendered')
  check(!body.includes('Sign out'), 'server render: SignedIn renders nothing while unknown')
} catch (err) {
  failed = true
  console.log(`FAIL ${err?.stderr?.toString() || err?.stdout?.toString() || err}`)
} finally {
  if (!process.env.KEEP_CONSUMER) rmSync(work, { recursive: true, force: true })
  else console.log(`kept ${work}`)
}
process.exit(failed ? 1 : 0)

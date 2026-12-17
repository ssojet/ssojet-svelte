<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://ssojet.com/images/logo-white.png">
    <source media="(prefers-color-scheme: light)" srcset="https://ssojet.com/images/logo-black.png">
    <img alt="SSOJet" src="https://ssojet.com/images/logo-black.png" width="220">
  </picture>

# @ssojet/svelte

**Add enterprise SSO login to a Svelte app in minutes.**
Runes and components for SSOJet. Svelte 5, with or without SvelteKit.

[![npm](https://img.shields.io/npm/v/@ssojet/svelte)](https://www.npmjs.com/package/@ssojet/svelte)
[![CI](https://github.com/ssojet/ssojet-svelte/actions/workflows/ci.yml/badge.svg)](https://github.com/ssojet/ssojet-svelte/actions/workflows/ci.yml)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

</div>

---

## How it works

Your backend owns the login. It runs an SSOJet adapter such as
[`@ssojet/hono`](https://github.com/ssojet/ssojet-hono), which talks to SSOJet
and keeps the session in an encrypted, `httpOnly` cookie. This package only
asks the backend who is signed in, and sends the browser to its login and
logout routes.

```
Svelte app ──── click "Log in" ─────▶ backend /auth/login ──▶ SSOJet (SAML, OIDC, Okta, Entra ID, ...)
            ◀── session cookie ────── backend /auth/callback ◀──
Svelte app ──── GET /auth/session ──▶ { isAuthenticated, user }
```

No client secret, API key or token ever reaches the browser.

## Install

```bash
npm install @ssojet/svelte
```

Svelte 5 is a peer dependency. SvelteKit is optional: nothing in the package
imports it.

## Quick start: Svelte (Vite)

```svelte
<!-- App.svelte -->
<script>
  import { SSOJetProvider, SignedIn, SignedOut, SignInButton } from '@ssojet/svelte'
  import Greeting from './Greeting.svelte'
</script>

<SSOJetProvider>
  <SignedOut><SignInButton /></SignedOut>
  <SignedIn><Greeting /></SignedIn>
</SSOJetProvider>
```

```svelte
<!-- Greeting.svelte -->
<script>
  import { getSSOJet, SignOutButton } from '@ssojet/svelte'
  const auth = getSSOJet()
</script>

Hello {auth.user?.name} <SignOutButton />
```

`auth` is reactive: read `auth.user`, `auth.isAuthenticated` and friends in
the template, `$derived` or `$effect`, and they update when the session does.

## Quick start: SvelteKit

Create one instance, provide it in the root layout, and guard pages with
`requireAuth()`.

```ts
// src/lib/auth.ts
import { createSSOJet } from '@ssojet/svelte'

export const auth = createSSOJet() // same options as <SSOJetProvider>
```

```svelte
<!-- src/routes/+layout.svelte -->
<script>
  import { SSOJetProvider } from '@ssojet/svelte'
  import { auth } from '../lib/auth'
  let { children } = $props()
</script>

<SSOJetProvider {auth}>{@render children()}</SSOJetProvider>
```

```ts
// src/routes/(app)/+layout.ts: every page in the (app) group needs a signed-in user
import { error } from '@sveltejs/kit'
import { requireAuth } from '@ssojet/svelte'
import { auth } from '../../lib/auth'
import type { LayoutLoad } from './$types'

export const ssr = false // only the browser has the session cookie

export const load: LayoutLoad = async ({ url }) => {
  if (!(await requireAuth(auth, { returnTo: url }))) error(401, 'Sign in required')
}
```

The imports are relative so the same files work on SvelteKit 2 and 3. To use
the alias instead: SvelteKit 2 takes `$lib/auth`; SvelteKit 3 removed `$lib`
and uses `#lib`, with the file extension (`#lib/auth.js`).

A signed-out visitor is sent to login and comes back to the page they asked
for. Pages that need no guard can keep server-side rendering: there the state
is "loading" until the browser has checked, so `<SignedIn>` and `<SignedOut>`
render nothing and nothing flickers.

## Backend

Any backend that serves the four SSOJet routes works: `/auth/login`,
`/auth/callback`, `/auth/logout` and `/auth/session`. With Hono:

```ts
import { Hono } from 'hono'
import { ssojet } from '@ssojet/hono'

const app = new Hono()
app.use('*', ssojet()) // /auth/login, /auth/callback, /auth/logout, /auth/session
```

See the [`@ssojet/hono` README](https://github.com/ssojet/ssojet-hono#readme)
for configuration (`SSOJET_DOMAIN`, client ID and secret, session secret).
For Node servers, [`@ssojet/express`](https://github.com/ssojet/ssojet-express)
and [`@ssojet/nestjs`](https://github.com/ssojet/ssojet-nestjs) serve the same
routes.

## API

### `createSSOJet(options?)`

Creates the auth state. Safe at module level and during server-side
rendering: it touches no browser API until it is started.

| Option | Default | |
|---|---|---|
| `baseUrl` | `""` | Where the backend lives: `""` for the same origin, a path prefix (`/api`), or an absolute `http(s)` URL. Anything else (`javascript:`, `//host`) is refused with `invalid_config`. |
| `refetchOnWindowFocus` | `true` | Re-check the session when the tab regains focus (at most every 5 s). |
| `onRedirect` | `window.location.assign` | How to send the browser to login and logout. Not used by a `'post'` logout. |
| `logoutMethod` | `'get'` | `'post'` to log out with a form POST. See [Logging out with POST](#logging-out-with-post). |
| `fetch` | global `fetch` | The `fetch` used for `/auth/session`. |

`baseUrl`, `refetchOnWindowFocus` and `logoutMethod` are read once. `fetch` and `onRedirect`
are read on each use.

The returned object:

| | |
|---|---|
| `user` | The signed-in user, or `null`: `{ sub, email?, name?, claims }` |
| `isAuthenticated` | `true` once the backend confirms a session |
| `isLoading` | `true` until the first check finishes, and always during SSR. Later checks do not set it, so the UI does not flicker. |
| `error` | The last check's `SSOJetSvelteError`, or `null` |
| `login(options?)` | Navigates to `/auth/login`. Options: `returnTo`, `connectionId`, `loginHint`, `params` |
| `logout(options?)` | Navigates to `/auth/logout`, or POSTs to it with `logoutMethod: 'post'`. Options: `returnTo`, `method` (`'get'` or `'post'`, for this call) |
| `refresh()` | Checks the session again. Concurrent calls share one request. |
| `whenReady()` | Resolves once the first check is done, starting it if needed |
| `start()` | Starts checking (first check, focus and expiry re-checks); returns `stop`. `<SSOJetProvider>` calls it for you. |
| `baseUrl` | The validated base URL |
| `logoutMethod` | The `logoutMethod` option |

Read fields through the object (`auth.user`): destructuring copies the
current value and loses reactivity. The methods are bound, so
`const { login } = auth` is fine.

`login` and `logout` navigate the browser (a `'post'` logout by submitting a
form); they do not fetch. `returnTo` must
be a same-origin path such as `/dashboard`; anything else becomes the current
page (login) or `/` (logout), so it cannot be used for an open redirect.

### `<SSOJetProvider>`

```svelte
<SSOJetProvider baseUrl="https://api.example.com">...</SSOJetProvider>
<SSOJetProvider {auth}>...</SSOJetProvider>
```

Takes the options above as props, or an `auth` from `createSSOJet()`. It makes
the state available to every component inside and checks the session while
mounted: once on mount, when the tab regains focus, when the page is restored
from the back/forward cache, and when the session's tokens expire.

### `getSSOJet()` and `setSSOJetContext(auth)`

`getSSOJet()` returns the auth state from the nearest provider. Call it while
a component initialises. Outside a provider it throws `missing_provider`.

`setSSOJetContext(auth)` is `<SSOJetProvider {auth}>` without the wrapper:
call it while the root component initialises.

| `@ssojet/react` | `@ssojet/svelte` |
|---|---|
| `useAuth()` | `getSSOJet()` |
| `useUser()` | `getSSOJet().user` |

### Components

```svelte
<SignedIn>Shown only to a signed-in user.</SignedIn>
<SignedOut>Shown only to a signed-out user.</SignedOut>

<SignInButton returnTo="/dashboard" />            <!-- "Log in" -->
<SignOutButton>Sign out</SignOutButton>

<ProtectedRoute>
  {#snippet fallback()}<Spinner />{/snippet}
  <Dashboard />
</ProtectedRoute>
```

`SignedIn` and `SignedOut` render nothing until the first check finishes.
The buttons accept every `<button>` attribute (`class`, `disabled`, ...); they
are always `type="button"`. `<SignOutButton>` also takes `returnTo` and
`method` (`'get'` or `'post'`, overriding `logoutMethod`).

`<ProtectedRoute>` renders its children for a signed-in user and sends a
signed-out user to login, returning them to the same page. It shows `fallback`
meanwhile. It never redirects:

- after a failed session check (an outage must not become a redirect loop);
- twice within 30 seconds (if the browser refuses the session cookie, login
  would never stick).

In those cases, and with `redirectToLogin={false}`, it shows `unauthenticated`
(default: `fallback`).

| Prop | |
|---|---|
| `fallback` | Snippet shown while checking and redirecting |
| `unauthenticated` | Snippet shown when signed out and not redirecting |
| `redirectToLogin` | Default `true` |
| `loginOptions` | Passed to `login()` |

### `requireAuth(auth, options?)`

Guards a page from code: a SvelteKit `load`, an `$effect`, or any router.
It waits for the first session check, then:

| | |
|---|---|
| Signed in | resolves `true` |
| Signed out | sends the browser to login and never settles, so the page does not render while the browser leaves |
| Signed out, not redirecting | resolves `false`: after a failed check, on a second automatic login within 30 s, or with `redirectToLogin: false` |
| On the server | resolves `false` without fetching |

| Option | |
|---|---|
| `returnTo` | Where to come back to: a path, or a `URL` (its path and query). In a SvelteKit `load`, pass `url`: during client-side navigation `window.location` is still the previous page. |
| `redirectToLogin` | Default `true` |
| `loginOptions` | Passed to `login()` |

`isLoginLoopDetected()` is `true` for 30 seconds after an automatic login, so
a page can explain why login is not sticking instead of showing nothing.

### Logging out with POST

By default `logout()` and `<SignOutButton>` navigate to `GET /auth/logout`,
as in every earlier release. Any page on another site can do the same with a
link or an image, and so log your users out. With `logoutMethod: 'post'`,
`logout()` submits a hidden form to `POST /auth/logout` instead.

A form POST is a top-level navigation, so the browser still follows the
backend's redirect, and it sends the `Origin` and `Sec-Fetch-Site` headers the
backend uses to refuse cross-site requests. `returnTo` is sent as a form field
and checked the same way.

```ts
const auth = createSSOJet({ logoutMethod: 'post' })
auth.logout({ returnTo: '/bye' })   // POST
auth.logout({ method: 'get' })      // this call only: GET
```

A per-call `method` (or `<SignOutButton method>`) other than `'get'` or `'post'` is ignored, as in earlier
releases, and the `logoutMethod` option applies. A `<SignOutButton method>` with another value is rendered as a plain attribute, as before. Only an invalid `logoutMethod`
option throws `invalid_config`.

Use `'post'` once your backend adapter accepts `POST /auth/logout`
(`@ssojet/express`, `@ssojet/fastify`, `@ssojet/hono`, `@ssojet/nestjs` or
`@ssojet/nextjs`; see its changelog). Against an older adapter a POST fails,
so upgrade the backend first. `'get'` stays the default for now; **the next
major version makes `'post'` the default.**

`<SignOutButton>` renders the same `<button type="button">` in both modes and
submits the form when clicked, so it needs JavaScript, as it does with GET. To
log out without JavaScript (a SvelteKit page before hydration, say), write the
form yourself:

```svelte
<form method="post" action="/auth/logout">
  <input type="hidden" name="returnTo" value="/" />
  <button type="submit">Log out</button>
</form>
```

A `'post'` `logout()` needs a document: on the server it does nothing, and it
does not call `onRedirect`.

## Sign a user in through one customer's identity provider

```ts
auth.login({ connectionId: 'conn_123' })        // straight to that connection's IdP
auth.login({ loginHint: 'ada@acme.com' })       // routed by email domain
```

```svelte
<SignInButton connectionId="conn_123">Log in with Acme SSO</SignInButton>
```

`connectionId` is sent as `connection_id`; find it in the SSOJet dashboard
under the connection. `loginHint` routes to the organization that owns the
email domain.

## The `/auth/session` contract

Every SSOJet adapter serves the same endpoint, so this package works with any
of them. `GET /auth/session` answers `200`, JSON, `Cache-Control: no-store`:

```json
{ "isAuthenticated": true,
  "user": { "sub": "...", "email": "...", "name": "...", "claims": {} },
  "expiresAt": 1730000000 }
```

Signed out: `{ "isAuthenticated": false, "user": null }`. It never returns a
token. The response is validated strictly; a body that does not match is an
`invalid_response` error, never a signed-in user. `401` and `403` are treated
as signed out.

## Front end and backend on different origins

If the app is served from `https://app.example.com` and the backend from
`https://api.example.com`:

1. Pass `baseUrl="https://api.example.com"`.
2. Allow that one origin, with credentials, on the backend. Never `*`:

   ```ts
   import { cors } from 'hono/cors'
   app.use('/auth/session', cors({ origin: 'https://app.example.com', credentials: true }))
   ```

3. Keep both on the same registrable domain (`app.example.com` and
   `api.example.com`). The session cookie is `SameSite=Lax`, so a backend on an
   unrelated domain will not receive it from the app.

The simplest setup avoids all three: serve the API under the app's origin
(e.g. a `/api` proxy in `vite.config`) and leave `baseUrl` empty or set it to
`/api`.

## Errors

`error` is an `SSOJetSvelteError` with a `code`:

| `code` | Meaning |
|---|---|
| `network_error` | The request did not reach the backend: offline, CORS, DNS |
| `http_error` | The backend answered an unexpected status (`error.status`) |
| `invalid_response` | The backend answered something other than the session contract |
| `invalid_config` | An option is unusable, e.g. an unsafe `baseUrl` (thrown by `createSSOJet()` / the provider) |
| `missing_provider` | `getSSOJet()` or a component was used outside `<SSOJetProvider>` (thrown) |

The package never writes to the console.

## Troubleshooting

| Symptom | Cause |
|---|---|
| Always signed out after logging in | The session cookie is not sent: different registrable domains, a missing `credentials: true` in CORS, or `http` vs `https` mismatch. `ProtectedRoute` and `requireAuth` stop after one redirect. |
| `network_error` | CORS is blocking `/auth/session`, or `baseUrl` is wrong. Check the browser's network tab. |
| `invalid_response` | `baseUrl` points somewhere that is not the backend (often the front-end dev server returning `index.html`). |
| `http_error` with `404` | The backend does not serve `/auth/session` yet. Update the adapter (`@ssojet/hono` 0.3 or later). |
| A guarded SvelteKit page shows a 401 on first load | The `load` ran on the server. Add `export const ssr = false` to the guarded layout. |

## Security

- Tokens stay in the backend's `httpOnly` cookie; the browser only ever sees
  the user's claims.
- Every request to `/auth/session` is sent with `credentials: 'include'` and
  `cache: 'no-store'`.
- `returnTo` is confined to same-origin paths, and `baseUrl` to `http(s)`.
- User data is rendered as text; the package never uses `{@html}`.
- No runtime dependencies besides Svelte.

Please report security issues privately, as described in the
[security policy](https://github.com/ssojet/.github/blob/main/SECURITY.md).

## License

[MIT](./LICENSE) © SSOJet

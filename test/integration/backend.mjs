// A real backend for the integration test, run as its own Node process:
//
// - the app on APP_PORT: Hono with the real `@ssojet/hono` adapter from npm;
// - a mock OIDC identity provider on IDP_PORT: real HTTP authorize, token and
//   JWKS endpoints, RS256 ID tokens, PKCE (S256) and client-secret checks.
//
// `@ssojet/server-js` always fetches discovery from `https://<domain>/`, and
// there is no TLS here, so that one request is answered in-process. The
// discovery document points every other endpoint at the HTTP IdP.
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { ssojet } from '@ssojet/hono'
import { Hono } from 'hono'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

const APP_PORT = Number(process.env.APP_PORT ?? 4421)
const IDP_PORT = Number(process.env.IDP_PORT ?? 4422)
const APP = `http://127.0.0.1:${APP_PORT}`
const IDP = `http://127.0.0.1:${IDP_PORT}`
const DOMAIN = 'test-tenant.auth.ssojet.com'
const ISSUER = `https://${DOMAIN}/`
const CLIENT_ID = 'client-abc'
const CLIENT_SECRET = 'secret-xyz'

// ---------------------------------------------------------------- mock IdP

const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true })
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }

/** code -> what the authorize request carried. */
const codes = new Map()
/** Every authorize request's parameters, for the test to inspect. */
const authorizeLog = []

const discovery = {
  issuer: ISSUER,
  authorization_endpoint: `${IDP}/authorize`,
  token_endpoint: `${IDP}/oauth2/token`,
  jwks_uri: `${IDP}/.well-known/jwks.json`,
  code_challenge_methods_supported: ['S256'],
  id_token_signing_alg_values_supported: ['RS256'],
}

const realFetch = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (url === `${ISSUER}.well-known/openid-configuration`) {
    return Promise.resolve(Response.json(discovery))
  }
  if (url.startsWith(ISSUER)) return Promise.resolve(new Response('not found', { status: 404 }))
  return realFetch(input, init)
}

const b64url = (buf) => buf.toString('base64url')

async function idp(req) {
  const url = new URL(req.url)
  if (req.method === 'GET' && url.pathname === '/authorize') {
    const p = Object.fromEntries(url.searchParams)
    authorizeLog.push(p)
    const ok =
      p.response_type === 'code' &&
      p.client_id === CLIENT_ID &&
      p.redirect_uri === `${APP}/auth/callback` &&
      p.code_challenge_method === 'S256' &&
      p.code_challenge &&
      p.state &&
      p.nonce &&
      (p.scope ?? '').split(' ').includes('openid')
    if (!ok) return Response.json({ error: 'invalid_request' }, { status: 400 })
    const code = b64url(randomBytes(16))
    codes.set(code, p)
    const back = new URL(p.redirect_uri)
    back.searchParams.set('code', code)
    back.searchParams.set('state', p.state)
    return Response.redirect(back.href, 302)
  }
  if (req.method === 'POST' && url.pathname === '/oauth2/token') {
    const expected = `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`
    if (req.headers.get('authorization') !== expected) {
      return Response.json({ error: 'invalid_client' }, { status: 401 })
    }
    const form = new URLSearchParams(await req.text())
    const tx = codes.get(form.get('code'))
    codes.delete(form.get('code'))
    const verifier = form.get('code_verifier') ?? ''
    if (
      form.get('grant_type') !== 'authorization_code' ||
      !tx ||
      form.get('redirect_uri') !== tx.redirect_uri ||
      b64url(createHash('sha256').update(verifier).digest()) !== tx.code_challenge
    ) {
      return Response.json({ error: 'invalid_grant' }, { status: 400 })
    }
    const now = Math.floor(Date.now() / 1000)
    const idToken = await new SignJWT({
      nonce: tx.nonce,
      email: 'ada@acme.com',
      name: 'Ada Lovelace',
      tenant_id: 't-1',
      ...(tx.login_hint ? { login_hint_seen: tx.login_hint } : {}),
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(ISSUER)
      .setAudience(CLIENT_ID)
      .setSubject('user-1')
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey)
    return Response.json({
      access_token: 'SECRET-ACCESS-TOKEN',
      refresh_token: 'SECRET-REFRESH-TOKEN',
      id_token: idToken,
      token_type: 'Bearer',
      expires_in: 3600,
    })
  }
  if (req.method === 'GET' && url.pathname === '/.well-known/jwks.json') {
    return Response.json({ keys: [jwk] })
  }
  if (req.method === 'GET' && url.pathname === '/__authorize-log') {
    return Response.json(authorizeLog)
  }
  return Response.json({ error: 'not_found' }, { status: 404 })
}

// --------------------------------------------------------------------- app

const app = new Hono()
app.use(
  '*',
  ssojet({
    domain: DOMAIN,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    appBaseUrl: APP,
    sessionSecrets: ['a-session-secret-at-least-32-characters!!'],
  }),
)

// `@ssojet/hono` 0.2.0, the published version, predates GET /auth/session
// (added on the adapter's feat/auth-session branch, to ship in 0.3). This
// route is that handler, line for line, reading the session the real
// middleware has already decrypted from the cookie.
const PROTOCOL_CLAIMS = new Set(['nonce', 'at_hash', 'c_hash', 'auth_time', 'azp', 'sid'])
app.all('/auth/session', (c) => {
  c.header('Cache-Control', 'no-store, max-age=0')
  c.header('Pragma', 'no-cache')
  c.header('Vary', 'Cookie')
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    c.header('Allow', 'GET, HEAD')
    return c.json({ error: 'method_not_allowed' }, 405)
  }
  const { session } = c.get('ssojet')
  if (!session) return c.json({ isAuthenticated: false, user: null })
  const user = session.user
  const claims = {}
  for (const [k, v] of Object.entries(user)) if (!PROTOCOL_CLAIMS.has(k)) claims[k] = v
  return c.json({
    isAuthenticated: true,
    user: {
      sub: user.sub,
      ...(typeof user.email === 'string' ? { email: user.email } : {}),
      ...(typeof user.name === 'string' ? { name: user.name } : {}),
      claims,
    },
    expiresAt: session.expiresAt,
  })
})
app.get('/', (c) => c.text('home'))
app.get('*', (c) => c.text(`page ${c.req.path}`))

// ------------------------------------------------------------- HTTP bridge

function serve(port, handler) {
  const server = createServer(async (req, res) => {
    try {
      const headers = new Headers()
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) for (const x of v) headers.append(k, x)
        else if (v !== undefined) headers.set(k, v)
      }
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
      const request = new Request(`http://${req.headers.host}${req.url}`, {
        method: req.method,
        headers,
        ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
      })
      const response = await handler(request)
      res.statusCode = response.status
      response.headers.forEach((v, k) => {
        if (k !== 'set-cookie') res.setHeader(k, v)
      })
      const cookies = response.headers.getSetCookie()
      if (cookies.length) res.setHeader('set-cookie', cookies)
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch (err) {
      res.statusCode = 500
      res.end(String(err?.stack ?? err))
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

await serve(IDP_PORT, idp)
await serve(APP_PORT, (req) => app.fetch(req))
process.stdout.write(`ready ${APP} ${IDP}\n`)

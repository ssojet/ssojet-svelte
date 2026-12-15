/**
 * Why something went wrong:
 * - `network_error`: the session request did not reach the backend (offline, CORS, DNS).
 * - `http_error`: the backend answered with an unexpected status (not 2xx, 401 or 403).
 * - `invalid_response`: the backend answered, but not with the session contract.
 * - `invalid_config`: an option to `createSSOJet()` / `<SSOJetProvider>` is unusable,
 *   e.g. an unsafe `baseUrl`.
 * - `missing_provider`: `getSSOJet()` or a component was used outside `<SSOJetProvider>`
 *   (or a component tree without `setSSOJetContext()`).
 */
export type SSOJetSvelteErrorCode =
  | 'network_error'
  | 'http_error'
  | 'invalid_response'
  | 'invalid_config'
  | 'missing_provider'

export class SSOJetSvelteError extends Error {
  readonly code: SSOJetSvelteErrorCode
  /** HTTP status, for `http_error`. */
  readonly status: number | undefined

  constructor(
    code: SSOJetSvelteErrorCode,
    message: string,
    options?: { status?: number; cause?: unknown },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'SSOJetSvelteError'
    this.code = code
    this.status = options?.status
  }
}

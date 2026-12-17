export { createSSOJet, SSOJetAuth } from './auth.svelte.js'
export { getSSOJet, setSSOJetContext } from './context.js'
export { SSOJetSvelteError, type SSOJetSvelteErrorCode } from './errors.js'
export { type RequireAuthOptions, requireAuth } from './guard.js'
export { AUTO_LOGIN_KEY, isLoginLoopDetected } from './loop.js'
export { default as ProtectedRoute } from './ProtectedRoute.svelte'
export { default as SignedIn } from './SignedIn.svelte'
export { default as SignedOut } from './SignedOut.svelte'
export { default as SignInButton } from './SignInButton.svelte'
export { default as SignOutButton } from './SignOutButton.svelte'
export { default as SSOJetProvider } from './SSOJetProvider.svelte'
export type {
  AuthState,
  LoginOptions,
  LogoutOptions,
  ProtectedRouteProps,
  SessionResponse,
  SignedProps,
  SignInButtonProps,
  SignOutButtonProps,
  SSOJetOptions,
  SSOJetUser,
} from './types.js'
export type { LogoutMethod } from './url.js'

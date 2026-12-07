// GET /wizard/api/auth/callback — GitHub redirects here with ?code&state.
// Verify the CSRF state, exchange the code for a user token (server-side, the
// client secret never leaves this function), look up the user, and store an
// encrypted session cookie. On any failure we bounce back to the app with an
// ?auth_error naming what went wrong, which the Send step puts in plain words,
// and log the same reason so a failed sign-in shows up in the Worker's logs.

import { parseCookies, serializeCookie } from '../../_lib/cookies.js'
import { timingSafeEqual, verify } from '../../_lib/crypto.js'
import { writeSession } from '../../_lib/session.js'
import { json, missingEnv } from '../../_lib/http.js'
import { BASE_PATH, type Ctx } from '../../_lib/env.js'

const STATE_COOKIE = 'cw_oauth_state'

/** GitHub's `POST /login/oauth/access_token` response. It also carries a
 *  refresh token, valid for six months, which is deliberately not kept: the
 *  session ends when the 8-hour token does, and signing in again is one click. */
interface TokenResponse {
  access_token?: string
  /** Seconds, for GitHub Apps with expiring tokens. */
  expires_in?: number
  /** GitHub's short code when it refuses, e.g. `bad_verification_code`. */
  error?: string
}

/** Why a sign-in failed, as `?auth_error` tells the Send step.
 *  - `cancelled`: they said no on GitHub's screen.
 *  - `interrupted`: the trip didn't match the one we started. It took over 10
 *    minutes, began in another tab or browser, or the page was reloaded.
 *  - `github`: GitHub answered, but didn't finish signing them in.
 *  - `unreachable`: GitHub didn't answer at all. */
type Reason = 'cancelled' | 'interrupted' | 'github' | 'unreachable'

/** The fields of `GET /user` this flow reads. */
interface GitHubUser {
  login: string
  name: string | null
  avatar_url: string
  id: number
}

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const missing = missingEnv(env)
  if (missing) return json({ error: `Server not configured: missing ${missing}` }, 500)

  const url = new URL(request.url)
  const fail = (reason: Reason, detail?: string) => {
    console.warn('Sign-in failed:', reason, ...(detail === undefined ? [] : [detail]))
    return backToApp(url.origin, reason)
  }

  // GitHub comes back with `?error` instead of a code when they cancel on its
  // screen (`access_denied`), or when it refuses the request itself.
  const ghError = url.searchParams.get('error')
  if (ghError) return fail(ghError === 'access_denied' ? 'cancelled' : 'github', ghError)

  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const cookieState = parseCookies(request)[STATE_COOKIE]

  // The state GitHub echoes must exactly match the cookie we set AND carry a
  // valid signature. Either check failing means a forged/replayed callback.
  // The cookie lasts 10 minutes, so a missing one is most often a slow trip.
  if (!code || !state || !cookieState) {
    return fail('interrupted', cookieState ? 'no code or state' : 'state cookie missing')
  }
  if (!timingSafeEqual(state, cookieState)) return fail('interrupted', 'state mismatch')
  if (!(await verify(state, env.SESSION_SECRET))) return fail('interrupted', 'state invalid')

  // Exchange code -> user access token. Secret stays here, server-side.
  let tokenData: TokenResponse
  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: `${url.origin}${BASE_PATH}/api/auth/callback`,
      }),
    })
    tokenData = await tokenRes.json<TokenResponse>().catch((): TokenResponse => ({}))
    if (!tokenData.access_token) {
      return fail('github', `token exchange: ${tokenData.error ?? tokenRes.status}`)
    }
  } catch {
    return fail('unreachable', 'token exchange')
  }

  // Identify the user, for display and for finding their copy of the docs.
  let user: GitHubUser
  try {
    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'frameworks-contribution-wizard',
      },
    })
    if (!userRes.ok) return fail('github', `user lookup: ${userRes.status}`)
    user = await userRes.json<GitHubUser>()
  } catch {
    return fail('unreachable', 'user lookup')
  }

  const sessionCookie = await writeSession(env, {
    // Token stays encrypted + server-side; never sent to the browser.
    token: tokenData.access_token,
    // GitHub Apps with expiring tokens include expires_in (seconds).
    tokenExpiresAt: tokenData.expires_in
      ? Date.now() + tokenData.expires_in * 1000
      : null,
    login: user.login,
    name: user.name || user.login,
    avatar: user.avatar_url,
    userId: user.id,
  })

  const headers = new Headers()
  headers.append('Set-Cookie', sessionCookie)
  headers.append('Set-Cookie', serializeCookie(STATE_COOKIE, '', { maxAge: 0 }))
  headers.set('Location', `${url.origin}${BASE_PATH}/?connected=1`)
  return new Response(null, { status: 302, headers })
}

function backToApp(origin: string, error: string): Response {
  const headers = new Headers()
  // Clear any stale state cookie on the way out.
  headers.append('Set-Cookie', serializeCookie(STATE_COOKIE, '', { maxAge: 0 }))
  headers.set('Location', `${origin}${BASE_PATH}/?auth_error=${encodeURIComponent(error)}`)
  return new Response(null, { status: 302, headers })
}

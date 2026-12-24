// Sign-in to Microsoft for drive.js, with an app registration of the reader. The tokens stay in the
// storage of the app. Microsoft gives them only to a request that does not come from a web page, so
// Java sends it.
import { read, save } from '../../iphone/src/storage.js'
import { ask } from './native.js'
import { answered, challengeOf, listen, random } from './signin.js'

export const redirectUri = 'http://localhost'
const page = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?'
const scope = 'openid profile offline_access Files.ReadWrite'
const live = 'microsoft'
const again = () => Error('Reconnect OneDrive to resume syncing.')

export const prepare = async () => {}
async function exchange(values) {
  const reply = await ask('microsoft', String(new URLSearchParams({ ...values, scope })))
  if (reply.access_token) return reply
  const { error = '', error_description: detail = '' } = reply
  let message = 'Microsoft sign-in did not work. Try again shortly.'
  if (/AADSTS(?:700016|90002)\b/.test(detail)) message = 'Microsoft does not know this application ID.'
  else if (/AADSTS(?:7000218|50011)\b/.test(detail))
    message = 'Add http://localhost under Mobile and desktop applications in Microsoft Entra.'
  throw Object.assign(Error(message), { code: error })
}
const tokens = (grant) => ({
  refresh: grant.refresh_token,
  access: grant.access_token,
  expires: Date.now() + (grant.expires_in - 60) * 1000,
})
function claims(token) {
  const text = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0))))
}
export async function signIn(clientId) {
  const verifier = random(),
    state = random()
  const back = await listen('localhost')
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: back,
    response_type: 'code',
    response_mode: 'query',
    scope,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: 'S256',
    state,
    prompt: 'select_account',
  })
  const answer = new URLSearchParams(await answered(page + query, state))
  const refused = answer.get('error')
  if (refused === 'access_denied') throw Error('Microsoft sign-in was cancelled.')
  if (refused) throw Error('Microsoft did not sign you in: ' + refused.slice(0, 80))
  const grant = await exchange({
    client_id: clientId,
    grant_type: 'authorization_code',
    code: answer.get('code') || '',
    code_verifier: verifier,
    redirect_uri: back,
  })
  const { oid, tid, preferred_username: username, name } = claims(grant.id_token)
  const user = oid + '.' + tid
  if (!save(live, { clientId, user, ...tokens(grant) }))
    throw Error('Unable to save the connection on this device.')
  return { user, username: username || name }
}
let renewing
export async function accessToken({ clientId, user }) {
  const saved = read(live, null)
  if (saved?.clientId !== clientId || saved.user !== user) throw Error('Sign in to OneDrive again.')
  if (saved.access && saved.expires > Date.now()) return saved.access
  if (!saved.refresh) throw again()
  renewing ??= renew(saved).finally(() => (renewing = null))
  return renewing
}
async function renew(saved) {
  const keep = (next) => {
    // The library may have been disconnected in the meantime.
    if (read(live, null)?.refresh === saved.refresh) save(live, { ...saved, ...next })
  }
  try {
    const { clientId, refresh } = saved
    const grant = await exchange({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refresh,
    })
    keep(tokens({ refresh_token: refresh, ...grant }))
    return grant.access_token
  } catch (e) {
    if (!/^(?:invalid_grant|interaction_required)$/.test(e.code)) throw e
    keep({ refresh: null, access: null })
    throw again()
  }
}
export const forget = async () => save(live, null)

// Sign-in to Microsoft for drive.js, with an app registration of the reader and MSAL.
export const redirectUri = location.origin + '/auth.html'
const scopes = ['Files.ReadWrite']
const clients = new Map()
export function prepare(id) {
  if (!clients.has(id)) {
    clients.set(
      id,
      import('@azure/msal-browser').then(async ({ PublicClientApplication }) => {
        const auth = new PublicClientApplication({
          auth: { clientId: id, authority: 'https://login.microsoftonline.com/common', redirectUri },
          cache: { cacheLocation: 'localStorage' },
        })
        await auth.initialize()
        return auth
      }),
    )
  }
  return clients.get(id)
}
export async function signIn(clientId) {
  const auth = await prepare(clientId)
  const { account } = await auth.loginPopup({ scopes, prompt: 'select_account' })
  return { user: account.homeAccountId, username: account.username }
}
export async function accessToken({ clientId, user }) {
  const auth = await prepare(clientId)
  const account = auth.getAccount({ homeAccountId: user })
  if (!account) throw Error('Sign in to OneDrive again.')
  try {
    return (await auth.acquireTokenSilent({ account, scopes })).accessToken
  } catch {
    throw Error('Reconnect OneDrive to resume syncing.')
  }
}
export async function forget({ clientId, user }) {
  const auth = await prepare(clientId)
  const account = auth.getAccount({ homeAccountId: user })
  if (account) await auth.clearCache({ account })
}

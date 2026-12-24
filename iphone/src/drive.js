// OneDrive for the iPhone and web app through Microsoft Graph. Google Drive is in google.js.
import { save, deviceId } from './storage.js'
import { join, place, checkName, scopeOf } from './names.js'
const graph = 'https://graph.microsoft.com/v1.0'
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
const folderKey = (dir) => (dir ? dir.split('/').map(encodeURIComponent).join('/') : '')
export async function connect(clientId, folder) {
  const parts = folder.trim().split('/').filter(Boolean).map(checkName)
  if (parts.at(-1)?.toLowerCase() !== 'folio') parts.push('Folio')
  const auth = await prepare(clientId)
  const result = await auth.loginPopup({ scopes, prompt: 'select_account' })
  const config = {
    clientId,
    user: result.account.homeAccountId,
    username: result.account.username,
    folder: parts.join('/'),
  }
  const drive = new Drive(config)
  let root = await drive.json('/me/drive/root')
  for (const name of parts) root = await drive.ensure(root.id, name)
  if (!root.folder) throw Error('Choose a OneDrive folder.')
  config.rootId = root.id
  return config
}
export async function forget(config) {
  const auth = await prepare(config.clientId)
  const account = auth.getAccount({ homeAccountId: config.user })
  if (account) await auth.clearCache({ account })
}
export class Drive {
  constructor(config, token) {
    this.config = config
    this.scope = scopeOf(config)
    this.getToken =
      token ||
      (async () => {
        const auth = await prepare(config.clientId)
        const account = auth.getAccount({ homeAccountId: config.user })
        if (!account) throw Error('Sign in to OneDrive again.')
        try {
          return (await auth.acquireTokenSilent({ account, scopes })).accessToken
        } catch {
          throw Error('Reconnect OneDrive to resume syncing.')
        }
      })
  }
  async json(path, method = 'GET', body, optional = false, headers = {}) {
    const url = path.startsWith('/') ? graph + path : path
    if (!url.startsWith(graph + '/')) throw Error('Invalid OneDrive endpoint.')
    const token = await this.getToken()
    const binary = body instanceof Blob
    const res = await fetch(url, {
      method,
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body
          ? { 'Content-Type': binary ? body.type || 'application/pdf' : 'application/json' }
          : {}),
        ...headers,
      },
      body: body == null ? undefined : binary ? body : JSON.stringify(body),
    })
    if (optional && res.status === 404) return null
    if (!res.ok) {
      const message = {
        401: 'Reconnect OneDrive to continue.',
        403: 'OneDrive access was denied.',
        404: 'This item moved or is unavailable. Refresh the library.',
        409: 'That name is already in use.',
        412: 'The item changed on another device. Refresh the library.',
        429: 'OneDrive is busy. Try again shortly.',
        507: 'OneDrive is full.',
      }[res.status]
      throw Object.assign(Error(message || 'OneDrive could not complete the request.'), {
        status: res.status,
      })
    }
    return res.status === 204 ? null : res.json()
  }
  item(id) {
    return '/me/drive/items/' + encodeURIComponent(id)
  }
  path(rel) {
    return this.item(this.config.rootId) + (rel ? ':/' + folderKey(rel) : '')
  }
  async children(id) {
    let next = this.item(id) + '/children?$select=id,name,folder,file,size,eTag'
    const items = []
    while (next) {
      const res = await this.json(next)
      items.push(...res.value)
      next = res['@odata.nextLink']
    }
    return items
  }
  async ensure(id, name) {
    const where = this.item(id)
    let found = await this.json(where + ':/' + encodeURIComponent(name), 'GET', null, true)
    if (!found) {
      try {
        found = await this.json(where + '/children', 'POST', {
          name,
          folder: {},
          '@microsoft.graph.conflictBehavior': 'fail',
        })
      } catch (e) {
        if (e.status !== 409) throw e
        found = await this.json(where + ':/' + encodeURIComponent(name))
      }
    }
    if (!found?.folder) throw Error('A required OneDrive folder is unavailable.')
    return found
  }
  async list() {
    const folders = Object.assign(Object.create(null), { '': this.config.rootId }),
      files = []
    const visit = async (dir, id) => {
      for (const item of await this.children(id)) {
        if (item.name.toLowerCase() === '_folio' || item.remoteItem) continue
        const path = join(dir, item.name)
        if (item.folder) {
          folders[path] = item.id
          await visit(path, item.id)
        } else if (item.file && /\.pdf$/i.test(item.name))
          files.push({ name: item.name, dir, id: item.id, etag: item.eTag })
      }
    }
    await visit('', this.config.rootId)
    const catalog = { folders, files }
    save('catalog:' + this.scope, catalog)
    return catalog
  }
  async create(parentId, name) {
    return this.json(this.item(parentId) + '/children', 'POST', {
      name: checkName(name),
      folder: {},
      '@microsoft.graph.conflictBehavior': 'fail',
    })
  }
  async move(id, folderId, name, etag) {
    return this.json(
      this.item(id),
      'PATCH',
      { name: checkName(name), parentReference: { id: folderId } },
      false,
      etag ? { 'If-Match': etag } : {},
    )
  }
  async trash(id, etag) {
    const data = await this.ensure(this.config.rootId, '_Folio')
    const bin = await this.ensure(data.id, 'Trash')
    const bucket = await this.create(bin.id, crypto.randomUUID())
    return this.json(
      this.item(id),
      'PATCH',
      { parentReference: { id: bucket.id } },
      false,
      etag ? { 'If-Match': etag } : {},
    )
  }
  // `was` is the name of the file before it got the title of the paper.
  async upload(folder, name, blob, was) {
    checkName(name)
    if (blob.size > 250000000) throw Error('Use Files for PDFs larger than 250 MB.')
    const { id } = await this.json(this.path(folder))
    const items = await this.children(id)
    const { copy, name: next } = await place(items, { name, was, blob }, (id) => this.bytes(id))
    let file = copy
    if (!copy) {
      const url = this.path(join(folder, next)) + ':/content?%40microsoft.graph.conflictBehavior=fail'
      file = await this.json(url, 'PUT', blob)
    } else if (copy.name !== next) file = await this.move(copy.id, id, next, copy.eTag)
    return { id: file.id, name: file.name, etag: file.eTag }
  }
  async bytes(id) {
    const item = await this.json(this.item(id) + '?$select=id,size,@microsoft.graph.downloadUrl')
    const url = item['@microsoft.graph.downloadUrl']
    if (!url?.startsWith('https://')) throw Error('OneDrive download unavailable.')
    const res = await fetch(url, {
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
    if (!res.ok) throw Error('Download failed. Try again when online.')
    return res.arrayBuffer()
  }
  async states(key) {
    const meta = await this.json(this.path('_Folio/Reading/' + key), 'GET', null, true)
    if (!meta) return []
    const records = []
    for (const file of await this.children(meta.id)) {
      if (!file.file || !/\.json$/i.test(file.name) || file.size > 8388608) continue
      const buffer = await this.bytes(file.id)
      try {
        records.push(JSON.parse(new TextDecoder().decode(buffer)))
      } catch {}
    }
    return records
  }
  async publish(key, record) {
    const device = deviceId()
    let folder = await this.json(this.path('_Folio/Reading/' + key), 'GET', null, true)
    if (!folder) {
      folder = { id: this.config.rootId }
      for (const name of ['_Folio', 'Reading', key]) folder = await this.ensure(folder.id, name)
    }
    await this.json(this.item(folder.id) + ':/' + device + '.json:/content', 'PUT', record)
  }
}

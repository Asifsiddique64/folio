// Google Drive for the iPhone and web app, with the same methods as the OneDrive class in drive.js.
// The reader signs in with a Google client of their own. Its ID and secret are typed in once and
// stay on this device. Never put them in the source or in a build.
import { read, save, deviceId } from './storage.js'
import { join, parent, leaf, same, place, checkName, scopeOf } from './names.js'

const api = 'https://www.googleapis.com/drive/v3/'
const uploads = 'https://www.googleapis.com/upload/drive/v3/'
const permission = 'https://www.googleapis.com/auth/drive'
const folderType = 'application/vnd.google-apps.folder'
const fields = 'id,name,mimeType,md5Checksum,size,createdTime,parents,trashed'
// The sign-in of the connected library, and one that was started and has no folder yet.
const live = 'google'
const draft = 'google-request'

// Where Google sends the browser with its answer, unless `back` is another address.
const home = () => location.origin + '/auth.html'
export const validClient = (id) => /^[\w-]+\.apps\.googleusercontent\.com$/.test(id)
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const base64 = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)))
async function send(url, options) {
  try {
    return await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      ...options,
    })
  } catch {
    throw Error('Google Drive is out of reach. Check your connection.')
  }
}

// The page leaves for Google and comes back through auth.html, which adds the answer to the saved
// request. An installed iPhone app cannot use a popup for this.
export const pending = () => read(draft, null)
export const signIn = () => read(draft, null) || read(live, null)
export async function begin({ clientId, secret, folder, back = home() }) {
  folderNames(folder)
  const verifier = random()
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = base64(hash)
  const asked = { clientId, secret, folder, back, verifier, challenge, state: random() }
  if (!save(draft, asked)) throw Error('Unable to save the sign-in on this device.')
  return address(asked)
}
export function address({ clientId, back = home(), challenge, state }) {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: back,
    response_type: 'code',
    scope: permission,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    // Google hands out a lasting sign-in only when it asks for consent.
    access_type: 'offline',
    prompt: 'select_account consent',
  })
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + query
}
export async function finish(answer) {
  const { clientId, secret, folder, back = home(), verifier, state } = pending() || {}
  const reply = new URLSearchParams(answer.slice(answer.indexOf('?') + 1).trim())
  if (!state || reply.get('state') !== state)
    throw Error('This answer belongs to another sign-in. Sign in with Google again.')
  // A code works once. Keep what was typed for the next attempt.
  save(draft, { clientId, secret, folder })
  const refused = reply.get('error')
  if (refused === 'access_denied') throw Error('Google sign-in was cancelled.')
  if (refused) throw Error('Google did not sign you in: ' + refused.slice(0, 80))
  const grant = await exchange({
    client_id: clientId,
    ...(secret && { client_secret: secret }),
    code: reply.get('code') || '',
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: back,
  })
  if (!grant.scope?.split(' ').includes(permission))
    throw Error('Allow access to your Google Drive files when Google asks for it.')
  if (!grant.refresh_token) throw Error('Google did not confirm the sign-in. Sign in again.')
  save(draft, { clientId, secret, folder, ...tokens(grant) })
  return connect(folder, draft)
}
async function exchange(values) {
  const res = await send('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams(values),
  })
  const reply = await res.json().catch(() => ({}))
  if (res.ok && reply.access_token) return reply
  const { error: code = '', error_description: detail = '' } = reply
  let message = 'Google sign-in did not work. Try again shortly.'
  if (/client_secret/.test(detail))
    message = 'Google also asks for the client secret. Add it and sign in again.'
  else if (/client/.test(code)) message = 'Google does not accept this Client ID and secret. Check both.'
  else if (code === 'invalid_grant') message = 'This sign-in has expired. Sign in with Google again.'
  throw Object.assign(Error(message), { code })
}
const tokens = (grant) => ({
  refresh: grant.refresh_token,
  access: grant.access_token,
  expires: Date.now() + (grant.expires_in - 60) * 1000,
})
// Where a sign-in with these values is kept, if there is one that still works.
export const signedIn = ({ clientId, secret }) =>
  [draft, live].find((key) => {
    const saved = read(key, null)
    return saved?.refresh && saved.clientId === clientId && saved.secret === secret
  })
const renewing = new Map()
const tokenFrom = (key) => async (refused) => {
  const saved = read(key, null)
  if (!saved?.refresh) throw Error('Reconnect Google Drive to resume syncing.')
  if (saved.access && saved.access !== refused && saved.expires > Date.now()) return saved.access
  if (!renewing.has(key)) renewing.set(key, renew(key, saved).finally(() => renewing.delete(key)))
  return renewing.get(key)
}
async function renew(key, saved) {
  const keep = (next) => {
    // The library may have been disconnected in the meantime.
    if (read(key, null)?.refresh === saved.refresh) save(key, { ...saved, ...next })
  }
  try {
    const grant = await exchange({
      client_id: saved.clientId,
      ...(saved.secret && { client_secret: saved.secret }),
      refresh_token: saved.refresh,
      grant_type: 'refresh_token',
    })
    keep(tokens({ refresh_token: saved.refresh, ...grant }))
    return grant.access_token
  } catch (e) {
    if (e.code !== 'invalid_grant') throw e
    keep({ refresh: null, access: null })
    throw Error('Reconnect Google Drive to resume syncing.')
  }
}
function folderNames(path) {
  const names = path
    .split('/')
    .map((name) => name.trim())
    .filter(Boolean)
  if (names.length && same(names[0], 'My Drive')) names.shift()
  if (!names.length || !same(names.at(-1), 'Folio')) names.push('Folio')
  return names.map(checkName)
}
export async function connect(folder, key) {
  const names = folderNames(folder)
  const drive = new GoogleDrive({ provider: 'google', user: '', rootId: 'root' }, tokenFrom(key))
  const { user } = await drive.json(api + 'about?fields=user(displayName,emailAddress,permissionId)')
  let id = 'root'
  for (const name of names) {
    const folders = await drive.find(inside([id]) + ' and ' + isFolder)
    const found = folders.find((f) => f.name === name) || folders.find((f) => same(f.name, name))
    id = (found || (await drive.make(id, name))).id
  }
  const { clientId, secret, refresh, access, expires } = read(key, null)
  if (!save(live, { clientId, secret, refresh, access, expires }))
    throw Error('Unable to save the connection on this device.')
  save(draft, null)
  return {
    provider: 'google',
    clientId,
    user: user.permissionId,
    username: user.emailAddress || user.displayName,
    folder: names.join('/'),
    rootId: id,
  }
}
// Only this device forgets the sign-in. Withdrawing it at Google would disconnect all devices.
export async function forget() {
  save(live, null)
  save(draft, null)
}

const quote = (text) => "'" + text.replace(/[\\']/g, '\\$&') + "'"
const inside = (ids) => '(' + ids.map((id) => quote(id) + ' in parents').join(' or ') + ')'
const isFolder = "mimeType = '" + folderType + "'"
const oldest = (a, b) => (a.createdTime + a.id < b.createdTime + b.id ? -1 : 1)
const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true })
const gone = 'This item moved or is unavailable. Refresh the library.'
const missing = () => Object.assign(Error(gone), { status: 404 })
// Google documents and shortcuts have no content of their own.
const stored = (item) => !item.mimeType.startsWith('application/vnd.google-apps.')
function explain(status, reason) {
  if (/accessNotConfigured|SERVICE_DISABLED/.test(reason))
    return 'Enable the Google Drive API for your Google client, wait a few minutes and try again.'
  if (/storageQuota/.test(reason)) return 'Google Drive is full.'
  if (/insufficientPermissions|domainPolicy/.test(reason))
    return 'This Google account does not let Folio use its Drive files.'
  if (/rateLimit|dailyLimit/i.test(reason) || status === 429)
    return 'Google Drive is busy. Try again shortly.'
  const known = {
    401: 'Reconnect Google Drive to continue.',
    403: 'Google Drive access was denied.',
    404: gone,
  }
  return known[status] || 'Google Drive could not complete the request.'
}
async function failure(res) {
  const { error } = await res.json().catch(() => ({}))
  const reason = error?.errors?.[0]?.reason || error?.status || ''
  return Object.assign(Error(explain(res.status, reason)), { status: res.status, reason })
}

// Google Drive allows equal names in one folder. When two devices create the same folder while one
// of them is offline, there are two. New files go to the oldest one and all of them are read.
export class GoogleDrive {
  constructor(config, token = tokenFrom(live)) {
    this.config = config
    this.scope = scopeOf(config)
    this.getToken = token
    this.known = new Map()
    this.records = new Map()
    this.own = new Map()
  }
  async request(url, { headers, ...options } = {}) {
    let refused
    for (let tries = 0; ; tries++) {
      const token = await this.getToken(refused)
      const res = await send(url, {
        ...options,
        headers: { ...headers, Authorization: 'Bearer ' + token },
      })
      if (res.ok) return res
      const error = await failure(res)
      if (res.status === 401 && !refused) {
        refused = token
        continue
      }
      // A POST that failed at Google may still have created its file, so it is not repeated.
      const busy = res.status === 429 || /rateLimitExceeded/i.test(error.reason)
      if (tries > 2 || !(busy || (res.status >= 500 && options.method !== 'POST'))) throw error
      await wait(2 ** tries * 1000 + Math.random() * 500)
    }
  }
  async json(url, method = 'GET', value) {
    const body = value && {
      body: JSON.stringify(value),
      headers: { 'Content-Type': 'application/json' },
    }
    return (await this.request(url, { method, ...body })).json()
  }
  // Folder ids are remembered. Look for them again when another device has removed one.
  async retry(work) {
    try {
      return await work()
    } catch (e) {
      if (e.status !== 404) throw e
      this.known.clear()
      this.own.clear()
      return work()
    }
  }
  item(id, options) {
    return api + 'files/' + encodeURIComponent(id) + '?' + new URLSearchParams({ fields, ...options })
  }
  async current(id, etag) {
    const item = await this.json(this.item(id))
    if (item.trashed) throw missing()
    if (etag && item.md5Checksum !== etag)
      throw Error('The item changed on another device. Refresh the library.')
    return item
  }
  async find(query) {
    const found = []
    let pageToken
    do {
      const search = new URLSearchParams({
        q: query + ' and trashed = false',
        fields: 'nextPageToken,files(' + fields + ')',
        pageSize: 1000,
        ...(pageToken && { pageToken }),
      })
      const page = await this.json(api + 'files?' + search)
      found.push(...page.files)
      pageToken = page.nextPageToken
    } while (pageToken)
    return found.sort(oldest)
  }
  async list() {
    const { rootId } = this.config
    await this.current(rootId).catch((e) => {
      if (e.status !== 404) throw e
      throw Error('The library folder is no longer in Google Drive. Choose it again in the settings.')
    })
    const folders = Object.assign(Object.create(null), { '': rootId }),
      files = [],
      seen = new Set([rootId])
    let level = new Map([[rootId, '']])
    while (level.size) {
      const ids = [...level.keys()],
        next = new Map()
      for (let i = 0; i < ids.length; i += 40) {
        for (const item of await this.find(inside(ids.slice(i, i + 40)))) {
          const name = item.name.replaceAll('/', '_')
          if (seen.has(item.id) || same(name, '_Folio')) continue
          seen.add(item.id)
          const dir = level.get(item.parents.find((id) => level.has(id)))
          if (item.mimeType === folderType) {
            const path = join(dir, name)
            folders[path] ??= item.id
            next.set(item.id, path)
          } else if (/\.pdf$/i.test(name) && stored(item))
            files.push({ name, dir, id: item.id, etag: item.md5Checksum })
        }
      }
      level = next
    }
    const catalog = { folders, files: files.sort(byName) }
    save('catalog:' + this.scope, catalog)
    return catalog
  }
  make(parentId, name) {
    return this.json(api + 'files?' + new URLSearchParams({ fields }), 'POST', {
      name,
      mimeType: folderType,
      parents: [parentId],
    })
  }
  async vacant(folderId, name, id) {
    const items = await this.find(inside([folderId]))
    return !items.some((item) => item.id !== id && same(item.name, name))
  }
  async create(parentId, name) {
    checkName(name)
    await this.current(parentId)
    if (!(await this.vacant(parentId, name))) throw Error('That name is already in use.')
    return this.make(parentId, name)
  }
  put(item, folderId, changes) {
    const parents = !item.parents.includes(folderId) && {
      addParents: folderId,
      removeParents: item.parents.join(','),
    }
    return this.json(this.item(item.id, parents), 'PATCH', changes)
  }
  async move(id, folderId, name, etag) {
    checkName(name)
    const item = await this.current(id, etag)
    await this.current(folderId)
    if (!(await this.vacant(folderId, name, id))) throw Error('That name is already in use.')
    return this.put(item, folderId, { name })
  }
  async trash(id, etag) {
    const item = await this.current(id, etag)
    const bucket = await this.retry(async () =>
      this.make(await this.folder('_Folio/Trash'), crypto.randomUUID()),
    )
    return this.put(item, bucket.id, {})
  }
  // `was` is the name of the file before it got the title of the paper.
  async upload(folder, name, blob, was) {
    checkName(name)
    if (blob.size > 250000000) throw Error('Use Files for PDFs larger than 250 MB.')
    const { folders } = read('catalog:' + this.scope, null) || (await this.list())
    if (!Object.hasOwn(folders, folder)) throw missing()
    const { id } = await this.current(folders[folder])
    const items = await this.find(inside([id]))
    const { copy, name: next } = await place(items, { name, was, blob }, (id) => this.bytes(id))
    let file = copy
    if (!copy) file = await this.store({ name: next, parents: [id], mimeType: 'application/pdf' }, blob)
    else if (copy.name !== next) file = await this.put(copy, id, { name: next })
    return { id: file.id, name: file.name.replaceAll('/', '_'), etag: file.md5Checksum }
  }
  // Google asks for a resumable upload above 5 MB.
  async store(info, blob) {
    const url = (uploadType) => uploads + 'files?' + new URLSearchParams({ uploadType, fields })
    if (blob.size > 5000000) {
      const start = await this.request(url('resumable'), {
        method: 'POST',
        body: JSON.stringify(info),
        headers: {
          'Content-Type': 'application/json',
          'X-Upload-Content-Type': info.mimeType,
          'X-Upload-Content-Length': String(blob.size),
        },
      })
      const session = start.headers.get('Location')
      if (/^https:\/\/[\w.-]+\.googleapis\.com\//.test(session)) {
        const res = await send(session, { method: 'PUT', body: blob })
        if (!res.ok) throw await failure(res)
        return res.json()
      }
    }
    const boundary = 'folio-' + crypto.randomUUID()
    const part = (type) => '--' + boundary + '\r\nContent-Type: ' + type + '\r\n\r\n'
    const body = new Blob([
      part('application/json; charset=UTF-8') + JSON.stringify(info) + '\r\n' + part(info.mimeType),
      blob,
      '\r\n--' + boundary + '--',
    ])
    const headers = { 'Content-Type': 'multipart/related; boundary=' + boundary }
    return (await this.request(url('multipart'), { method: 'POST', body, headers })).json()
  }
  async bytes(id) {
    const url = api + 'files/' + encodeURIComponent(id) + '?alt=media'
    return (await this.request(url, { redirect: 'follow' })).arrayBuffer()
  }
  // Ids of all folders at this path, oldest first.
  async locate(path) {
    const known = this.known.get(path)
    if (known?.until > Date.now()) return known.ids
    const above = parent(path) ? await this.locate(parent(path)) : [this.config.rootId]
    if (!above.length) return []
    const folders = await this.find(
      ['name = ' + quote(leaf(path)), isFolder, inside(above)].join(' and '),
    )
    const ids = folders.map((f) => f.id)
    if (ids.length) this.remember(path, ids)
    return ids
  }
  remember(path, ids) {
    this.known.set(path, { ids, until: Date.now() + 180000 })
  }
  // One at a time, so that two papers do not both create the folders above them.
  folder(path) {
    const work = async () => {
      let id = this.config.rootId,
        at = ''
      for (const name of path.split('/')) {
        at = join(at, name)
        let [next] = await this.locate(at)
        if (!next) {
          next = (await this.make(id, name)).id
          this.remember(at, [next])
        }
        id = next
      }
      return id
    }
    return (this.last = (this.last || Promise.resolve()).then(work, work))
  }
  async states(key) {
    return this.retry(async () => {
      const homes = await this.locate('_Folio/Reading/' + key)
      if (!homes.length) return []
      const files = await this.find(inside(homes))
      const records = await Promise.all(
        files
          .filter((f) => /\.json$/i.test(f.name) && stored(f) && Number(f.size) <= 8388608)
          .map((file) => this.record(file)),
      )
      return records.filter(Boolean)
    })
  }
  // The files of other devices rarely change between two checks.
  async record({ id, md5Checksum }) {
    let known = this.records.get(id)
    if (!known || !md5Checksum || known.md5Checksum !== md5Checksum) {
      const data = await this.bytes(id)
      known = { md5Checksum }
      try {
        known.record = JSON.parse(new TextDecoder().decode(data))
      } catch {}
      this.records.set(id, known)
    }
    return known.record
  }
  async publish(key, record) {
    const name = deviceId() + '.json'
    const body = new Blob([JSON.stringify(record)], { type: 'application/json' })
    const file = await this.retry(async () => {
      const file = await this.write(key, name, body)
      // The folder is in the bin.
      if (file.trashed) throw missing()
      return file
    })
    this.own.set(key, file.id)
    this.records.set(file.id, { md5Checksum: file.md5Checksum, record })
  }
  async write(key, name, body) {
    let id = this.own.get(key)
    if (!id) {
      const home = await this.folder('_Folio/Reading/' + key)
      const [old] = await this.find('name = ' + quote(name) + ' and ' + inside([home]))
      if (!old) return this.store({ name, parents: [home], mimeType: body.type }, body)
      id = old.id
    }
    const query = new URLSearchParams({ uploadType: 'media', fields })
    const res = await this.request(uploads + 'files/' + encodeURIComponent(id) + '?' + query, {
      method: 'PATCH',
      body,
      headers: { 'Content-Type': body.type },
    })
    return res.json()
  }
}

// A small Google in memory for the tests: sign-in with PKCE, and Drive with equal names, pages,
// a bin that includes what is inside a folder, and no protection against overwriting.
import { createHash, randomUUID } from 'node:crypto'

const folderType = 'application/vnd.google-apps.folder'
const text = (data) => new TextDecoder().decode(data)
const md5 = (data) => createHash('md5').update(data).digest('hex')

export class FakeGoogle {
  constructor({ clientId = '1-a.apps.googleusercontent.com', secret = 'GOCSPX-test' } = {}) {
    Object.assign(this, { clientId, secret, enabled: true, scope: null, pageSize: 1000, lifetime: 3599 })
    this.files = new Map()
    this.codes = new Map()
    this.sessions = new Map()
    this.refresh = new Set()
    this.access = new Set()
    this.log = []
    this.failures = []
    this.clock = Date.parse('2026-01-01T00:00:00Z')
    this.add('My Drive', null, { id: 'drive-root', mimeType: folderType })
  }
  add(name, parent, { data, mimeType, ...rest } = {}) {
    const file = {
      id: randomUUID(),
      name,
      mimeType: mimeType || (data ? 'application/pdf' : folderType),
      createdTime: new Date((this.clock += 1000)).toISOString(),
      parents: parent ? [parent] : undefined,
      trashed: false,
      data: data && new Uint8Array(data),
      ...rest,
    }
    this.files.set(file.id, file)
    return file
  }
  path(path) {
    let at = 'drive-root'
    for (const name of path.split('/')) at = this.inside(at).find((f) => f.name === name)?.id
    return this.files.get(at)
  }
  inside(id) {
    return [...this.files.values()].filter((f) => f.parents?.includes(id) && !this.binned(f))
  }
  binned(file) {
    return !!file && (file.trashed || file.parents?.some((id) => this.binned(this.files.get(id))))
  }
  resource(file) {
    const { data, ...info } = file
    const size = data && { md5Checksum: md5(data), size: String(data.length) }
    return { kind: 'drive#file', ...info, ...size, trashed: this.binned(file) }
  }
  // The consent page. Returns the address that the browser goes to.
  consent(url, { error, client = this.clientId } = {}) {
    const query = new URL(url).searchParams
    const back = new URL(query.get('redirect_uri'))
    back.searchParams.set('state', query.get('state'))
    if (query.get('client_id') !== client) throw Error('Unknown client')
    if (query.get('response_type') !== 'code' || query.get('code_challenge_method') !== 'S256')
      throw Error('Unexpected sign-in request')
    if (error) back.searchParams.set('error', error)
    else {
      const code = '4/' + randomUUID()
      this.codes.set(code, Object.fromEntries(query))
      back.searchParams.set('code', code)
      back.searchParams.set('scope', this.scope ?? query.get('scope'))
    }
    return String(back)
  }
  token(form) {
    const refuse = (status, error, error_description) => [status, { error, error_description }]
    if (form.client_id !== this.clientId) return refuse(401, 'invalid_client', 'Not found.')
    if (!form.client_secret) return refuse(400, 'invalid_request', 'client_secret is missing.')
    if (form.client_secret !== this.secret) return refuse(401, 'invalid_client', 'Unauthorized')
    const reply = { token_type: 'Bearer', expires_in: this.lifetime, access_token: 'ya29.' + randomUUID() }
    if (form.grant_type === 'refresh_token') {
      if (!this.refresh.has(form.refresh_token)) return refuse(400, 'invalid_grant', 'Token expired.')
    } else {
      const asked = this.codes.get(form.code)
      this.codes.delete(form.code)
      const hash = createHash('sha256')
        .update(form.code_verifier || '')
        .digest('base64url')
      if (!asked || hash !== asked.code_challenge || form.redirect_uri !== asked.redirect_uri)
        return refuse(400, 'invalid_grant', 'Bad Request')
      reply.scope = this.scope ?? asked.scope
      if (asked.access_type === 'offline' && asked.prompt.includes('consent')) {
        reply.refresh_token = '1//' + randomUUID()
        this.refresh.add(reply.refresh_token)
      }
    }
    this.access.add(reply.access_token)
    return [200, reply]
  }
  matches(file, query) {
    // Only the forms that Folio uses. Anything else is a mistake.
    const terms = query.match(/\((?:'(?:\\.|[^'\\])*'|[^()'])*\)|(?:'(?:\\.|[^'\\])*'|(?! and )[^'])+/g)
    const plain = (quoted) => quoted.slice(1, -1).replace(/\\(.)/g, '$1')
    return terms.every((term) => {
      term = term.trim().replace(/^and /, '')
      if (term === 'trashed = false') return !this.binned(file)
      const [, field, value] = /^(name|mimeType) = ('.*')$/.exec(term) || []
      if (field) return file[field] === plain(value)
      const ids = term.slice(1, -1).split(' or ')
      return ids.some((part) => {
        const [, id] = /^('.*') in parents$/.exec(part) || []
        if (!id) throw Error('Unexpected search ' + query)
        const parent = this.find(plain(id))
        return file.parents?.includes(parent.id)
      })
    })
  }
  find(id) {
    const file = this.files.get(id === 'root' ? 'drive-root' : id)
    if (!file) throw Object.assign(Error('File not found: ' + id), { status: 404, reason: 'notFound' })
    return file
  }
  // Answers like fetch: [status, body, headers].
  handle({ method, url, headers, data = new Uint8Array() }) {
    const { hostname, pathname, searchParams: query } = new URL(url)
    if (hostname === 'oauth2.googleapis.com')
      return this.token(Object.fromEntries(new URLSearchParams(text(data))))
    const refuse = (code, reason, message = reason) => [
      code,
      { error: { code, message, errors: [{ domain: 'global', reason, message }] } },
    ]
    const session = this.sessions.get(query.get('upload_id'))
    this.log.push(method + ' ' + pathname.replace(/^\/(upload\/)?drive\/v3\//, '$1') + (query.get('q') || ''))
    if (!session) {
      if (!this.access.has(headers.authorization?.replace('Bearer ', '')))
        return refuse(401, 'authError', 'Invalid Credentials')
      if (!this.enabled) return refuse(403, 'accessNotConfigured')
    }
    const failure = this.failures.findIndex((f) => f.test(method, pathname))
    if (failure >= 0) {
      const [{ status, reason }] = this.failures.splice(failure, 1)
      return refuse(status, reason)
    }
    try {
      return [200, ...[this.drive(method, pathname, query, headers, data, session)].flat()]
    } catch (e) {
      if (!e.status) throw e
      return refuse(e.status, e.reason, e.message)
    }
  }
  drive(method, pathname, query, headers, data, session) {
    const upload = pathname.startsWith('/upload/')
    const [, , id] = pathname.replace(/^(\/upload)?\/drive\//, '').split('/')
    const type = query.get('uploadType')
    const create = ({ name, parents = ['root'], mimeType }, content) =>
      this.resource(this.add(name, this.find(parents[0]).id, { mimeType, data: content }))
    if (session) return create(session, data)
    if (pathname.endsWith('/about'))
      return { user: { emailAddress: 'reader@example.com', displayName: 'Reader', permissionId: '77' } }
    if (method === 'GET' && !id) {
      const found = [...this.files.values()]
        .reverse()
        .filter((f) => f.parents && this.matches(f, query.get('q')))
      const at = Number(query.get('pageToken') || 0),
        size = Math.min(this.pageSize, Number(query.get('pageSize') || 100))
      const next = at + size < found.length ? { nextPageToken: String(at + size) } : {}
      return { files: found.slice(at, at + size).map((f) => this.resource(f)), ...next }
    }
    if (method === 'GET') {
      const file = this.find(id)
      return query.get('alt') === 'media' ? [file.data] : this.resource(file)
    }
    if (method === 'POST' && !upload) return create(JSON.parse(text(data)))
    if (method === 'POST' && type === 'resumable') {
      const key = randomUUID()
      this.sessions.set(key, JSON.parse(text(data)))
      const where = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id='
      return [{}, { Location: where + key }]
    }
    if (method === 'POST' && type === 'multipart') {
      if (data.length > 5300000) throw Object.assign(Error('Too large'), { status: 413 })
      const mark = Buffer.from('--' + /boundary=(.+)$/.exec(headers['content-type'])[1])
      const all = Buffer.from(data)
      const parts = []
      for (let at = 0; ; ) {
        const start = all.indexOf(mark, at) + mark.length + 2
        const end = all.indexOf(mark, start)
        if (end < 0) break
        const part = all.subarray(start, end - 2)
        parts.push(part.subarray(part.indexOf('\r\n\r\n') + 4))
        at = end
      }
      return create(JSON.parse(text(parts[0])), parts[1])
    }
    if (method === 'PATCH') {
      const file = this.find(id)
      if (upload) file.data = new Uint8Array(data)
      else {
        const { name } = JSON.parse(text(data))
        if (name) file.name = name
        if (query.get('addParents')) {
          if (query.get('removeParents') !== file.parents.join(',')) throw Error('Two parents')
          file.parents = [this.find(query.get('addParents')).id]
        }
      }
      return this.resource(file)
    }
    throw Error('Unexpected request ' + method + ' ' + pathname)
  }
  // Use in place of the global fetch in Node.
  fetch = async (url, options = {}) => {
    const request = new Request(url, { ...options, ...(options.body && { duplex: 'half' }) })
    if (this.offline) throw TypeError('Failed to fetch')
    const [status, body, headers] = this.handle({
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(request.headers),
      data: new Uint8Array(await request.arrayBuffer()),
    })
    const raw = body instanceof Uint8Array
    return new Response(raw ? body : JSON.stringify(body), { status, headers })
  }
}

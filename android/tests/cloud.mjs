// Google Drive and OneDrive with imitated servers. The sign-in goes through the real browser of the
// phone. Nothing reaches Google or Microsoft, see browser.js.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { FakeGoogle } from '../../iphone/tests/google-fake.js'
import { command, prepare, restore, tab } from './browser.js'
import { activity, app, errors, front, inFront, open, paper, picture, press, publish, shell, test, touch, until, wait, write } from './phone.js'

const data = readFileSync(paper)
const key = createHash('sha256').update(data).digest('hex')
const cors = { 'Access-Control-Allow-Origin': '*' }
const allowed = {
  ...cors,
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT',
  'Access-Control-Allow-Headers':
    'authorization,content-type,if-match,x-upload-content-type,x-upload-content-length',
  'Access-Control-Expose-Headers': 'Location',
}

// The answer of the service goes to the address where Folio waits. The browser may return to Folio by
// itself, otherwise the reader taps the link.
async function answer(shown, back) {
  await command(shown, 'Page.navigate', { url: back })
  await until(() => inFront(), 5000).catch(async () => {
    picture('signed-in')
    await touch('Go back to Folio')
    await until(() => inFront())
  })
}
// The body of a request with a Blob is not visible to Playwright in an older WebView.
const readable = () => {
  const real = window.fetch
  window.fetch = async (url, options) => {
    if (options?.body instanceof Blob) options = { ...options, body: await options.body.arrayBuffer() }
    return real(url, options)
  }
}
const waiting = () => shell(`dumpsys activity services ${app} | grep -c "ServiceRecord.* ${app}/.*Waiting" || true`) !== '0'
const helpers = ({ page, click }) => ({
  item: (text) => page.locator('.libraryitem').filter({ hasText: text }),
  read: (name) => page.evaluate((name) => JSON.parse(localStorage['folio:' + name] || 'null'), name),
  library: async () => {
    await click('Menu')
    await click('My library')
  },
})

await test('google', 'Google Drive', async () => {
  prepare()
  const google = new FakeGoogle()
  const root = google.add('Folio', 'drive-root').id
  google.add('Research.pdf', google.add('Vision', root).id, { data })
  const serve = (page) =>
    page.route(/^https:\/\/(www|oauth2)\.googleapis\.com\//, async (route) => {
      const request = route.request()
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: allowed })
      try {
        const [status, body, headers] = google.handle({
          method: request.method(),
          url: request.url(),
          headers: request.headers(),
          data: new Uint8Array(request.postDataBuffer() || []),
        })
        const raw = body instanceof Uint8Array
        const content = raw ? { body: Buffer.from(body) } : { json: body }
        await route.fulfill({ status, headers: { ...allowed, ...headers }, ...content })
      } catch (e) {
        errors.push(e.message)
        await route.abort()
      }
    })
  let phone = await open({ fresh: true })
  await phone.page.addInitScript(readable)
  await phone.page.reload()
  await serve(phone.page)
  let { page, click } = phone
  let { item, read, library } = helpers(phone)
  const shown = 'https://accounts.google.com/'
  const back = 'http://127.0.0.1:'
  await library()
  await click('Google Drive')
  await page.getByLabel('Client ID').fill(google.clientId)
  await page.getByLabel('Client secret').fill(google.secret)
  await click('Sign in with Google')
  let sheet = await tab(shown)
  assert.ok(new URL(sheet.url).searchParams.get('redirect_uri').startsWith(back))
  assert.ok(waiting())
  // The reader says no and tries again.
  await answer(sheet, google.consent(sheet.url, { error: 'access_denied' }))
  await page.getByRole('alert').filter({ hasText: 'Google sign-in was cancelled.' }).waitFor()
  assert.ok(!waiting())
  await click('Sign in with Google')
  sheet = await tab(shown, sheet)
  const reply = google.consent(sheet.url)
  // Another app cannot answer in the place of Google.
  const port = new URL(reply).port
  const guess = `printf 'GET /auth.html?state=guess&code=1 HTTP/1.1\\r\\n\\r\\n' | nc -w 2 127.0.0.1 ${port}`
  assert.match(shell(guess), /^HTTP\/1\.1 404/)
  await answer(sheet, reply)
  await item('Research').waitFor()
  assert.ok(!waiting())
  assert.equal(shell(`nc -w 2 127.0.0.1 ${port} < /dev/null 2>&1 || echo closed`).split('\n').at(-1), 'closed')
  assert.ok(!JSON.stringify(await read('drive')).includes(google.secret))
  assert.equal(await read('google-request'), null)
  await wait(800)
  picture('google')
  // Folders and names
  await click('New folder')
  await page.locator('.bookEdit input').fill('New topic')
  await click('Create folder')
  await page.locator('.branch').filter({ hasText: 'New topic' }).waitFor()
  await page.locator('.branch.all button').click()
  await click('Edit paper Research.pdf')
  await write(page.locator('.bookEdit input'), 'Patterns')
  await page.locator('.bookEdit select').selectOption('New topic')
  await click('Save')
  await item('Patterns').waitFor()
  assert.ok(google.path('Folio/New topic/Patterns.pdf'))
  // A highlight on the phone, and what a computer makes of it
  await item('Patterns').locator('button').first().click()
  await page.locator('.bookDialog').waitFor({ state: 'detached' })
  await click('Highlighter')
  await click('green highlight')
  await page.locator('article .body').first().click({ position: { x: 35, y: 12 } })
  await page.locator('article .green').first().waitFor()
  await click('Done highlighting')
  const records = () => google.inside(google.path('Folio/_Folio/Reading/' + key)?.id || 'none')
  const own = await until(() => records().find((file) => Buffer.from(file.data).includes('green')))
  const record = JSON.parse(Buffer.from(own.data))
  for (const mark of record.marks) Object.assign(mark, { color: 'pink', at: mark.at + 60000 })
  google.add('pc.json', own.parents[0], {
    data: Buffer.from(JSON.stringify(record)),
    mimeType: 'application/json',
  })
  press('HOME')
  await until(() => page.evaluate(() => document.hidden))
  shell(`am start -n ${app}/${activity}`)
  await page.locator('article .pink').first().waitFor({ timeout: 5000 })
  // An upload from the phone gets the title of the paper.
  const title = await page.locator('h1').innerText()
  await publish('Copy.pdf')
  await library()
  await page.locator('.branch').filter({ hasText: 'Vision' }).locator('button').first().click()
  await click('Upload PDF')
  await until(() => /documentsui/.test(front()))
  await touch('text="Copy.pdf"')
  await until(() => google.inside(google.path('Folio/Vision').id).some((file) => file.name === title + '.pdf'))
  // After a restart the paper is there and the sign-in still works.
  phone = await open()
  ;({ page, click } = phone)
  ;({ item, read, library } = helpers(phone))
  await serve(page)
  await page.locator('article .pink').first().waitFor()
  google.access.clear()
  await library()
  await page.locator('.branch').filter({ hasText: 'New topic' }).locator('button').first().click()
  await item('Patterns').waitFor()
  await page.getByText('Checked').waitFor()
  await click('Google Drive settings')
  await click('Disconnect and keep files in Google Drive')
  assert.equal(await read('google'), null)
}, { after: restore })

// As much of Microsoft Graph as Folio needs, and its sign-in
class FakeMicrosoft {
  items = new Map([['root', { id: 'root', folder: {} }]])
  forms = []
  add(name, parent, content) {
    const item = { id: 'i' + this.items.size, name, parent, ...(content ? { file: {}, size: content.length, content } : { folder: {} }) }
    this.items.set(item.id, item)
    return item
  }
  inside(id) {
    return [...this.items.values()].filter((item) => item.parent === id)
  }
  find(id, path = '') {
    for (const name of path.split('/').filter(Boolean)) id = this.inside(id).find((item) => item.name === name)?.id
    return this.items.get(id)
  }
  show({ content, parent, ...item }) {
    return { ...item, eTag: 'e' + content?.length, '@microsoft.graph.downloadUrl': 'https://example.invalid/' + item.id }
  }
  token(form) {
    this.forms.push(form)
    if (this.withdrawn) return { error: 'invalid_grant', error_description: 'AADSTS700082: The refresh token has expired.' }
    const claims = { oid: 'o', tid: 't', preferred_username: 'reader@example.com' }
    const id = Buffer.from(JSON.stringify(claims)).toString('base64url')
    this.access = 'access-' + this.forms.length
    return { access_token: this.access, refresh_token: 'refresh-' + this.forms.length, expires_in: 3600, id_token: 'x.' + id + '.x' }
  }
  // The status and the answer
  handle(method, address, headers, body) {
    if (headers.authorization !== 'Bearer ' + this.access) return [401, {}]
    const path = decodeURIComponent(new URL(address).pathname).replace('/v1.0/me/drive/', '')
    if (path === 'root') return [200, this.items.get('root')]
    const [, id, , inside = '', , action] = path.match(/^items\/([^/:]+)(:\/(.*?))?(:?\/(children|content))?$/) || []
    const at = this.find(id, inside)
    if (method === 'PUT') {
      const names = inside.split('/')
      const old = at || this.add(names.pop(), this.find(id, names.join('/')).id, body)
      return [200, this.show(Object.assign(old, { content: body, size: body.length }))]
    }
    if (!at) return [404, {}]
    if (method === 'POST') return [201, this.show(this.add(JSON.parse(body).name, at.id))]
    return [200, action === 'children' ? { value: this.inside(at.id).map(this.show) } : this.show(at)]
  }
}
await test('microsoft', 'OneDrive', async () => {
  prepare()
  const microsoft = new FakeMicrosoft()
  const vision = microsoft.add('Vision', microsoft.add('Folio', 'root').id)
  microsoft.add('Research.pdf', vision.id, data)
  const phone = await open({ fresh: true })
  const { page, click } = phone
  const { item, read, library } = helpers(phone)
  await page.addInitScript(readable)
  // Java asks Microsoft for the tokens. Here the test answers.
  await page.exposeFunction('microsoft', (form) => microsoft.token(Object.fromEntries(new URLSearchParams(form))))
  await page.addInitScript(() => {
    let java
    Object.defineProperty(window, 'folioNative', {
      get: () => java,
      set(real) {
        const ask = (number, what, value) => {
          if (what !== 'microsoft') return real.ask(number, what, value)
          window.microsoft(JSON.parse(value)).then((answer) => window.folioAnswer(number, answer, null))
        }
        const get = (_, name) => (name === 'ask' ? ask : (...values) => real[name](...values))
        java = new Proxy({}, { get })
      },
    })
  })
  await page.reload()
  await page.route('https://example.invalid/**', (route) => {
    assert.equal(route.request().headers().authorization, undefined)
    const { content } = microsoft.items.get(route.request().url().split('/').at(-1))
    return route.fulfill({ headers: cors, body: Buffer.from(content) })
  })
  await page.route('https://graph.microsoft.com/**', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: allowed })
    try {
      const [status, json] = microsoft.handle(request.method(), request.url(), request.headers(), request.postDataBuffer())
      await route.fulfill({ status, json, headers: allowed })
    } catch (e) {
      errors.push(e.message)
      await route.abort()
    }
  })
  const shown = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?'
  await library()
  await click('Google Drive')
  await click('OneDrive')
  await page.getByPlaceholder('Microsoft application ID').fill('01234567-0000-1111-2222-333333333333')
  // The reader comes back without signing in, the second time before a slow browser has shown anything.
  const unfinished = page.getByRole('alert').filter({ hasText: 'The sign-in was not finished.' })
  await click('Sign in with Microsoft')
  await tab(shown)
  press('BACK')
  // The browser can ignore the key while it is busy.
  await until(() => inFront(), 3000).catch(() => press('BACK'))
  await unfinished.waitFor()
  await until(() => !waiting())
  shell('su 0 kill -STOP $(pidof com.android.chrome)')
  await click('Sign in with Microsoft')
  await unfinished.waitFor({ state: 'detached' })
  await until(() => front().startsWith('com.android.chrome'))
  shell(`am start -a android.intent.action.VIEW -d ${app}://back`)
  await unfinished.waitFor()
  shell('am force-stop com.android.chrome')
  await click('Sign in with Microsoft')
  const sheet = await tab(shown)
  const asked = new URL(sheet.url).searchParams
  assert.match(asked.get('redirect_uri'), /^http:\/\/localhost:\d+$/)
  await answer(sheet, asked.get('redirect_uri') + '/?code=c&state=' + asked.get('state'))
  await page.locator('.branch').filter({ hasText: 'Vision' }).waitFor()
  const [form] = microsoft.forms
  assert.equal(createHash('sha256').update(form.code_verifier).digest('base64url'), asked.get('code_challenge'))
  assert.equal(form.redirect_uri, asked.get('redirect_uri'))
  assert.equal(form.client_secret, undefined)
  assert.ok(!waiting())
  await wait(800)
  picture('onedrive')
  // A highlight goes to OneDrive.
  await item('Research').locator('button').first().click()
  await page.locator('.bookDialog').waitFor({ state: 'detached' })
  await click('Highlighter')
  await click('green highlight')
  await page.locator('article .body').first().click({ position: { x: 35, y: 12 } })
  await click('Done highlighting')
  const records = () => microsoft.inside(microsoft.find('root', 'Folio/_Folio/Reading/' + key)?.id || 'none')
  await until(() => records().find((file) => file.content.includes('green')))
  // An old token is renewed. Without one Folio asks for a new sign-in.
  const age = () =>
    page.evaluate(() => {
      const saved = JSON.parse(localStorage['folio:microsoft'])
      localStorage['folio:microsoft'] = JSON.stringify({ ...saved, expires: 0 })
    })
  await age()
  await library()
  await page.getByText('Checked').waitFor()
  assert.equal(microsoft.forms.at(-1).refresh_token, 'refresh-1')
  assert.equal((await read('microsoft')).refresh, 'refresh-2')
  await click('Close')
  microsoft.withdrawn = true
  await age()
  await library()
  await page.getByRole('alert').filter({ hasText: 'Reconnect OneDrive to resume syncing.' }).waitFor()
  await item('Research').waitFor()
}, { after: restore })
process.exit()

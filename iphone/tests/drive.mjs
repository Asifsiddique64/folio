// Run with a temporary local Graph implementation. No Microsoft sign-in or cloud data required.
import { webkit, chromium, devices } from 'playwright'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileName } from '../src/titles.js'
const data = await readFile(process.env.TEST_PDF)
const key = createHash('sha256').update(data).digest('hex')
const record = {
  version: 1,
  progress: { index: 2, page: 1, anchor: 0, at: 100 },
  marks: [{ id: 8, start: 0, end: 51, color: 'pink', at: 100 }],
}
const browser = process.env.WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT })
  : await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({
  ...devices['iPhone 13'],
  deviceScaleFactor: 1,
  serviceWorkers: 'block',
})
const p = await ctx.newPage()
const origin = process.env.URL || 'http://127.0.0.1:4437/'
const click = (name) => p.getByRole('button', { name, exact: true }).click()
const errors = []
const records = []
const files = [
  { id: 'root', folder: {}, name: 'Folio' },
  { id: 'dir', folder: {}, name: 'Vision' },
]
const paper = { id: 'paper', file: {}, name: 'Research.pdf', eTag: '1', size: data.length }
const uploads = []
const err = (e) => {
  console.log(e.message)
  errors.push(e.message)
}
p.on('pageerror', err)
p.setDefaultTimeout(10000)
await p.route('**/assets/dist-*.js', (route) =>
  route.fulfill({
    contentType: 'application/javascript',
    body: "export class PublicClientApplication {async initialize(){} async loginPopup(){return{account:this.getAccount()}} getAccount(){return {homeAccountId:'test',username:'reader'}} async acquireTokenSilent(){return {accessToken:'fixture'}}async clearCache(){}}",
  }),
)
await p.route('https://example.invalid/**', (route) => {
  assert.equal(route.request().headers().authorization, undefined)
  return route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: route.request().url().endsWith('pdf') ? data : Buffer.from(JSON.stringify(record)),
  })
})
await p.route('https://graph.microsoft.com/**', async (route) => {
  const req = route.request()
  const path = decodeURIComponent(new URL(req.url()).pathname).split('/v1.0/me/drive/').at(-1)
  const json = (body) => route.fulfill({ json: body, headers: { 'Access-Control-Allow-Origin': '*' } })
  try {
    if (req.method() === 'OPTIONS')
      return route.fulfill({
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT',
          'Access-Control-Allow-Headers': 'authorization,content-type,if-match',
        },
      })
    assert.equal(req.headers().authorization, 'Bearer fixture')
    if (path === 'root') return json({ id: 'drive', folder: {} })
    if (path === 'items/drive:/Folio') return json(files[0])
    if (path === 'items/root/children') {
      if (req.method() === 'POST') {
        const folder = { ...req.postDataJSON(), id: 'added' }
        files.push(folder)
        return json(folder)
      }
      return json({ value: files.slice(1) })
    }
    if (path === 'items/added/children') return json({ value: uploads })
    if (path === 'items/dir/children') return json({ value: [paper] })
    if (path === 'items/root:/Vision') return json(files[1])
    if (path === 'items/root:/New topic') return json(files.at(-1))
    if (path.startsWith('items/root:/New topic/') && path.endsWith('.pdf:/content')) {
      assert.equal(req.method(), 'PUT')
      uploads.push({ ...paper, id: 'upload', name: path.split('/').at(-2).slice(0, -1) })
      return json(uploads[0])
    }
    if (path === 'items/paper' || path === 'items/upload')
      return json({ '@microsoft.graph.downloadUrl': 'https://example.invalid/test.pdf' })
    if (path === 'items/root:/_Folio/Reading/' + key) return json({ id: 'marks', folder: {} })
    if (path === 'items/marks/children')
      return json({ value: [{ id: 'pc', name: 'desktop.json', file: {}, size: 123 }] })
    if (path === 'items/pc')
      return json({ '@microsoft.graph.downloadUrl': 'https://example.invalid/record' })
    if (path.startsWith('items/marks:/') && path.endsWith('.json:/content')) {
      assert.equal(req.method(), 'PUT')
      records.push(req.postDataJSON())
      return json({ id: 'saved' })
    }
    throw Error('Unexpected URL ' + path)
  } catch (e) {
    err(e)
    return route.abort()
  }
})
try {
  await p.goto(origin)
  await click('Menu')
  await click('My library')
  await click('Google Drive')
  await click('OneDrive')
  await p.getByPlaceholder('Microsoft application ID').fill('01234567-0000-1111-2222-333333333333')
  await click('Sign in with Microsoft')
  await p.locator('.libraryitem').filter({ hasText: 'Research' }).waitFor()
  await click('New folder')
  await p.locator('.bookEdit input').fill('New topic')
  await click('Create folder')
  await p.locator('.branch').filter({ hasText: 'New topic' }).waitFor()
  await p.locator('.branch').filter({ hasText: 'Vision' }).locator('button').first().click()
  await p.locator('.libraryitem button').filter({ hasText: 'Research' }).click()
  await p.locator('article .pink').first().waitFor()
  assert.match(await p.locator('article .pink').first().innerText(), /Deeper neural networks/)
  await click('Next sentence')
  await p.locator('article .pink').first().click()
  await click('Remove')
  await p.waitForTimeout(2100)
  const last = records.at(-1)
  assert.equal(last.marks[0].color, null)
  assert.equal(last.progress.index, 3)
  // An upload gets the title of the paper. A PDF that is in the folder already is used instead.
  const upload = async (folder) => {
    await click('Menu')
    await click('My library')
    await p.locator('.branch').filter({ hasText: folder }).locator('button').first().click()
    const picker = p.waitForEvent('filechooser')
    await click('Upload PDF')
    await (await picker).setFiles({ name: 'Copy.pdf', mimeType: 'application/pdf', buffer: data })
    await p.locator('.bookDialog').waitFor({ state: 'detached' })
    await p.locator('.loading').waitFor({ state: 'detached' })
  }
  await upload('Vision')
  assert.equal(uploads.length, 0)
  for (let i = 0; i < 2; i++) await upload('New topic')
  const title = fileName(await p.locator('h1').innerText())
  assert.deepEqual(
    uploads.map((f) => f.name),
    [title],
  )
  assert.deepEqual(errors, [])
  await ctx.setOffline(true)
  await p.evaluate(() => window.dispatchEvent(new Event('offline')))
  console.log(
    'Simulated Graph sign-in, folder creation, PDF download, Windows highlights, deletion, progress and upload with the title passed.',
  )
} catch (e) {
  console.error((await p.locator('body').innerText()).slice(-420))
  throw e
} finally {
  await browser.close()
}

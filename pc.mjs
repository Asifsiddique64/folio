// Runs the common steps for all apps. Start it with Node from this folder.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, copyFileSync, readdirSync } from 'node:fs'
import { join, basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const win = join(root, 'windows')
const web = join(root, 'iphone')
const desktop = join(win, 'desktop')
const android = join(root, 'android')
const node = process.execPath
const [major, minor] = process.versions.node.split('.').map(Number)
const env = { ...process.env, ONNXRUNTIME_NODE_INSTALL: 'skip' }
delete env.ELECTRON_RUN_AS_NODE
const action = process.argv[2]

function run(cwd, file, args) {
  console.log('\n[' + basename(cwd) + '] ' + basename(file) + ' ' + args.join(' '))
  const result = spawnSync(file, args, { cwd, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('Command stopped. See the message above.')
}
function npm(cwd, ...args) {
  // npm is a batch file on Windows. All arguments passed here are constants.
  if (process.platform === 'win32') run(cwd, 'cmd.exe', ['/d', '/c', 'npm.cmd', ...args])
  else run(cwd, 'npm', args)
}
async function digest(path) {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(path)) h.update(chunk)
  return h.digest('hex')
}
async function copyModels() {
  // Voice files that are already on this computer can be put in models/ to save the download.
  if (!existsSync(join(root, 'models'))) {
    console.log('The build scripts will download missing voice files on first use.')
    return
  }
  const { files } = JSON.parse(readFileSync(join(desktop, 'models.json'), 'utf8'))
  files['voice.onnx'] = '6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22'
  for (const [remote, hash] of Object.entries(files)) {
    const file = basename(remote)
    const source = join(root, 'models', file)
    if (await digest(source) !== hash) throw Error('Damaged model file: ' + file)
    for (const folder of [win, web]) {
      if (folder === web && !(file.endsWith('.bin') || file === 'voice.onnx')) continue
      const cache = join(folder, '.cache')
      mkdirSync(cache, { recursive: true })
      const dest = join(cache, file)
      if (!existsSync(dest)) copyFileSync(source, dest)
      if (await digest(dest) !== hash) throw Error('Check your existing voice file at ' + dest)
    }
  }
  console.log('Verified both projects’ local voice assets.')
}
function buildDesktop() {
  npm(win, 'run', 'build:desktop')
  run(win, node, ['desktop/verify.cjs', 'desktop/reader'])
}
function gradle(task) {
  for (const name of ['JAVA_HOME', 'ANDROID_HOME'])
    if (!existsSync(env[name] || '')) throw Error('Set ' + name + ', see docs/DEVELOPMENT.md.')
  // The page and the voices are those of the iPhone app.
  run(web, node, ['scripts/assets.mjs'])
  run(web, node, ['node_modules/vite/bin/vite.js', 'build', '--config', '../android/web/vite.config.mjs'])
  run(android, node, ['scripts/assets.mjs'])
  if (process.platform === 'win32') run(android, 'cmd.exe', ['/d', '/c', '.\\gradlew.bat', task])
  else run(android, 'sh', ['gradlew', task])
}
function launch() {
  const profile = join(root, '.dev-data', 'desktop')
  mkdirSync(profile, { recursive: true })
  const electron = createRequire(join(desktop, 'package.json'))('electron')
  console.log('Using a separate development profile in ' + profile)
  run(desktop, electron, ['.', '--user-data-dir=' + profile])
}
function unit(cwd) {
  const files = readdirSync(join(cwd, 'tests')).filter(f => f.endsWith('.test.js'))
  if (!files.length) throw Error('No unit tests found')
  run(cwd, node, ['--test', ...files.map(f => 'tests/' + f)])
}
async function main() {
  if (major < 22 || (major === 22 && minor < 13)) throw Error('Use Node.js 22.13 or newer.')
  switch (action) {
    case 'setup':
      await copyModels()
      for (const dir of [win, desktop, web])
        npm(dir, 'ci', '--include=dev', '--include=optional', '--no-fund', '--no-audit')
      console.log('Ready. Run node pc.mjs test next.')
      break
    case 'test':
      unit(win)
      unit(web)
      buildDesktop()
      npm(web, 'run', 'build')
      console.log('Unit tests and both builds passed.')
      break
    case 'desktop':
      buildDesktop()
      launch()
      break
    case 'web': npm(web, 'run', 'dev', '--', '--host', '127.0.0.1', '--port', '5173', '--strictPort'); break
    case 'build-web': npm(web, 'run', 'build'); break
    case 'preview': npm(web, 'run', 'preview', '--', '--host', '127.0.0.1', '--port', '4437', '--strictPort'); break
    case 'package':
      npm(win, 'run', 'windows')
      run(win, node, ['desktop/verify.cjs', 'release/win-unpacked/resources/app.asar', 'win32'])
      break
    case 'package-ubuntu':
      npm(win, 'run', 'ubuntu')
      run(win, node, ['desktop/verify.cjs', 'release/linux-unpacked/resources/app.asar', 'linux'])
      break
    case 'android': gradle('installDebug'); break
    case 'package-android':
      gradle('assembleRelease')
      run(android, node, ['scripts/release.mjs'])
      break
    default:
      console.log('node pc.mjs setup | test | desktop | web | build-web | preview | package | package-ubuntu |\n  android | package-android')
      if (action) process.exitCode = 1
  }
}
main().catch(e => { console.error('\n' + e.message); process.exitCode = 1 })

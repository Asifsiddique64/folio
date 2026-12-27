const { app, BrowserWindow, Menu, protocol, session, ipcMain, dialog, shell } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const system = require('./system.cjs')

const home = 'folio://reader/'
const bundle = path.join(__dirname, 'reader')
const types = {
  '.html': 'text/html; charset=UTF-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
}
const policy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "form-action 'none'",
].join('; ')

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'folio',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
])

// Serve only packaged assets. No listening port, remote site or local file URL is needed.
async function serve(request) {
  const url = new URL(request.url)
  const name = decodeURIComponent(url.pathname).slice(1) || 'index.html'
  if (
    request.method !== 'GET' ||
    url.host !== 'reader' ||
    !/^[\w./-]+$/.test(name) ||
    name.split('/').some((p) => !p || p.startsWith('.'))
  ) {
    return new Response(null, { status: 403 })
  }
  try {
    const contents = await fs.readFile(path.join(bundle, name))
    return new Response(contents, {
      headers: {
        'Content-Type': types[path.extname(name)] || 'application/octet-stream',
        'Content-Security-Policy': policy,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return new Response(null, { status: 404 })
  }
}

let win, library
let ready = false
const pending = []
// Ubuntu knows PDFs by their content, and a terminal passes names in its current folder.
function fromArgs(args) {
  if (!system.ubuntu) return args.filter((file) => path.isAbsolute(file) && /\.pdf$/i.test(file))
  return args.filter((arg) => !arg.startsWith('-')).map((file) => path.resolve(file))
}
async function readFromExplorer(file) {
  if (!file) return null
  try {
    if (!(await fs.stat(file)).isFile()) throw new Error('Not a file')
    const { root, direct } = library.status()
    const rel = path.relative(root, file)
    const inside = !direct && !path.isAbsolute(rel) && !rel.startsWith('..' + path.sep)
    return {
      name: path.basename(file),
      bytes: inside ? null : await fs.readFile(file),
      path: inside ? rel.split(path.sep).join('/') : null,
    }
  } catch {
    if (win && !win.isDestroyed()) {
      dialog.showErrorBox(
        'Folio',
        'Unable to open this paper. Check that the file is available and readable.',
      )
    }
  }
  return null
}
async function openFromExplorer(files) {
  if (!ready) return pending.push(...files)
  for (const file of files) {
    const data = await readFromExplorer(file)
    if (data && !win.isDestroyed()) win.webContents.send('paper', data)
  }
}

async function start() {
  app.setAppUserModelId('app.folio.paperreader')
  protocol.handle('folio', serve)
  const allowed = (wc, permission) =>
    permission === 'fullscreen' && wc === win?.webContents && wc.getURL() === home
  session.defaultSession.setPermissionRequestHandler((wc, permission, answer) => answer(allowed(wc, permission)))
  session.defaultSession.setPermissionCheckHandler(allowed)
  Menu.setApplicationMenu(null)
  win = new BrowserWindow({
    title: 'Folio',
    width: 1320,
    height: 920,
    minWidth: 680,
    minHeight: 500,
    show: false,
    backgroundColor: '#FFFFFF',
    icon: path.join(bundle, 'icon-512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
      additionalArguments: system.ubuntu ? ['--ubuntu'] : [],
    },
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    // The only links are those to the Google setup.
    if (system.ubuntu && url.startsWith('https://console.cloud.google.com/')) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== home) event.preventDefault()
  })
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())
  win.once('ready-to-show', () => win.show())
  // Wayland does not draw a hidden window, so the page would never be ready.
  if (system.ubuntu) win.webContents.once('did-finish-load', () => win.show())
  require('./narrator.cjs').registerNarrator(win)
  library = await require('./library-ipc.cjs').registerLibrary(win)
  win.webContents.on('did-start-loading', () => {
    ready = false
  })
  ipcMain.handle('ready-for-paper', async (event) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return
    const papers = []
    while (pending.length) {
      const data = await readFromExplorer(pending.shift())
      if (data) papers.push(data)
    }
    ready = true
    return papers
  })
  win.loadURL(home).catch(() => {
    dialog.showErrorBox('Folio', 'Unable to load the reader. Please reinstall Folio.')
    app.quit()
  })
}

const own = app.isPackaged
  ? 0
  : process.argv.findIndex((arg) => path.resolve(arg) === path.resolve(app.getAppPath()))
const files = fromArgs(process.argv.slice(own + 1))
if (!app.requestSingleInstanceLock({ files })) {
  app.quit()
} else {
  pending.push(...files)
  app.on('second-instance', (_event, _args, _dir, { files = [] } = {}) => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
    openFromExplorer(files)
  })
  app.on('window-all-closed', () => app.quit())
  app
    .whenReady()
    .then(start)
    .catch(() => {
      dialog.showErrorBox('Folio', 'Could not open your library. Check access to your Folio profile.')
      app.quit()
    })
}

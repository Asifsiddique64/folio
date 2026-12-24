const { ipcMain, dialog, shell, app, clipboard, net } = require('electron')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { Library } = require('./library.cjs')
const system = require('./system.cjs')

// On Ubuntu any program can keep a folder in sync, and Folio cannot tell which one does.
const synced = 'the synced folder'

// Folders that the desktop apps of the cloud services keep on this PC.
async function cloudFolders(service) {
  if (service === 'OneDrive')
    return [
      process.env.OneDrive,
      process.env.OneDriveConsumer,
      process.env.OneDriveCommercial,
    ].filter(Boolean)
  // Google Drive has a disk of its own, normally G:, or mirrors My Drive in the user folder.
  const names = await fs.readdir(os.homedir()).catch(() => [])
  const places = [
    ...Array.from('GHIJKLMNOPQRSTUVWXYZCDEF', (letter) => letter + ':\\My Drive'),
    ...names
      .filter((name) => /^(?:My|Google) Drive(?: \(.+\))?$/i.test(name))
      .map((name) => path.join(os.homedir(), name)),
  ]
  const found = await Promise.all(
    places.map((place) =>
      Promise.race([
        fs.stat(place).then(
          (s) => s.isDirectory() && place,
          () => false,
        ),
        // A network drive without a connection can take very long to answer.
        new Promise((done) => setTimeout(done, 2000)),
      ]),
    ),
  )
  return found.filter(Boolean)
}
async function ask(win, service, options) {
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    title: 'Connect ' + service,
    cancelId: options.buttons.length - 1,
    noLink: true,
    ...options,
  })
  return response
}
// Copy a library with `work`. It gets a function that reports the progress and one that asks what to
// do when something could not be copied.
async function copying(win, service, before, closing, work) {
  const report = (done, total) => {
    if (closing()) throw Error('Copying was stopped. Connect again to continue.')
    win.setProgressBar(total ? done / total : -1)
    win.webContents.send('library-progress', done, total)
  }
  const proceed = async ({ papers, states }) => {
    const more = papers.length - 8
    const answer = await ask(win, service, {
      type: 'warning',
      message: 'Some files could not be copied.',
      detail: [
        ...papers.slice(0, 8),
        ...(more > 0 ? ['and ' + more + ' more PDFs'] : []),
        ...(states ? ['Highlights and progress of ' + states + ' papers'] : []),
        '',
        'They stay where they are' +
          (before.connected ? ' in ' + before.service : '') +
          '. You can continue without them, or make them available offline first and connect again.',
      ].join('\n'),
      buttons: ['Continue with ' + service, 'Cancel'],
      defaultId: 1,
    })
    return answer === 0
  }
  try {
    return await work(report, proceed)
  } finally {
    if (!closing()) report(0, 0)
  }
}
async function choose(win, library, service, closing) {
  const before = library.status()
  const drives = service === synced ? [] : await cloudFolders(service)
  if (service === 'Google Drive' && !drives.length) {
    const answer = await ask(win, service, {
      type: 'info',
      message: 'Google Drive for desktop was not found on this PC.',
      detail:
        'Folio uses the folder that this app from Google keeps in File Explorer. Install it, sign in ' +
        'and wait until My Drive appears there. Then connect Google Drive again.',
      buttons: ['Open download page', 'Choose a folder anyway', 'Cancel'],
      defaultId: 0,
    })
    if (answer === 0) await shell.openExternal('https://www.google.com/drive/download/')
    if (answer !== 1) return null
  }
  const pick = await dialog.showOpenDialog(win, {
    title:
      service === synced
        ? 'Choose a folder that another program keeps in sync'
        : 'Choose a folder inside your synced ' + service,
    defaultPath: drives[0] || app.getPath('home'),
    buttonLabel: 'Use this folder',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (pick.canceled || !pick.filePaths.length) return null
  const selected = pick.filePaths[0]
  const destination =
    path.basename(selected).toLowerCase() === 'folio' ? selected : path.join(selected, 'Folio')
  const known = drives.some((root) => {
    const rel = path.relative(root, selected)
    return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
  })
  const answer = await ask(win, service, {
    ...(!known && service !== synced && { type: 'warning' }),
    message: 'Use this folder for your Folio library?',
    detail: [
      destination,
      ...(service === synced
        ? ['Folio only reads and writes here. The program that syncs this folder must be running.']
        : known
          ? []
          : [`Folio could not verify this ${service} location. Check that ${service} syncs it.`]),
      'New PDFs, highlights and progress will be saved here. Anyone with access to this folder can ' +
        'see them. ' +
        (before.connected
          ? 'Copy library brings your PDFs, folders, highlights and progress along. Everything in ' +
            before.service +
            ' stays as it is.'
          : 'You can copy your existing local library or use the folder as it is.'),
    ].join('\n\n'),
    buttons: [before.connected ? 'Copy library' : 'Copy local library', 'Use folder only', 'Cancel'],
    defaultId: before.connected ? 0 : 1,
  })
  if (answer === 2) return null
  return copying(win, service, before, closing, (report, proceed) =>
    library.connect(selected, answer === 0, service, report, proceed),
  )
}
function openLibrary(win) {
  const profile = app.getPath('userData')
  if (!system.ubuntu) return new Library(profile)
  const { GoogleLibrary, limited } = require('./google.cjs')
  // The fetch of Node does not know the proxy settings of the computer.
  globalThis.fetch = limited((url, options) => net.fetch(url, options))
  return new GoogleLibrary(profile, {
    browse: (address) => shell.openExternal(address),
    tell: (text) => win.isDestroyed() || win.webContents.send('library-notice', text),
  })
}

async function registerLibrary(win) {
  const library = openLibrary(win)
  await library.init()
  let work = Promise.resolve()
  let closing = false
  const queue = (job) => {
    const task = work.then(job)
    work = task.catch(() => {})
    return task
  }
  // Signing in to Google Drive on Ubuntu. The library stays usable while the browser is open.
  const google = {
    form: async () => library.form(),
    cancel: async () => library.asking?.cancel(),
    link: async () => library.asking && clipboard.writeText(library.asking.address),
    'sign-in': async ({ copy, ...typed }) => {
      const config = await library.signIn(typed)
      if (!config || closing) return null
      win.focus()
      const service = 'Google Drive'
      return queue(() =>
        copying(win, service, library.status(), () => closing, (report, proceed) =>
          library.adopt(config, copy, report, proceed),
        ),
      )
    },
  }
  // Serialize file operations and wait for outstanding writes when the last window is closed.
  ipcMain.handle('library', (event, action, args = {}) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      !event.senderFrame.url.startsWith('folio://reader/')
    )
      throw Error('Only the reader can use the library.')
    const before = library.status()
    const perform = async () => {
      if (action === 'connect') {
        const service = system.ubuntu ? synced : args.service === 'OneDrive' ? 'OneDrive' : 'Google Drive'
        return choose(win, library, service, () => closing)
      }
      if (action === 'disconnect') {
        const { service, waiting } = library.status()
        const confirm = await dialog.showMessageBox(win, {
          type: 'question',
          title: 'Disconnect ' + service,
          message: 'Return to your local library?',
          detail:
            'Your files stay in ' +
            service +
            (system.ubuntu ? '. This computer' : '. This PC') +
            ' will return to its separate local library. New edits will no longer sync.' +
            (waiting
              ? '\n\nSome changes are not in Google Drive yet. They stay here until you connect ' +
                'the same folder again.'
              : ''),
          buttons: ['Disconnect', 'Cancel'],
          cancelId: 1,
          defaultId: 1,
          noLink: true,
        })
        if (confirm.response !== 0) return null
        await library.select(null)
        return library.status()
      }
      if (action === 'reveal' && before.direct) {
        await shell.openExternal('https://drive.google.com/drive/folders/' + library.drive.config.rootId)
        return true
      }
      if (action === 'reveal') {
        const error = await shell.openPath(await library.current(args.scope))
        if (error) throw Error('Could not open the folder.')
        return true
      }
      return library.run(action, args)
    }
    let task
    if (system.ubuntu && Object.hasOwn(google, action)) task = google[action](args)
    // Requests to Google Drive take time and do not depend on each other.
    else if (before.direct && !/connect$/.test(action)) task = perform()
    else task = queue(perform)
    const service = args.service || before.service
    const check = service ? ' Check ' + service + '.' : ''
    return task.then(
      (value) => ({ value }),
      (e) => ({
        error:
          e.code === 'EEXIST'
            ? 'That name is already in use.'
            : e.code === 'ENOENT'
              ? 'File or folder unavailable. Refresh the library.' + check
              : /^E/.test(e.code)
                ? 'Cannot access this library item. Check file permissions and available space.' + check
                : e.message,
      }),
    )
  })
  win.on('close', (event) => {
    if (closing) return
    event.preventDefault()
    closing = true
    work
      .then(() => library.close?.())
      .catch(() => {})
      .finally(() => {
        if (!win.isDestroyed()) win.destroy()
      })
  })
  return library
}
module.exports = { registerLibrary }

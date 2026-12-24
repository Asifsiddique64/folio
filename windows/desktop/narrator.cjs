const { ipcMain, utilityProcess } = require('electron')
const path = require('node:path')

function registerNarrator(win) {
  let service, active, queued
  const folder = path.extname(__dirname) === '.asar' ? path.dirname(__dirname) : __dirname
  function finish(result) {
    clearTimeout(active?.timer)
    active?.answer(result)
    active = null
    if (queued) {
      const item = queued
      queued = null
      run(item)
    }
  }
  function stop() {
    const child = service
    service = null
    child?.kill()
  }
  function run(item) {
    active = item
    try {
      if (!service) {
        const child = (service = utilityProcess.fork(path.join(folder, 'narration', 'engine.cjs'), [], {
          serviceName: 'Folio Narrator',
        }))
        child.on('message', (result) => {
          if (child === service) finish(result)
        })
        child.on('exit', () => {
          if (child !== service) return
          service = null
          finish({ error: 'The offline voice stopped.' })
        })
      }
      item.timer = setTimeout(() => {
        stop()
        finish({ error: 'The offline voice timed out.' })
      }, 90000)
      service.postMessage(item.request)
    } catch (e) {
      stop()
      finish({ error: e.message })
    }
  }
  ipcMain.handle('narrate', (event, request) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      !event.senderFrame.url.startsWith('folio://reader/')
    )
      throw Error('Unexpected caller.')
    if (
      !request ||
      typeof request.text !== 'string' ||
      request.text.length > 1800 ||
      !['ai', 'heart', 'michael'].includes(request.voice) ||
      !Number.isFinite(request.rate) ||
      request.rate < 0.7 ||
      request.rate > 2
    )
      return { error: 'Invalid speech request.' }
    return new Promise((answer) => {
      if (!active) return run({ answer, request })
      queued?.answer({ error: 'Replaced by a later request.' })
      queued = { answer, request }
    })
  })
  win.once('closed', () => {
    queued?.answer({ error: 'Closing' })
    queued = null
    stop()
    finish({ error: 'Closing' })
  })
}
module.exports = { registerNarrator }

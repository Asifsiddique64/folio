// The real browser of the emulated phone. It opens the sign-in and stands for another app with sound.
import { adb, front, shell, until } from './phone.js'

// Without its welcome, and with a proxy that does not exist. So nothing reaches the internet.
export function prepare() {
  shell('settings put global http_proxy 127.0.0.1:9')
  shell("echo 'chrome --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line")
  shell('am set-debug-app --persistent com.android.chrome')
  shell('pm clear com.android.chrome')
}
export const restore = () => shell('settings put global http_proxy :0; am clear-debug-app')

// Its tab with this address, once the reader sees it. The browser may still list the `last` one.
export async function tab(address, last) {
  await until(() => front().startsWith('com.android.chrome'))
  const port = adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote')
  return until(async () => {
    const answer = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null)
    for (const each of (await answer?.json()) || []) {
      if (!each.url.startsWith(address) || each.url === last?.url) continue
      // The address is there before the browser has tried to load it. Until then it is busy.
      const expression = "!document.hidden && location.href !== 'about:blank'"
      if ((await command(each, 'Runtime.evaluate', { expression }))?.result?.value) return each
    }
  })
}
// One command of the Chrome DevTools Protocol and its result. The tab may close at once.
export async function command({ webSocketDebuggerUrl }, method, params) {
  const socket = new WebSocket(webSocketDebuggerUrl)
  await new Promise((done, failed) => Object.assign(socket, { onopen: done, onerror: failed }))
  socket.send(JSON.stringify({ id: 1, method, params }))
  const answer = await new Promise((done) => Object.assign(socket, { onmessage: done, onclose: done }))
  socket.close()
  return answer.data && JSON.parse(answer.data).result
}

// Starts Folio for the desktop tests. FOLIO is the program of an installed Folio, for example
// /opt/Folio/folio on Ubuntu. Without it the tests use the source, silently and off the screen.
import { _electron } from 'playwright'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const { FOLIO: installed, DESKTOP_ENTRY } = process.env
export const entry = DESKTOP_ENTRY || 'desktop'
export const ubuntu = process.platform === 'linux'
export function command(profile, { args = [], folder = entry, hook = 'tests/quiet.cjs' } = {}) {
  const own = ['--user-data-dir=' + profile, ...args]
  if (installed) return [installed, own]
  const electron = createRequire(new URL('../desktop/package.json', import.meta.url))('electron')
  return [electron, ['-r', resolve(hook), resolve(folder), ...own]]
}
export const environment = (more) => {
  const { ELECTRON_RUN_AS_NODE, ...env } = { ...process.env, ...more }
  return env
}
export function launch(profile, { env, ...options } = {}) {
  const [executablePath, args] = command(profile, options)
  return _electron.launch({ executablePath, args, env: environment(env), chromiumSandbox: true })
}

// The Google Drive code of the iPhone app keeps its sign-in and the list of papers here. On a
// computer they are files in the profile that only their owner can read.
import fs from 'node:fs'
import { join } from 'node:path'

let home, device
export function use(folder, id) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
  home = folder
  device = id
}
const place = (key) => join(home, key.replace(/[^\w-]/g, '_') + '.json')
export function read(key, def) {
  try {
    return JSON.parse(fs.readFileSync(place(key), 'utf8')) ?? def
  } catch {
    return def
  }
}
export function save(key, value) {
  const file = place(key)
  try {
    if (value === null) fs.rmSync(file, { force: true })
    else {
      fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
      fs.renameSync(file + '.tmp', file)
    }
    return true
  } catch {
    return false
  }
}
// Every device writes its reading data to a file of its own in the shared library.
export const deviceId = () => device

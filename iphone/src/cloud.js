// The library connected on this device. Google Drive and OneDrive offer the same methods.
import { read, save } from './storage.js'
import * as google from './google.js'
import * as onedrive from './drive'

const isGoogle = (config) => config.provider === 'google'
export const cloudName = (config) => (!config || isGoogle(config) ? 'Google Drive' : 'OneDrive')
const drives = new Map()
export function openDrive(config) {
  const key = JSON.stringify(config)
  if (!drives.has(key))
    drives.set(key, isGoogle(config) ? new google.GoogleDrive(config) : new onedrive.Drive(config))
  return drives.get(key)
}
const forget = (config) => (isGoogle(config) ? google : onedrive).forget(config).catch(() => {})
// Use this library from now on and sign out of the other service.
export async function adopt(config) {
  const before = read('drive', null)
  if (!save('drive', config)) throw Error('Unable to save the connection on this device.')
  if (before && isGoogle(before) !== isGoogle(config)) await forget(before)
  return config
}
export async function disconnect() {
  const config = read('drive', null)
  save('drive', null)
  if (config) await forget(config)
}

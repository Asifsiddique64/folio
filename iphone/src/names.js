// Folder paths and names in a shared library. Names must also work on Windows.
export const join = (folder, name) => (folder ? folder + '/' + name : name)
export const parent = (dir) => dir.split('/').slice(0, -1).join('/')
export const leaf = (dir) => dir.split('/').at(-1)
export const same = (a, b) => a.normalize().toLowerCase() === b.normalize().toLowerCase()
export function checkName(name) {
  if (
    !name ||
    name.length > 180 ||
    /[\\/:*?"<>|\x00-\x1f]|[. ]$|^ |^_Folio$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)
  )
    throw Error('Choose a valid folder or file name without slashes or trailing dots.')
  return name
}
const equal = (a, b) => a.length === b.length && a.every((n, i) => n === b[i])
// Where a PDF goes in a folder with these items: its name, with a number if that is taken, and the
// same PDF if it is there already. A copy keeps its name unless it still has the one of the
// download, `was`.
export async function place(items, { name, was, blob }, download) {
  const copies = []
  for (const item of items) {
    if (!/\.pdf$/i.test(item.name) || Number(item.size) !== blob.size) continue
    const data = await download(item.id).catch(() => null)
    if (data && equal(new Uint8Array(data), new Uint8Array(await blob.arrayBuffer()))) copies.push(item)
  }
  const named = copies.find((item) => !was || !same(item.name, was))
  if (named) return { copy: named, name: named.name }
  const [copy] = copies
  const taken = (next) => items.some((item) => item !== copy && same(item.name, next))
  let next = name
  for (let i = 2; taken(next); i++) next = name.replace(/(?:\.pdf)?$/i, ' (' + i + ').pdf')
  return { copy, name: next }
}
// Lists and reading data saved on this device belong to one connected library. A connection
// without a provider was made by Folio 1.2 and is OneDrive.
export function scopeOf(config) {
  if (!config) return ''
  return (config.provider === 'google' ? 'google:' : 'drive:') + config.user + ':' + config.rootId
}

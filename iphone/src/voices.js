export const modelUrl =
  'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/onnx/model_uint8.onnx'
const sha = '6607a397d77b8514065420b7c1e7320117f7aabfdb45ce15f0050c5b0fe75aea'
const cacheName = 'speech-pack-' + sha.slice(0, 12)
export const styles = { sarah: 'af_sarah', heart: 'af_heart', michael: 'am_michael' }
const pack = () => caches.open(cacheName)
export async function available() {
  try {
    return !!(await (await pack()).match(modelUrl))
  } catch {
    return false
  }
}
export async function installVoicePack(progress) {
  const res = await fetch(modelUrl, { credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!res.ok) throw Error('Could not reach the voice download.')
  const stream = res.body.getReader(),
    bytes = new Uint8Array(177464632)
  let offset = 0
  for (;;) {
    const { done, value } = await stream.read()
    if (done) break
    bytes.set(value, offset)
    offset += value.length
    progress(Math.floor((offset / bytes.length) * 96))
  }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  if (hash !== sha) throw Error('The download was interrupted. Please try again.')
  const cache = await pack()
  await cache.put(modelUrl, new Response(bytes))
  progress(100)
}
export async function loadModel() {
  const hit = await (await pack()).match(modelUrl)
  if (!hit) throw Error('Download the US voice pack in Narrator settings.')
  return new Uint8Array(await hit.arrayBuffer())
}
export const removePack = () => caches.delete(cacheName)

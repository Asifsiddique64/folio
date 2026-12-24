// The US voices are downloaded on request. Java keeps the file and compares it with its digest.
import { ask, on } from './native.js'

export const styles = { sarah: 'af_sarah', heart: 'af_heart', michael: 'am_michael' }
export const available = () => ask('hasPack')
export async function installVoicePack(progress) {
  const off = on('pack', progress)
  try {
    await ask('getPack')
  } finally {
    off()
  }
}
export const removePack = () => ask('removePack')

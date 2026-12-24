import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const here = import.meta.dirname
const shared = resolve(here, '../../iphone')
const parts = {
  name: 'folio-android',
  enforce: 'pre',
  resolveId(id, from, options) {
    if (!from) return
    const folder = resolve(dirname(from.split('?')[0]))
    // What a file of the iPhone app imports is taken from here, if it is here as well.
    if (folder === join(shared, 'src') && id.startsWith('./')) {
      const file = ['', '.js', '.jsx'].map((end) => join(here, id + end)).find((path) => existsSync(path))
      if (file) return file
    }
    // The packages are those of the iPhone app.
    if (folder === here && /^[@\w]/.test(id))
      return this.resolve(id, join(shared, 'src/main.jsx'), { ...options, skipSelf: true })
  },
}
export default {
  root: here,
  publicDir: false,
  plugins: [parts],
  worker: { format: 'es', plugins: () => [parts] },
  build: {
    // PDF.js needs this version, too. MainActivity.java asks for an update of an older WebView.
    target: 'chrome118',
    outDir: resolve(here, '../generated/assets/web'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1400,
  },
}

import pngToIco from 'png-to-ico'
import { writeFile } from 'node:fs/promises'
await writeFile('folio.ico', await pngToIco('../public/icon-512.png'))

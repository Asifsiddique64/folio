// Load this before Folio to see on Windows what it does on Ubuntu.
const { resolve } = require('node:path')
require('./quiet.cjs')
require(resolve(process.env.DESKTOP_ENTRY || 'desktop', 'system.cjs')).ubuntu = true

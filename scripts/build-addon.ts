// Zips the in-game add-on for download: addon/ForeverRaids → public/addon/ForeverRaids.zip.
// The archive keeps the folder, so it extracts as ForeverRaids/ straight into Interface/AddOns.
// Run: node scripts/build-addon.ts

import fs from 'node:fs'
import path from 'node:path'
import { zipSync, type Zippable } from 'fflate'

const root = path.resolve(import.meta.dirname, '..')
const source = path.join(root, 'addon', 'ForeverRaids')
const target = path.join(root, 'public', 'addon', 'ForeverRaids.zip')

const files: Zippable = {}
let newest = 0
for (const name of fs.readdirSync(source).sort()) {
  const file = path.join(source, name)
  const stat = fs.statSync(file)
  if (!stat.isFile() || name.startsWith('.')) continue
  files[name] = new Uint8Array(fs.readFileSync(file))
  newest = Math.max(newest, stat.mtimeMs)
}
if (!files['ForeverRaids.toc'] || !files['ForeverRaids.lua']) {
  console.error(`[addon] ForeverRaids.toc or ForeverRaids.lua missing in ${source}`)
  process.exit(1)
}

// Entries are dated like the newest source file, so an unchanged add-on gives the same zip.
const zip = zipSync({ ForeverRaids: files }, { level: 9, mtime: new Date(newest) })
fs.mkdirSync(path.dirname(target), { recursive: true })
fs.writeFileSync(target, zip)
console.log(`[addon] ${path.relative(root, target)}: ${Object.keys(files).length} files, ${zip.length} bytes`)

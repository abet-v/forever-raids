// Zips the in-game add-on for download: addon/BigoutsNaddon → public/addon/BigoutsNaddon.zip (the name
// lives in src/shared/addon.ts). The archive keeps the folder, so it extracts as BigoutsNaddon/ straight
// into Interface/AddOns.
// Run: node scripts/build-addon.ts (npm run build and npm run dev do it). The zip is not
// committed: tests call buildAddonZip() instead of reading it.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync, type Zippable } from 'fflate'
import { ADDON_NAME } from '../src/shared/addon.ts'

const root = path.resolve(import.meta.dirname, '..')
export const ADDON_SOURCE = path.join(root, 'addon', ADDON_NAME)
export const ADDON_ZIP = path.join(root, 'public', 'addon', `${ADDON_NAME}.zip`)

/** Files of the add-on, relative to its folder with forward slashes, sorted; dotfiles skipped. */
export function addonFiles(source = ADDON_SOURCE): string[] {
  const out: string[] = []
  const walk = (dir: string, prefix: string) => {
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.startsWith('.')) continue
      const file = path.join(dir, name)
      const stat = fs.statSync(file)
      if (stat.isDirectory()) walk(file, `${prefix}${name}/`)
      else if (stat.isFile()) out.push(`${prefix}${name}`)
    }
  }
  walk(source, '')
  return out
}

/** The zip of the add-on folder, entries dated like the newest file so unchanged sources give the same bytes. */
export function buildAddonZip(source = ADDON_SOURCE): Uint8Array {
  const files = addonFiles(source)
  if (!files.includes(`${ADDON_NAME}.toc`) || !files.includes(`${ADDON_NAME}.lua`)) {
    throw new Error(`${ADDON_NAME}.toc or ${ADDON_NAME}.lua missing in ${source}`)
  }
  const tree: Zippable = {}
  let newest = 0
  for (const rel of files) {
    const file = path.join(source, ...rel.split('/'))
    newest = Math.max(newest, fs.statSync(file).mtimeMs)
    let node = tree
    const parts = rel.split('/')
    for (const dir of parts.slice(0, -1)) node = (node[dir] ??= {}) as Zippable
    node[parts.at(-1)!] = new Uint8Array(fs.readFileSync(file))
  }
  return zipSync({ [ADDON_NAME]: tree }, { level: 9, mtime: new Date(newest) })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const zip = buildAddonZip()
    fs.mkdirSync(path.dirname(ADDON_ZIP), { recursive: true })
    fs.writeFileSync(ADDON_ZIP, zip)
    console.log(`[addon] ${path.relative(root, ADDON_ZIP)}: ${addonFiles().length} files, ${zip.length} bytes`)
  } catch (err) {
    console.error(`[addon] ${(err as Error).message}`)
    process.exit(1)
  }
}

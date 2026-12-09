// The in-game add-on: where to get it and where it goes. The zip is rebuilt from addon/BigoutsNaddon
// on every build (scripts/build-addon.ts), and its version comes from the same .toc.

import toc from '../../../../addon/BigoutsNaddon/BigoutsNaddon.toc?raw'
import { ADDON_NAME, ADDON_ZIP_PATH } from '../../../shared/addon.ts'

export { ADDON_NAME, OLD_ADDON_NAME } from '../../../shared/addon.ts'
export const ADDON_URL = ADDON_ZIP_PATH
export const ADDON_ZIP_NAME = `${ADDON_NAME}.zip`
export const ADDON_FOLDER = 'World of Warcraft/_forever_/Interface/AddOns'
export const ADDON_RELEASES_URL = 'https://github.com/abet-v/forever-raids/releases'

/** "## Version: 2.1.0" of a .toc, or null. */
export function tocVersion(text: string): string | null {
  return /^## Version:[ \t]*(\S+)/m.exec(text)?.[1] ?? null
}

export const ADDON_VERSION = tocVersion(toc)

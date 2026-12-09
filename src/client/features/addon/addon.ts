// The in-game add-on: where to get it and where it goes. The zip is rebuilt from addon/ForeverRaids
// on every build (scripts/build-addon.ts), and its version comes from the same .toc.

import toc from '../../../../addon/ForeverRaids/ForeverRaids.toc?raw'

export const ADDON_URL = '/addon/ForeverRaids.zip'
export const ADDON_FOLDER = 'World of Warcraft/_forever_/Interface/AddOns'
export const ADDON_RELEASES_URL = 'https://github.com/abet-v/forever-raids/releases'

/** "## Version: 2.0.0" of a .toc, or null. */
export function tocVersion(text: string): string | null {
  return /^## Version:[ \t]*(\S+)/m.exec(text)?.[1] ?? null
}

export const ADDON_VERSION = tocVersion(toc)

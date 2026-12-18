// Links to a character's public pages. Forever characters are "Firstname Surname", unique per
// region, with no realm: Blizzard's slug is "firstname-surname" in lower case, accents kept,
// apostrophes dropped.

export function characterSlug(name: string, surname: string | null | undefined): string | null {
  if (!surname) return null
  const part = (s: string) =>
    s
      .normalize('NFC')
      .trim()
      .toLocaleLowerCase('fr-FR')
      .replace(/['’ʼ]/g, '')
  return `${part(name)}-${part(surname)}`
}

/** Official Blizzard armory page (French). */
export function armoryUrl(name: string, surname: string | null | undefined, region = 'eu'): string | null {
  const slug = characterSlug(name, surname)
  return slug ? `https://worldofwarcraft.blizzard.com/fr-fr/forever/${region}/armory/character/${encodeURIComponent(slug)}` : null
}

/**
 * Raider.IO's realm slugs differ from our ruleset slugs for the roleplay rulesets (seen live on
 * 2026-11-30: "rp" and "pvp-rp"; "roleplay" gets a 400 "Failed to find realm").
 */
const RAIDERIO_REALMS: Record<string, string> = { roleplay: 'rp', 'roleplay-pvp': 'pvp-rp' }

/** Raider.IO's realm slug for a ruleset slug of our config (GUILD_RULESET). */
export function raiderIoRealm(ruleset: string): string {
  const slug = ruleset.trim().toLowerCase()
  return Object.hasOwn(RAIDERIO_REALMS, slug) ? RAIDERIO_REALMS[slug]! : slug
}

/** Raider.IO Forever profile. */
export function raiderIoUrl(name: string, surname: string | null | undefined, region = 'eu', ruleset = 'normal'): string | null {
  if (!surname) return null
  return `https://forever.raiderio.com/characters/${region}/${raiderIoRealm(ruleset)}/${encodeURIComponent(`${name} ${surname}`)}`
}

/**
 * Warcraft Logs Forever character page, in French. Its servers are the rulesets, with the same
 * slugs as our config ("Roleplay PvP" is roleplay-pvp), and it finds a character by the full
 * name, space kept. A character with no public log gets Warcraft Logs' "not found" page.
 */
export function warcraftLogsUrl(name: string, surname: string | null | undefined, region = 'eu', ruleset = 'normal'): string | null {
  if (!surname) return null
  return `https://fr.forever.warcraftlogs.com/character/${region}/${ruleset.trim().toLowerCase()}/${encodeURIComponent(`${name} ${surname}`)}`
}

/** Wowhead Forever page of an item or spell, in French. */
export function wowheadUrl(type: 'item' | 'spell', id: number): string {
  return `https://www.wowhead.com/forever/fr/${type}=${id}`
}

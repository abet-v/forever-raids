import path from 'node:path'

export interface AppConfig {
  port: number
  host: string
  dbPath: string
  /** Directory holding the built client (vite build output). */
  staticDir: string
  isProd: boolean
  /** Public base URL of the site, used in Discord messages. No trailing slash. */
  publicUrl: string
  /** Password that grants the officer role. Null disables officer login. */
  officerPassword: string | null
  /** Optional guild code members must enter once. Null means the site is open. */
  memberCode: string | null
  /** HMAC secret for session cookies. When null, a random one is stored in the DB. */
  sessionSecret: string | null
  discordToken: string | null
  /** Discord server the bot must serve (DISCORD_GUILD_ID). Null: the first server it is invited to. */
  discordGuildId: string | null
  /** Default guild name until it is changed in the settings page. */
  defaultGuildName: string
  faction: 'Alliance' | 'Horde'
  region: 'eu' | 'us' | 'kr' | 'tw'
  /** Battle.net API client, for automatic gear refresh (optional). */
  battlenetClientId: string | null
  battlenetClientSecret: string | null
  /** Ruleset slug of the guild's characters (normal, pvp, roleplay, roleplay-pvp). */
  ruleset: string
  /**
   * Use Raider.IO's public Forever API: gear and character lookups when no Battle.net key is
   * configured, and its name search in the character autocomplete either way. RAIDERIO_FALLBACK=0
   * keeps Raider.IO out entirely.
   */
  raiderIoFallback: boolean
  timezone: string
}

function str(v: string | undefined): string | null {
  const t = v?.trim()
  return t ? t : null
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const isProd = env.NODE_ENV === 'production'
  const port = Number(env.PORT ?? 8080)
  const faction = env.GUILD_FACTION === 'Horde' ? 'Horde' : 'Alliance'
  const region = (['eu', 'us', 'kr', 'tw'] as const).find((r) => r === env.GUILD_REGION) ?? 'eu'
  return {
    port: Number.isFinite(port) ? port : 8080,
    host: env.HOST ?? (isProd ? '0.0.0.0' : '127.0.0.1'),
    dbPath: env.DB_PATH ?? path.resolve('data/raids.db'),
    staticDir: env.STATIC_DIR ?? path.resolve('dist'),
    isProd,
    publicUrl: (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, ''),
    officerPassword: str(env.OFFICER_PASSWORD),
    memberCode: str(env.MEMBER_CODE),
    sessionSecret: str(env.SESSION_SECRET),
    discordToken: str(env.DISCORD_TOKEN),
    discordGuildId: str(env.DISCORD_GUILD_ID),
    defaultGuildName: str(env.GUILD_NAME) ?? 'Ma guilde',
    faction,
    region,
    battlenetClientId: str(env.BNET_CLIENT_ID),
    battlenetClientSecret: str(env.BNET_CLIENT_SECRET),
    ruleset: str(env.GUILD_RULESET) ?? 'normal',
    raiderIoFallback: env.RAIDERIO_FALLBACK !== '0',
    timezone: env.TZ ?? 'Europe/Paris',
  }
}

import crypto from 'node:crypto'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { createAuth } from './auth.ts'
import { loadConfig } from './config.ts'
import { openDb } from './db.ts'
import { createBus } from './events.ts'
import { syncArmoryGuild } from './gear/directory.ts'
import { Repo } from './repo.ts'
import type { DiscordService, GearService } from './services.ts'

const config = loadConfig()
const db = openDb(config.dbPath)
const repo = new Repo(db, { defaultGuildName: config.defaultGuildName })
const bus = createBus()

// Session secret: env var, or a random one generated once and kept in the database.
let secret = config.sessionSecret ?? repo.getSetting('sessionSecret')
if (!secret) {
  secret = crypto.randomBytes(32).toString('base64url')
  repo.setSetting('sessionSecret', secret)
}
const auth = createAuth({ secret, officerPassword: config.officerPassword, memberCode: config.memberCode })
if (!config.officerPassword) console.warn('[config] OFFICER_PASSWORD absent : personne ne peut se connecter en officier')

// Optional modules are loaded lazily so a missing token or key never blocks the site.
let gear: GearService | null = null
try {
  const mod = await import('./gear/index.ts')
  gear = mod.createGearService({
    config,
    repo,
    onCharacterUpdated: (characterId) => bus.emit({ type: 'character', characterId }),
  })
} catch (err) {
  console.error('[gear] module unavailable', err)
}

// The guild's armory roster feeds the character autocomplete: find the guild once if it never
// was (later, saving the guild name in Réglages looks it up again).
if (gear?.armorySource === 'battlenet' && !repo.getSettings().armoryGuild) {
  const { guildName } = repo.getSettings()
  syncArmoryGuild(repo, gear.directory)
    .then(({ settings, changed }) => {
      if (changed) bus.emit({ type: 'settings' })
      const found = settings.armoryGuild
      console.log(
        found
          ? `[gear] guild found on the armory: ${found.name} (${found.memberCount} members)`
          : `[gear] no usable guild "${guildName}" on the armory (none by that name for our faction and ruleset)`,
      )
    })
    .catch((err) => {
      // Réglages now says the armory did not answer (syncArmoryGuild recorded it).
      bus.emit({ type: 'settings' })
      console.warn('[gear] guild lookup at start-up failed', err instanceof Error ? err.message : err)
    })
}

let discord: DiscordService | null = null
if (config.discordToken) {
  try {
    const mod = await import('./discord/index.ts')
    discord = await mod.startDiscord({ config, repo, bus, gear })
  } catch (err) {
    console.error('[discord] failed to start', err)
  }
} else {
  console.warn('[config] DISCORD_TOKEN absent : bot Discord désactivé')
}

const app = createApp({ config, repo, bus, auth, discord, gear })
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`[http] listening on http://${info.address}:${info.port}`)
})

let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  console.log(`[app] ${signal}, shutting down`)
  const force = setTimeout(() => process.exit(1), 8000)
  force.unref()
  gear?.shutdown()
  try {
    await discord?.shutdown()
  } catch (err) {
    console.error('[discord] shutdown error', err)
  }
  server.close(() => {
    db.close()
    process.exit(0)
  })
  // Long-lived SSE connections would keep close() waiting.
  ;(server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.()
}
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

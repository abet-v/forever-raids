// Gateway client setup: Guilds intent only, tiny caches, no pings unless a call opts in.

import {
  Client,
  DiscordjsError,
  DiscordjsErrorCodes,
  GatewayIntentBits,
  Options,
  PermissionFlagsBits,
} from 'discord.js'

/**
 * View Channel, Send Messages, Embed Links, Read Message History, Create Public Threads,
 * Send Messages in Threads and Create Events. No Mention Everyone: the announce role must be
 * set as mentionable in the server.
 */
export const INVITE_PERMISSIONS =
  PermissionFlagsBits.ViewChannel |
  PermissionFlagsBits.SendMessages |
  PermissionFlagsBits.EmbedLinks |
  PermissionFlagsBits.ReadMessageHistory |
  PermissionFlagsBits.CreatePublicThreads |
  PermissionFlagsBits.SendMessagesInThreads |
  PermissionFlagsBits.CreateEvents

export function inviteUrl(applicationId: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${applicationId}&scope=bot+applications.commands&permissions=${INVITE_PERMISSIONS}`
}

export function createClient(): Client {
  return new Client({
    intents: [GatewayIntentBits.Guilds],
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      // Announcements are edited by id: no message cache.
      MessageManager: 0,
      // Keep only the bot's own member, needed for permission checks.
      GuildMemberManager: { maxSize: 0, keepOverLimit: (member) => member.id === member.client.user.id },
      UserManager: 0,
      PresenceManager: 0,
      ReactionManager: 0,
      ReactionUserManager: 0,
      VoiceStateManager: 0,
      ThreadMemberManager: 0,
      BaseGuildEmojiManager: 0,
      GuildEmojiManager: 0,
      GuildStickerManager: 0,
      GuildInviteManager: 0,
      GuildBanManager: 0,
      StageInstanceManager: 0,
      AutoModerationRuleManager: 0,
    }),
    sweepers: { ...Options.DefaultSweeperSettings },
    allowedMentions: { parse: [], repliedUser: false },
  })
}

/** Login failures that retrying cannot fix. */
export function isFatalLoginError(err: unknown): boolean {
  return err instanceof DiscordjsError && err.code === DiscordjsErrorCodes.TokenInvalid
}

/**
 * The server to serve when the bot connects. A known server (pinned with DISCORD_GUILD_ID, or the
 * one served before) is served only when the bot is in it, and never replaced by another one: it
 * may be a stranger's. Only a bot that never served any server (knownId null) takes the first one.
 */
export function pickGuild<G extends { id: string }>(guilds: Iterable<G>, knownId: string | null): G | null {
  for (const guild of guilds) if (knownId === null || guild.id === knownId) return guild
  return null
}

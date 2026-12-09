import type { BaseInteraction } from 'discord.js'
import type { DiscordUser } from './signup.ts'

/** Who clicked: Discord id and the name shown in the server (nickname first). */
export function discordUserOf(interaction: BaseInteraction): DiscordUser {
  const member = interaction.member
  let name: string | null = null
  if (member && 'displayName' in member) name = member.displayName
  else if (member?.nick) name = member.nick
  return { id: interaction.user.id, name: name ?? interaction.user.globalName ?? interaction.user.username }
}

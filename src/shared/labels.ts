// French labels shared by the web client and the Discord bot.

import type { RaidStatus, Role, SignupStatus } from './types.ts'

export const STATUS_LABELS: Record<SignupStatus, string> = {
  confirmed: 'Présent',
  late: 'En retard',
  tentative: 'Peut-être',
  bench: 'Réserve',
  absent: 'Absent',
}

/** Button labels (first person), used on the sign-up buttons. */
export const STATUS_ACTIONS: Record<SignupStatus, string> = {
  confirmed: 'Je viens',
  late: 'En retard',
  tentative: 'Peut-être',
  bench: 'Réserve',
  absent: 'Absent',
}

export const STATUS_EMOJI: Record<SignupStatus, string> = {
  confirmed: '✅',
  late: '⏰',
  tentative: '❔',
  bench: '🪑',
  absent: '❌',
}

export const STATUS_HINTS: Record<SignupStatus, string> = {
  confirmed: 'Je serai là à l’heure.',
  late: 'Je viens, mais j’arriverai en retard.',
  tentative: 'Pas sûr, je confirme plus tard.',
  bench: 'Dispo en remplaçant si besoin.',
  absent: 'Je ne pourrai pas venir.',
}

export const ROLE_LABELS: Record<Role, string> = {
  tank: 'Tank',
  healer: 'Soigneur',
  melee: 'Mêlée',
  ranged: 'Distance',
}

export const ROLE_LABELS_PLURAL: Record<Role, string> = {
  tank: 'Tanks',
  healer: 'Soigneurs',
  melee: 'Mêlée',
  ranged: 'Distance',
}

export const ROLE_EMOJI: Record<Role, string> = {
  tank: '🛡️',
  healer: '💚',
  melee: '⚔️',
  ranged: '🏹',
}

export const RAID_STATUS_LABELS: Record<RaidStatus, string> = {
  planned: 'Prévu',
  done: 'Terminé',
  cancelled: 'Annulé',
}

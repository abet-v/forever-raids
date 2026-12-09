// Pure helpers for the character's raid history (Raids tab).

import type { CharacterRaidEntry } from '../../../shared/types.ts'

export type AttendanceMarkKind = 'present' | 'absent' | 'upcoming' | 'cancelled' | 'unrecorded'

/** What to show in the attendance column: ✓, ✗, or why there is no mark yet. */
export function attendanceMark(
  entry: Pick<CharacterRaidEntry, 'attended' | 'raidStatus' | 'startsAt'>,
  now: number = Date.now(),
): AttendanceMarkKind {
  if (entry.attended === true) return 'present'
  if (entry.attended === false) return 'absent'
  if (entry.raidStatus === 'cancelled') return 'cancelled'
  const start = new Date(entry.startsAt).getTime()
  // A planned raid whose start has passed is waiting for the officers to note attendance.
  if (entry.raidStatus === 'planned' && !(start <= now)) return 'upcoming'
  return 'unrecorded'
}

export const ATTENDANCE_MARK_HINTS: Record<AttendanceMarkKind, string> = {
  present: 'Présent',
  absent: 'Absent',
  upcoming: 'Raid à venir',
  cancelled: 'Raid annulé',
  unrecorded: 'Présence non notée',
}

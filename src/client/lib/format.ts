// Date helpers. Times are stored in UTC and shown in the browser's time zone (Paris for the guild).

const dateTimeFmt = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})
const longDateFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const shortDateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const rtf = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' })

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** "mar. 2 déc., 21:00" */
export function formatDateTime(iso: string): string {
  return dateTimeFmt.format(new Date(iso))
}

/** "Mardi 2 décembre 2026" */
export function formatLongDate(iso: string): string {
  return capitalize(longDateFmt.format(new Date(iso)))
}

/** "mardi 2 décembre 2026", inside a sentence. */
export function formatDay(iso: string): string {
  return longDateFmt.format(new Date(iso))
}

/** "2 déc. 2026" */
export function formatShortDate(iso: string): string {
  return shortDateFmt.format(new Date(iso))
}

/** "21:00" */
export function formatTime(iso: string): string {
  return timeFmt.format(new Date(iso))
}

/** "dans 3 jours", "il y a 2 heures", "maintenant" */
export function formatRelative(iso: string, now = Date.now()): string {
  const diff = new Date(iso).getTime() - now
  const abs = Math.abs(diff)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  if (abs < minute) return 'maintenant'
  if (abs < hour) return rtf.format(Math.round(diff / minute), 'minute')
  if (abs < day) return rtf.format(Math.round(diff / hour), 'hour')
  if (abs < 30 * day) return rtf.format(Math.round(diff / day), 'day')
  return rtf.format(Math.round(diff / (30 * day)), 'month')
}

/** ISO → value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** <input type="datetime-local"> value (local time) → ISO UTC. Returns null when empty or invalid. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function formatPercent(rate: number | null): string {
  return rate == null ? '–' : `${Math.round(rate * 100)} %`
}

export function pluralize(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`
}

import { DiscordAPIError, RESTJSONErrorCodes } from 'discord.js'
import { HttpError } from '../errors.ts'

/** True when err is a Discord API error carrying one of the given JSON error codes (RESTJSONErrorCodes). */
export function isDiscordError(err: unknown, ...codes: number[]): err is DiscordAPIError {
  return err instanceof DiscordAPIError && typeof err.code === 'number' && codes.includes(err.code)
}

/** One-line description for logs, without the long stacks of discord.js errors. */
export function describeError(err: unknown, depth = 0): string {
  if (err instanceof DiscordAPIError) return `${err.method.toUpperCase()} ${err.url} → ${err.status} ${err.code}: ${err.message}`
  if (!(err instanceof Error)) return String(err)
  const code = (err as { code?: unknown }).code
  let text = err.message ? `${err.name}: ${err.message}` : err.name
  if (typeof code === 'string' && !text.includes(code)) text += ` (${code})`
  if (depth >= 2) return text
  // Network failures hide their reason in nested errors (undici, happy eyeballs).
  const inner = err instanceof AggregateError && err.errors.length > 0 ? err.errors[0] : err.cause
  return inner ? `${text} ← ${describeError(inner, depth + 1)}` : text
}

/** Message safe to show to a member: the text of domain errors, null for unexpected ones. */
export function userMessage(err: unknown): string | null {
  return err instanceof HttpError ? err.message : null
}

/** Turns a failed Discord call into an error the site can show to the officer. */
export function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err
  if (isDiscordError(err, RESTJSONErrorCodes.MissingAccess, RESTJSONErrorCodes.MissingPermissions))
    return new HttpError(
      409,
      'discord_forbidden',
      'Le bot n’a pas les droits nécessaires sur Discord : voir le salon, envoyer des messages, créer des fils et des événements',
    )
  if (err instanceof DiscordAPIError) return new HttpError(502, 'discord_error', `Discord a refusé la demande : ${err.message}`)
  return new HttpError(502, 'discord_unreachable', 'Discord ne répond pas, réessaie dans un instant')
}

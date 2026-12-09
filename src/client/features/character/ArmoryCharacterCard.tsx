// The character picked, as the armory (or the roster) knows it: portrait, class, level,
// race, guild. Shown for confirmation before it joins the roster, with "Changer" to go back
// to the search.

import { useState, type ReactNode } from 'react'
import { Badge, Button, Spinner, clsx } from '../../components/ui.tsx'
import { classColor, WowIcon } from '../../components/wow.tsx'
import { CLASSES } from '../../../shared/game/classes.ts'
import type { ArmoryCharacter, ArmorySuggestion, Character, ClassKey } from '../../../shared/types.ts'
import { displayName, type ManualNotice, type NameTarget } from './picker.ts'

/** What the card shows, whatever it comes from. */
export interface CardIdentity {
  name: string
  surname: string | null
  cls: ClassKey | null
  level: number | null
  race: string | null
  guild: string | null
  inGuild: boolean
  avatarUrl: string | null
  source: ArmoryCharacter['source'] | null
}

export function identityFromArmory(c: ArmoryCharacter): CardIdentity {
  return {
    name: c.name,
    surname: c.surname,
    cls: c.class,
    level: c.level,
    race: c.race,
    guild: c.guild?.name ?? null,
    inGuild: c.inGuild,
    avatarUrl: c.avatarUrl,
    source: c.source,
  }
}

export function identityFromRoster(c: Pick<Character, 'name' | 'surname' | 'class' | 'level' | 'race'>, s?: ArmorySuggestion | null): CardIdentity {
  return {
    name: c.name,
    surname: c.surname,
    cls: c.class,
    level: c.level ?? s?.level ?? null,
    race: c.race,
    guild: null,
    inGuild: s?.inGuild ?? false,
    avatarUrl: null,
    source: null,
  }
}

export function identityFromSuggestion(s: ArmorySuggestion): CardIdentity {
  return {
    name: s.name,
    surname: s.surname,
    cls: s.class,
    level: s.level,
    race: null,
    guild: null,
    inGuild: s.inGuild,
    avatarUrl: null,
    source: null,
  }
}

const SOURCE_TEXT: Record<NonNullable<CardIdentity['source']>, string> = {
  battlenet: 'D’après l’armurerie Blizzard.',
  raiderio: 'D’après Raider.IO (peut dater de quelques jours).',
}

/** Blizzard portrait, or the class icon when there is none or it fails to load. */
function Portrait({ identity }: { identity: CardIdentity }) {
  const [failed, setFailed] = useState(false)
  const info = identity.cls ? CLASSES[identity.cls] : null
  if (identity.avatarUrl && !failed)
    return (
      <img
        src={identity.avatarUrl}
        alt={`Portrait de ${displayName(identity)}`}
        width={56}
        height={56}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        className="size-14 shrink-0 rounded-lg border border-black/60 bg-surface-3 object-cover"
      />
    )
  return <WowIcon name={info?.icon ?? 'inv_misc_questionmark'} size="xl" title={info?.nameFr ?? 'Classe inconnue'} className="rounded-lg" />
}

/** Card frame: identity on top, then `children` (a problem, an action), then a footer with "Changer". */
export function CharacterCard({
  identity,
  badges,
  children,
  onChange,
  changeLabel = 'Changer',
  className,
}: {
  identity: CardIdentity
  badges?: ReactNode
  children?: ReactNode
  /** Back to the search. */
  onChange?: () => void
  changeLabel?: string
  className?: string
}) {
  const color = identity.cls ? classColor(identity.cls) : undefined
  const facts = [
    identity.cls ? (
      <span key="cls" style={{ color }}>
        {CLASSES[identity.cls].nameFr}
      </span>
    ) : null,
    identity.level != null ? (
      <span key="level" className="tabular">
        niveau {identity.level}
      </span>
    ) : null,
    identity.race ? <span key="race">{identity.race}</span> : null,
  ].filter(Boolean)
  return (
    <div className={clsx('rounded-lg border border-line-strong bg-surface-2/70 p-3 sm:p-4', className)}>
      <div className="flex items-start gap-3">
        <Portrait key={identity.avatarUrl ?? ''} identity={identity} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="font-display text-lg leading-tight font-semibold tracking-wide break-words" style={{ color }}>
            {identity.name}
            {identity.surname && <> {identity.surname}</>}
          </p>
          {facts.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm text-ink-muted">
              {facts.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1.5">
                  {i > 0 && <span aria-hidden="true">·</span>}
                  {f}
                </span>
              ))}
            </p>
          )}
          {(identity.guild || identity.inGuild || badges) && (
            <p className="flex flex-wrap items-center gap-1.5 text-sm text-ink-muted">
              {identity.guild && (
                <span className="min-w-0 break-words text-ink">
                  <span className="sr-only">Guilde : </span>
                  <span aria-hidden="true">&lt;</span>
                  {identity.guild}
                  <span aria-hidden="true">&gt;</span>
                </span>
              )}
              {identity.inGuild && <Badge tone="gold">membre de la guilde</Badge>}
              {badges}
            </p>
          )}
        </div>
      </div>
      {children && <div className="mt-3 flex flex-col gap-3">{children}</div>}
      {(onChange || identity.source) && (
        // One line, even on a phone: the source text wraps in its own column, the button keeps the right edge.
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-2">
          <span className="min-w-0 flex-1 text-xs text-ink-faint">{identity.source ? SOURCE_TEXT[identity.source] : null}</span>
          {onChange && (
            <Button size="sm" variant="ghost" onClick={onChange} className="-mr-2 shrink-0">
              {changeLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export function ArmoryCharacterCard({
  character,
  onChange,
  children,
}: {
  character: ArmoryCharacter
  onChange?: () => void
  children?: ReactNode
}) {
  return (
    <CharacterCard identity={identityFromArmory(character)} onChange={onChange}>
      {children}
    </CharacterCard>
  )
}

/** Problem that keeps a character from raiding with the guild: confirming is blocked. */
export function ProblemBox({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">
      {message}
    </p>
  )
}

/**
 * Placeholder while the armory is asked. Its button goes back to the search, like "Changer" on
 * the cards (a modal's own "Annuler" closes it: two buttons must not share a name).
 */
export function LookupSkeleton({ target, onCancel }: { target: NameTarget; onCancel: () => void }) {
  return (
    <div className="rounded-lg border border-line-strong bg-surface-2/70 p-3 sm:p-4" aria-busy="true">
      <div className="flex items-start gap-3" aria-hidden="true">
        <span className="size-14 shrink-0 animate-pulse rounded-lg bg-surface-3" />
        <span className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
          <span className="h-4 w-2/3 max-w-56 animate-pulse rounded bg-surface-3" />
          <span className="h-3 w-1/2 max-w-40 animate-pulse rounded bg-surface-3" />
          <span className="h-3 w-1/3 max-w-28 animate-pulse rounded bg-surface-3" />
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-2">
        <span role="status" className="inline-flex min-w-0 flex-1 items-center gap-2 text-sm text-ink-muted">
          <Spinner className="size-4 shrink-0" />
          <span className="min-w-0 break-words">On cherche {displayName(target)} sur l’armurerie…</span>
        </span>
        <Button size="sm" variant="ghost" onClick={onCancel} className="-mr-2 shrink-0">
          Changer
        </Button>
      </div>
    </div>
  )
}

const NOTICE_TONES: Record<ManualNotice['tone'], string> = {
  info: 'border-line-strong bg-surface-2/70 text-ink-muted',
  warn: 'border-warn/40 bg-warn/10 text-warn',
  bad: 'border-bad/40 bg-bad/10 text-bad',
}

/**
 * Why the class is asked by hand (the armory does not know the character, or does not
 * answer), above the manual form.
 */
export function ManualNoticeBox({
  notice,
  onChange,
  onRetry,
  retrying,
}: {
  notice: ManualNotice | null
  onChange: () => void
  onRetry?: () => void
  retrying?: boolean
}) {
  const n = notice ?? { tone: 'info' as const, message: 'Remplis le perso à la main.', retry: false }
  return (
    <div
      role={notice && notice.tone !== 'info' ? 'alert' : undefined}
      className={clsx('flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm', NOTICE_TONES[n.tone])}
    >
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <p>{n.message}</p>
        {n.hint && <p className="text-ink-muted">{n.hint}</p>}
      </div>
      <span className="flex gap-1">
        {n.retry && onRetry && (
          <Button size="sm" onClick={onRetry} loading={retrying}>
            Réessayer
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onChange}>
          Changer
        </Button>
      </span>
    </div>
  )
}

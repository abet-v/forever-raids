// "Which character?" step shared by the sign-up form, the Roster's add modal and the
// officers' "Ajouter quelqu’un": the autocomplete, then the armory's record of the character
// picked (or the roster's), or a notice before the manual form when the armory cannot help.
// The parent renders what follows (spec, status, submit) from `picker.resolution`.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import { useArmoryLookup, useCharacter, useCharacters, useIsOfficer } from '../../api.ts'
import { Badge, ErrorBox, Spinner, clsx } from '../../components/ui.tsx'
import type { ArmorySuggestion, Character } from '../../../shared/types.ts'
import {
  ArmoryCharacterCard,
  CharacterCard,
  identityFromArmory,
  identityFromRoster,
  identityFromSuggestion,
  LookupSkeleton,
  ManualNoticeBox,
  ProblemBox,
} from './ArmoryCharacterCard.tsx'
import { CharacterSearch } from './CharacterSearch.tsx'
import {
  PICKER_START,
  pickState,
  resolvePick,
  type NameTarget,
  type PickerResolution,
  type PickerState,
  type SearchOption,
} from './picker.ts'

export interface CharacterPicker {
  pick: PickerState
  resolution: PickerResolution
  choose: (option: SearchOption, text: string) => void
  /** Back to the search, with the text typed before. */
  back: () => void
  /** Empty search (after a character was added). */
  reset: () => void
  retry: () => void
  retrying: boolean
  /** Set once "Changer" was used: the search takes the focus back. */
  returned: boolean
}

export function useCharacterPicker(
  opts: {
    initial?: PickerState
    /**
     * A roster character (not archived) was picked. Return true when handled (e.g. "c’est
     * moi"); otherwise the picker shows the character with the `existing` actions.
     */
    onRosterPick?: (s: ArmorySuggestion & { characterId: number }) => boolean
  } = {},
): CharacterPicker {
  const [pick, setPick] = useState<PickerState>(opts.initial ?? PICKER_START)
  const [returned, setReturned] = useState(false)
  const target = pick.step === 'lookup' ? pick.target : null
  const lookup = useArmoryLookup(target)
  // The last failed attempt for this pick: React Query drops the error as soon as a retry starts,
  // and the manual form shown after it (with what was typed in it) must stay meanwhile.
  const [failure, setFailure] = useState<{ target: NameTarget; error: unknown } | null>(null)
  if (target && lookup.error && (failure?.target !== target || failure.error !== lookup.error)) setFailure({ target, error: lookup.error })
  const lastError = lookup.error ?? (target && failure?.target === target && lookup.data === undefined ? failure.error : null)
  const resolution = resolvePick(pick, {
    data: target ? lookup.data : undefined,
    error: target ? lastError : null,
    fetching: target != null && lookup.isFetching,
  })
  return {
    pick,
    resolution,
    choose: (option, text) => {
      if (option.kind === 'suggestion') {
        const s = option.suggestion
        if (s.characterId != null && !s.archived && opts.onRosterPick?.({ ...s, characterId: s.characterId })) return
      }
      setPick(pickState(option, text))
    },
    back: () => {
      setReturned(true)
      setPick({ step: 'search', text: pick.text })
    },
    reset: () => {
      setReturned(true)
      setPick(PICKER_START)
    },
    retry: () => void lookup.refetch(),
    retrying: lookup.isFetching,
    returned,
  }
}

export function CharacterPickerView({
  picker,
  label,
  placeholder,
  hint,
  rosterOnly,
  autoFocus,
  badge,
  existing,
  onNavigate,
  className,
}: {
  picker: CharacterPicker
  label: ReactNode
  placeholder: string
  hint?: ReactNode
  rosterOnly?: boolean
  autoFocus?: boolean
  badge?: (s: ArmorySuggestion) => ReactNode
  /** What to offer for a character already on the site (not archived): "C’est moi", a link to its sheet... */
  existing: (character: Character) => ReactNode
  /** A link leaves the page or the modal. */
  onNavigate?: () => void
  className?: string
}) {
  const r = picker.resolution
  // The field goes away once a row is picked: keep the keyboard focus in this area.
  const region = useRef<HTMLDivElement>(null)
  const inSearch = r.kind === 'search'
  const wasSearch = useRef(inSearch)
  useEffect(() => {
    const el = region.current
    if (el && wasSearch.current && !inSearch) {
      // Only when the focus was lost with the field (not when the user clicked elsewhere).
      const focused = el.ownerDocument.activeElement
      if (!focused || focused === el.ownerDocument.body || focused.tagName === 'DIALOG') el.focus({ preventScroll: true })
    }
    wasSearch.current = inSearch
  }, [inSearch])

  let content: ReactNode
  switch (r.kind) {
    case 'search':
      content = (
        <CharacterSearch
          label={label}
          placeholder={placeholder}
          hint={hint}
          rosterOnly={rosterOnly}
          initialText={picker.pick.text}
          autoFocus={autoFocus || picker.returned}
          onPick={picker.choose}
          badge={badge}
        />
      )
      break
    case 'loading':
      content = <LookupSkeleton target={r.target} onCancel={picker.back} />
      break
    case 'found':
      content = <ArmoryCharacterCard character={r.character} onChange={picker.back} />
      break
    case 'blocked':
      content = (
        <ArmoryCharacterCard character={r.character} onChange={picker.back}>
          <ProblemBox message={r.message} />
        </ArmoryCharacterCard>
      )
      break
    case 'existing':
      content = <ExistingCharacterCard resolution={r} onChange={picker.back} existing={existing} onNavigate={onNavigate} />
      break
    case 'manual':
      content = <ManualNoticeBox notice={r.notice} onChange={picker.back} onRetry={picker.retry} retrying={picker.retrying} />
      break
  }
  return (
    <div ref={region} tabIndex={-1} className={clsx('flex flex-col gap-2 outline-none', className)}>
      {!inSearch && <p className="text-sm font-medium text-ink">{label}</p>}
      {content}
    </div>
  )
}

/** A character already on the site: say so, and offer `existing` unless it is archived. */
function ExistingCharacterCard({
  resolution,
  onChange,
  existing,
  onNavigate,
}: {
  resolution: Extract<PickerResolution, { kind: 'existing' }>
  onChange: () => void
  existing: (character: Character) => ReactNode
  onNavigate?: () => void
}) {
  const { characterId, character: armory, suggestion } = resolution
  const officer = useIsOfficer()
  const roster = useCharacters()
  const active = roster.data?.find((c) => c.id === characterId) ?? null
  // Not among the active characters: archived, or added a moment ago. The server says which.
  const detail = useCharacter(active || !roster.data ? null : characterId)
  const character: Character | null = active ?? detail.data ?? null
  const archived = character ? character.archived : (suggestion?.archived ?? false)
  const identity = armory
    ? identityFromArmory(armory)
    : character
      ? identityFromRoster(character, suggestion)
      : suggestion
        ? identityFromSuggestion(suggestion)
        : null

  let body: ReactNode
  if (archived)
    body = (
      <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
        {identity?.name ?? 'Ce perso'} est archivé : un officier doit le réactiver avant qu’il puisse s’inscrire de nouveau.
        {officer && (
          <>
            {' '}
            <Link href="/reglages#archives" onClick={onNavigate} className="font-medium underline underline-offset-4 hover:text-gold-strong">
              Persos archivés
            </Link>
          </>
        )}
      </p>
    )
  else if (character) body = existing(character)
  else if (detail.isError || roster.isError) body = <ErrorBox error={detail.error ?? roster.error} />
  else
    body = (
      <p className="flex items-center gap-2 text-sm text-ink-muted" role="status">
        <Spinner className="size-4" /> On retrouve ce perso dans le roster…
      </p>
    )

  const badges = archived ? <Badge tone="warn">Archivé</Badge> : <Badge tone="ok">Déjà dans le roster</Badge>
  if (!identity)
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-line-strong bg-surface-2/70 p-3 sm:p-4">
        {body}
      </div>
    )
  return (
    <CharacterCard identity={identity} badges={badges} onChange={onChange}>
      {body}
    </CharacterCard>
  )
}

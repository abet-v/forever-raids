// Character autocomplete: one text field, roster matches at once, then the server's
// suggestions (guild members, Raider.IO) after a short pause in typing. WAI-ARIA combobox
// with a listbox popup; the list sits in the page flow, so it is never clipped by a modal.

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useArmorySearch, useCharacters, useConfig } from '../../api.ts'
import { Badge, Input, Spinner, clsx } from '../../components/ui.tsx'
import { classColor, WowIcon } from '../../components/wow.tsx'
import { CLASSES } from '../../../shared/game/classes.ts'
import type { ArmorySuggestion } from '../../../shared/types.ts'
import {
  canSearchArmory,
  defaultOptionIndex,
  displayName,
  letterCount,
  mergeSuggestions,
  optionKey,
  rosterSuggestions,
  SEARCH_DEBOUNCE_MS,
  SEARCH_MAX_LENGTH,
  searchOptions,
  searchTerm,
  stillMatching,
  type SearchOption,
} from './picker.ts'

/** Space kept above the label once the block is brought up. */
const REVEAL_GAP_PX = 8

/**
 * On a phone the keyboard covers the bottom of the screen, where the list opens: once it is
 * up, bring the label and the field to the top. On a page they stop under the sticky header,
 * whose height is measured (its rows wrap on narrow screens, from 97 to 137 px); in a modal
 * nothing covers the dialog's own scroll area.
 */
function revealOnPhone(block: HTMLElement | null) {
  if (!block || typeof window.matchMedia !== 'function' || !window.matchMedia('(max-width: 639px)').matches) return
  window.setTimeout(() => {
    if (!block.isConnected) return
    const header = block.closest('dialog') ? null : block.ownerDocument.querySelector('[data-sticky-header]')
    const covered = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0
    const margin = covered + REVEAL_GAP_PX
    if (block.getBoundingClientRect().top <= margin + 32) return
    block.style.scrollMarginTop = `${margin}px`
    block.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, 300)
}

/** The value, once it stopped changing for `delay` ms. */
export function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return debounced
}

export interface CharacterSearchProps {
  label: ReactNode
  placeholder: string
  hint?: ReactNode
  /** Characters already on the site only: no armory search, no lookup or manual row. */
  rosterOnly?: boolean
  /** Text to start with (coming back from a pick with "Changer"). */
  initialText?: string
  autoFocus?: boolean
  onPick: (option: SearchOption, text: string) => void
  /** Extra badge on a row, e.g. "Déjà inscrit". */
  badge?: (s: ArmorySuggestion) => ReactNode
}

export function CharacterSearch({
  label,
  placeholder,
  hint,
  rosterOnly = false,
  initialText = '',
  autoFocus,
  onPick,
  badge,
}: CharacterSearchProps) {
  const uid = useId()
  const inputId = `${uid}-input`
  const listId = `${uid}-list`
  const hintId = `${uid}-hint`
  const optionId = (i: number) => `${uid}-option-${i}`
  const lookup = !!useConfig().data?.armory.lookup
  const characters = useCharacters()
  const [text, setText] = useState(initialText)
  const [open, setOpen] = useState(false)
  // Highlighted row, by identity: results that arrive meanwhile do not move it to another one.
  const [activeKey, setActiveKey] = useState<string | null>(null)
  // Label and field: what revealOnPhone brings up.
  const blockRef = useRef<HTMLDivElement>(null)

  const term = searchTerm(text)
  const debounced = useDebouncedValue(term, SEARCH_DEBOUNCE_MS)
  const wantRemote = lookup && !rosterOnly && canSearchArmory(term)
  const remote = useArmorySearch(debounced, lookup && !rosterOnly && canSearchArmory(debounced))

  const local = useMemo(() => rosterSuggestions(characters.data ?? [], term), [characters.data, term])
  const remoteData = remote.data
  const remoteFresh = !remote.isPlaceholderData && debounced === term
  const remoteList = useMemo(() => {
    if (!wantRemote || !remoteData) return []
    // Answers for an older text (still loading the new one): keep those that still match.
    return remoteFresh ? remoteData : stillMatching(remoteData, term)
  }, [wantRemote, remoteData, remoteFresh, term])
  const suggestions = useMemo(() => mergeSuggestions(local, remoteList), [local, remoteList])
  const options = useMemo(() => searchOptions(suggestions, term, { lookup, rosterOnly }), [suggestions, term, lookup, rosterOnly])

  const searching = wantRemote && (debounced !== term || remote.isFetching)
  const failed = wantRemote && !searching && remote.isError ? remote.error : null
  const typed = letterCount(term) > 0
  const noMatch = typed && !searching && suggestions.length === 0
  const popup = open && typed
  const expanded = popup && options.length > 0
  const keys = useMemo(() => options.map(optionKey), [options])
  const activeIndex = activeKey == null ? -1 : keys.indexOf(activeKey)
  const setActive = (index: number) => setActiveKey(index >= 0 ? (keys[index] ?? null) : null)

  useEffect(() => {
    if (activeIndex >= 0) document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (option: SearchOption) => {
    setOpen(false)
    setActive(-1)
    onPick(option, text)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const count = options.length
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault()
        if (!typed) return
        const down = e.key === 'ArrowDown'
        if (!popup) {
          setOpen(true)
          setActive(count === 0 ? -1 : down ? 0 : count - 1)
        } else if (count > 0) {
          setActive(down ? (activeIndex + 1) % count : activeIndex <= 0 ? count - 1 : activeIndex - 1)
        }
        return
      }
      case 'Home':
      case 'End':
        // In the open list they move between rows; otherwise (and with Shift) the cursor moves.
        if (!expanded || e.shiftKey) return
        e.preventDefault()
        setActive(e.key === 'Home' ? 0 : count - 1)
        return
      case 'Enter': {
        // Never submits the surrounding form: there is nothing to send before a pick.
        e.preventDefault()
        if (!popup) {
          if (typed) setOpen(true)
          return
        }
        const index = activeIndex >= 0 ? activeIndex : defaultOptionIndex(options, term)
        if (index >= 0) choose(options[index]!)
        else if (count > 0) setActive(0)
        return
      }
      case 'Escape':
        // Closes the list first, then empties the field; only then does Escape reach the modal.
        if (popup) {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
          setActive(-1)
        } else if (text) {
          e.preventDefault()
          e.stopPropagation()
          setText('')
        }
        return
    }
  }

  let status = ''
  if (popup) {
    if (searching) status = 'Recherche en cours…'
    else if (options.length > 0) status = `${options.length} résultat${options.length > 1 ? 's' : ''}`
    else if (noMatch) status = 'Aucun perso trouvé'
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div ref={blockRef} className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="text-sm font-medium text-ink">
          {label}
        </label>
        <div className="relative">
          <SearchGlyph className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
          <Input
            id={inputId}
            // Focused on mount (React), or by the Modal once it opens (data-autofocus).
            autoFocus={autoFocus}
            type="text"
            role="combobox"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined}
            aria-describedby={hint ? hintId : undefined}
            value={text}
            placeholder={placeholder}
            maxLength={SEARCH_MAX_LENGTH + 10}
            autoComplete="off"
            autoCapitalize="words"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            className="pr-10 pl-9"
            onChange={(e) => {
              setText(e.target.value)
              setOpen(true)
              setActive(-1)
            }}
            onFocus={() => {
              setOpen(true)
              revealOnPhone(blockRef.current)
            }}
            onBlur={() => {
              setOpen(false)
              setActive(-1)
            }}
            onKeyDown={onKeyDown}
          />
          {searching && <Spinner className="absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-faint" />}
        </div>
      </div>
      <div
        hidden={!popup}
        // A click anywhere in the list (its scrollbar too) keeps the focus in the field.
        onMouseDown={(e) => e.preventDefault()}
        className="overflow-hidden rounded-lg border border-line-strong bg-surface-2 shadow-lg shadow-black/30"
      >
        <ul
          role="listbox"
          id={listId}
          aria-label="Persos trouvés"
          aria-busy={searching || undefined}
          hidden={options.length === 0}
          className="scrollbar-thin max-h-[min(20rem,50dvh)] overflow-y-auto overscroll-contain p-1"
        >
          {options.map((option, i) => (
            <OptionRow
              key={keys[i]}
              id={optionId(i)}
              option={option}
              active={i === activeIndex}
              badge={badge}
              onChoose={() => choose(option)}
            />
          ))}
        </ul>
        {(searching || noMatch || failed != null) && (
          <div
            className={clsx(
              'flex items-start gap-2 px-3 py-2.5 text-sm',
              options.length > 0 && 'border-t border-line',
              failed != null && !searching ? 'text-bad' : 'text-ink-muted',
            )}
          >
            {searching ? (
              <>
                <Spinner className="mt-0.5 size-4 shrink-0" />
                <span>{rosterOnly || !lookup ? 'Recherche…' : 'Recherche sur l’armurerie…'}</span>
              </>
            ) : failed != null ? (
              <span>
                Recherche sur l’armurerie impossible ({failed instanceof Error ? failed.message : String(failed)}). Les persos
                du roster restent proposés.
              </span>
            ) : (
              <span>
                Aucun perso trouvé.{' '}
                {rosterOnly
                  ? 'Seuls les persos déjà dans le roster sont proposés ici.'
                  : lookup && options.length === 0
                    ? 'Écris le prénom et le nom de famille pour chercher sur l’armurerie.'
                    : null}
              </span>
            )}
          </div>
        )}
      </div>
      {hint && (
        <p id={hintId} className="text-xs text-ink-faint">
          {hint}
        </p>
      )}
      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  )
}

function OptionRow({
  id,
  option,
  active,
  badge,
  onChoose,
}: {
  id: string
  option: SearchOption
  active: boolean
  badge?: (s: ArmorySuggestion) => ReactNode
  onChoose: () => void
}) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      // Keeps the focus in the field: a blur would close the list before the click lands.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onChoose}
      className={clsx(
        'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm',
        active ? 'bg-gold/15 ring-1 ring-gold/50 ring-inset' : 'hover:bg-surface-3',
      )}
    >
      {option.kind === 'suggestion' ? (
        <SuggestionContent suggestion={option.suggestion} badge={badge} />
      ) : option.kind === 'lookup' ? (
        <>
          <RowGlyph>
            <SearchGlyph className="size-4" />
          </RowGlyph>
          <span className="min-w-0 flex-1 text-ink">
            Chercher « <strong className="font-semibold break-words">{displayName(option.target)}</strong> » sur l’armurerie
          </span>
        </>
      ) : (
        <>
          <RowGlyph>
            <PenGlyph className="size-4" />
          </RowGlyph>
          <span className="min-w-0 flex-1 text-ink">
            Pas dans la liste ?{' '}
            {option.prefill.name ? (
              <>
                Entrer « <strong className="font-semibold break-words">{displayName({ name: option.prefill.name, surname: option.prefill.surname || null })}</strong> » à la main
              </>
            ) : (
              'Entrer le perso à la main'
            )}
          </span>
        </>
      )}
    </li>
  )
}

function SuggestionContent({ suggestion: s, badge }: { suggestion: ArmorySuggestion; badge?: (s: ArmorySuggestion) => ReactNode }) {
  const info = s.class ? CLASSES[s.class] : null
  return (
    <>
      <WowIcon name={info?.icon ?? 'inv_misc_questionmark'} size="md" title={info?.nameFr ?? 'Classe inconnue'} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-semibold" style={s.class ? { color: classColor(s.class) } : undefined}>
          {displayName(s)}
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-muted">
          {info && <span>{info.nameFr}</span>}
          {s.level != null && (
            <>
              {info && <span aria-hidden="true">·</span>}
              <span className="tabular">niv. {s.level}</span>
            </>
          )}
          {s.inGuild && <Badge tone="gold">Guilde</Badge>}
          {s.characterId != null && !s.archived && <Badge tone="ok">Sur le site</Badge>}
          {s.archived && <Badge tone="warn">Archivé</Badge>}
          {badge?.(s)}
        </span>
      </span>
    </>
  )
}

function RowGlyph({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-md border border-line-strong bg-surface-3 text-gold">
      {children}
    </span>
  )
}

export function SearchGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false" className={clsx('shrink-0', className)}>
      <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="m13 13 4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function PenGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false" className={clsx('shrink-0', className)}>
      <path d="M13.5 3.5 16.5 6.5 7 16H4v-3l9.5-9.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}

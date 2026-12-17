// Base UI kit. Every page builds on these so the site stays consistent.

import {
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import clsx from 'clsx'

export { clsx }

// ---------------------------------------------------------------------------
// Button

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
}

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-gold text-gold-ink border-gold-strong/60 hover:bg-gold-strong shadow-[inset_0_1px_0_rgb(255_255_255/0.25)] font-semibold',
  secondary: 'bg-surface-3 text-ink border-line-strong hover:bg-[#322b21] hover:border-gold/50',
  ghost: 'bg-transparent text-ink-muted border-transparent hover:bg-surface-3 hover:text-ink',
  danger: 'bg-bad/15 text-bad border-bad/40 hover:bg-bad/25',
}

/** A button's classes, also for links that look like buttons. */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', className?: string) {
  return clsx(
    'inline-flex items-center justify-center gap-2 rounded-lg border transition-colors select-none',
    'disabled:cursor-not-allowed disabled:opacity-50',
    size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-[0.95rem]',
    buttonVariants[variant],
    className,
  )
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, size, className)}
      {...rest}
    >
      {loading ? <Spinner className="size-4" /> : icon}
      {children}
    </button>
  )
}

/** A key or a chat command to type in the game. */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-line-strong bg-surface-3 px-1.5 py-0.5 font-mono text-[0.8em] text-ink">{children}</kbd>
  )
}

// ---------------------------------------------------------------------------
// Layout pieces

export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={clsx('rounded-card border border-line bg-surface/90 shadow-lg shadow-black/20', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="font-display text-base font-semibold tracking-wide text-gold">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-ink-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={clsx('p-4 sm:p-5', bodyClassName)}>{children}</div>
    </section>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-wide text-ink sm:text-3xl">{title}</h1>
        {subtitle && <div className="mt-1 text-ink-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

type BadgeTone = 'neutral' | 'gold' | 'ok' | 'warn' | 'bad' | 'info' | 'bench'
const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-3 text-ink-muted border-line-strong',
  gold: 'bg-gold/15 text-gold-strong border-gold/40',
  ok: 'bg-ok/15 text-ok border-ok/35',
  warn: 'bg-warn/15 text-warn border-warn/35',
  bad: 'bg-bad/15 text-bad border-bad/35',
  info: 'bg-info/15 text-info border-info/35',
  bench: 'bg-bench/15 text-bench border-bench/35',
}

export function Badge({ tone = 'neutral', children, className, title }: { tone?: BadgeTone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={clsx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap', badgeTones[tone], className)}
    >
      {children}
    </span>
  )
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={clsx('animate-spin', className ?? 'size-5')} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export function Loading({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-ink-muted" role="status">
      <Spinner />
      <span>{label}</span>
    </div>
  )
}

export function EmptyState({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="font-display text-lg text-ink">{title}</p>
      {children && <div className="max-w-md text-sm text-ink-muted">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function ErrorBox({ error, className }: { error: unknown; className?: string }) {
  if (!error) return null
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div role="alert" className={clsx('rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad', className)}>
      {message}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tabs (controlled; pages map them to the URL)

/** Width of the fade at a sideways scroller's hidden end. */
const FADE_PX = 28

/**
 * Fades the ends of a sideways scroller (tab bar, wide table) that hide content, so a phone
 * shows there is more to scroll. Returns the style to put on the scroller.
 */
export function useEdgeFade(ref: RefObject<HTMLElement | null>, deps: readonly unknown[] = []): CSSProperties | undefined {
  const [hidden, setHidden] = useState({ start: false, end: false })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const start = el.scrollLeft > 2
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
      setHidden((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    // The scroller's own size, and its content's (fonts and icons arrive late).
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(el)
    if (el.firstElementChild) ro?.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', update)
      ro?.disconnect()
    }
    // The caller's deps say when its content changes.
  }, [ref, ...deps])
  if (!hidden.start && !hidden.end) return undefined
  const mask = `linear-gradient(to right, ${hidden.start ? 'transparent' : 'black'}, black ${FADE_PX}px, black calc(100% - ${FADE_PX}px), ${hidden.end ? 'transparent' : 'black'})`
  return { maskImage: mask, WebkitMaskImage: mask }
}

export interface TabItem<K extends string> {
  key: K
  label: ReactNode
  count?: number
}

export function Tabs<K extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: TabItem<K>[]
  value: K
  onChange: (key: K) => void
  className?: string
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const listRef = useRef<HTMLDivElement>(null)
  const fade = useEdgeFade(listRef, [items.length])
  // A bar wider than the screen (five tabs on a phone) scrolls sideways: keep the active tab
  // in view, clear of the faded ends, without scrolling the page itself as scrollIntoView would.
  useEffect(() => {
    const list = listRef.current
    const tab = refs.current[value]
    if (!list || !tab) return
    const outer = list.getBoundingClientRect()
    const inner = tab.getBoundingClientRect()
    if (inner.left < outer.left + FADE_PX) list.scrollLeft -= outer.left + FADE_PX - inner.left
    else if (inner.right > outer.right - FADE_PX) list.scrollLeft += inner.right - outer.right + FADE_PX
  }, [value])
  const onKeyDown = (e: React.KeyboardEvent) => {
    const idx = items.findIndex((i) => i.key === value)
    let next = -1
    if (e.key === 'ArrowRight') next = (idx + 1) % items.length
    if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length
    if (next >= 0) {
      e.preventDefault()
      const key = items[next]!.key
      onChange(key)
      refs.current[key]?.focus()
    }
  }
  return (
    <div
      ref={listRef}
      role="tablist"
      onKeyDown={onKeyDown}
      className={clsx('scrollbar-thin -mx-1 flex gap-1 overflow-x-auto border-b border-line px-1', className)}
      style={fade}
    >
      {items.map((item) => {
        const active = item.key === value
        return (
          <button
            key={item.key}
            ref={(el) => {
              refs.current[item.key] = el
            }}
            role="tab"
            type="button"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.key)}
            className={clsx(
              'relative -mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors',
              active ? 'border-gold text-gold-strong' : 'border-transparent text-ink-muted hover:text-ink',
            )}
          >
            {item.label}
            {item.count != null && (
              <span className={clsx('rounded px-1.5 text-xs tabular', active ? 'bg-gold/20' : 'bg-surface-3')}>{item.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Modal (native <dialog>: focus trap, Escape and backdrop handled by the browser)

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Set when the pointer went down on the backdrop: a text selection that starts in a field
  // and ends outside also "clicks" the backdrop, and must not close the modal.
  const downOnBackdrop = useRef(false)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      // showModal() focuses the first focusable element (the close button), and React's autoFocus
      // ran before the dialog opened: focus the field marked data-autofocus instead.
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    }
    if (!open && d.open) d.close()
  }, [open])
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onPointerDown={(e) => {
        downOnBackdrop.current = e.target === ref.current
      }}
      onClick={(e) => {
        const fromBackdrop = downOnBackdrop.current
        downOnBackdrop.current = false
        if (fromBackdrop && e.target === ref.current) onClose()
      }}
      className={clsx(
        'm-auto w-[calc(100%-1.5rem)] rounded-card border border-line-strong bg-surface p-0 text-ink shadow-2xl shadow-black/60',
        'max-h-[calc(100dvh-2rem)] backdrop:bg-black/70',
        widths[size],
      )}
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
            <h2 id={titleId} className="font-display text-lg font-semibold tracking-wide text-gold">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-surface-3 hover:text-ink"
            >
              <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <div className="scrollbar-thin overflow-y-auto px-5 py-4">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  )
}

// ---------------------------------------------------------------------------
// Form controls

const controlClass =
  'rounded-lg border border-line-strong bg-surface-2 px-3 text-ink placeholder:text-ink-faint transition-colors hover:border-[#5d4f3a] focus:border-gold focus:outline-none disabled:opacity-60 aria-[invalid=true]:border-bad'

/** Full width unless the caller sets a width (w-*), which Tailwind's class order could not override. */
function width(className: string | undefined): string {
  return className && /(^|\s)w-/.test(className) ? '' : 'w-full'
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
  htmlFor,
}: {
  label: ReactNode
  hint?: ReactNode
  error?: ReactNode
  children: ReactNode
  className?: string
  htmlFor?: string
}) {
  const id = useId()
  const hintId = hint && !error ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = errorId ?? hintId
  // Screen readers announce the hint or the error with the control.
  const control =
    describedBy && isValidElement(children)
      ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string; 'aria-invalid'?: boolean }>, {
          'aria-describedby': describedBy,
          ...(error ? { 'aria-invalid': true } : {}),
        })
      : children
  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
        {label}
      </label>
      {control}
      {hintId && (
        <p id={hintId} className="text-xs text-ink-faint">
          {hint}
        </p>
      )}
      {errorId && (
        <p id={errorId} className="text-xs text-bad">
          {error}
        </p>
      )}
    </div>
  )
}

export function Input({ className, autoFocus, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={clsx(controlClass, width(className), 'h-10', className)}
      autoFocus={autoFocus}
      data-autofocus={autoFocus ? '' : undefined}
      {...rest}
    />
  )
}

export function Select({ className, children, autoFocus, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={clsx(controlClass, width(className), 'h-10 cursor-pointer pr-8', className)}
      autoFocus={autoFocus}
      data-autofocus={autoFocus ? '' : undefined}
      {...rest}
    >
      {children}
    </select>
  )
}

export function Textarea({ className, autoFocus, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={clsx(controlClass, width(className), 'min-h-24 py-2', className)}
      autoFocus={autoFocus}
      data-autofocus={autoFocus ? '' : undefined}
      {...rest}
    />
  )
}

export function Checkbox({ label, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className={clsx('inline-flex cursor-pointer items-center gap-2 text-sm text-ink', className)}>
      <input type="checkbox" className="size-4 accent-gold" {...rest} />
      {label}
    </label>
  )
}

/** Segmented control: a row of mutually exclusive buttons. */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  className,
  ariaLabel,
}: {
  options: { key: K; label: ReactNode; tone?: string; title?: string }[]
  value: K | null
  onChange: (key: K) => void
  className?: string
  ariaLabel?: string
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const current = options.findIndex((o) => o.key === value)
  // Radio group keyboard pattern: one tab stop, arrows move and select.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step || options.length === 0) return
    e.preventDefault()
    const next = ((current < 0 ? 0 : current + step) + options.length) % options.length
    onChange(options[next]!.key)
    refs.current[next]?.focus()
  }
  return (
    <div role="radiogroup" aria-label={ariaLabel} onKeyDown={onKeyDown} className={clsx('flex flex-wrap gap-1.5', className)}>
      {options.map((o, i) => {
        const active = o.key === value
        return (
          <button
            key={o.key}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active || (current < 0 && i === 0) ? 0 : -1}
            title={o.title}
            onClick={() => onChange(o.key)}
            className={clsx(
              'rounded-lg border px-3 py-2 text-sm font-medium transition-colors',
              active ? (o.tone ?? 'border-gold bg-gold/15 text-gold-strong') : 'border-line-strong bg-surface-2 text-ink-muted hover:text-ink',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Inline confirmation ("Supprimer ?" → Oui / Non)

export function ConfirmButton({
  onConfirm,
  children,
  confirmLabel = 'Confirmer',
  cancelLabel = 'Annuler',
  question = 'Sûr ?',
  variant = 'danger',
  size = 'sm',
  loading,
}: {
  onConfirm: () => void
  children: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  question?: string
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
}) {
  const [asking, setAsking] = useState(false)
  if (!asking)
    return (
      <Button variant={variant} size={size} onClick={() => setAsking(true)} loading={loading}>
        {children}
      </Button>
    )
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <span className="text-ink-muted">{question}</span>
      <Button
        variant={variant}
        size={size}
        onClick={() => {
          setAsking(false)
          onConfirm()
        }}
      >
        {confirmLabel}
      </Button>
      <Button variant="ghost" size={size} onClick={() => setAsking(false)}>
        {cancelLabel}
      </Button>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Toasts

interface Toast {
  id: number
  tone: 'ok' | 'bad' | 'info'
  message: string
}

const ToastContext = createContext<{ push: (tone: Toast['tone'], message: string) => void } | null>(null)

/**
 * How long a toast stays: errors longer, and a long message long enough to be read (up to
 * 10 s), e.g. "the Discord announcement stayed, remove it by hand".
 */
export function toastDuration(tone: 'ok' | 'bad' | 'info', message: string): number {
  return Math.max(tone === 'bad' ? 6000 : 3500, Math.min(10_000, 1500 + message.length * 60))
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  const push = useCallback((tone: Toast['tone'], message: string) => {
    const id = nextId.current++
    setToasts((t) => [...t.slice(-3), { id, tone, message }])
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), toastDuration(tone, message))
  }, [])
  const value = useMemo(() => ({ push }), [push])
  // The stack is a manual popover: showing it again puts it in the top layer above any open
  // modal dialog, which would otherwise dim and cover it.
  const stackRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = stackRef.current
    if (!el || typeof el.showPopover !== 'function') return
    try {
      if (el.matches(':popover-open')) el.hidePopover()
      if (toasts.length > 0) el.showPopover()
    } catch {
      // Popover API missing or element detached: the stack stays a normal fixed element.
    }
  }, [toasts])
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        ref={stackRef}
        popover="manual"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-auto bottom-4 z-50 m-0 flex h-auto w-full max-w-none flex-col items-center gap-2 overflow-visible border-0 bg-transparent p-0 px-4 text-ink"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={clsx(
              'pointer-events-auto max-w-md rounded-lg border px-4 py-2.5 text-sm shadow-xl shadow-black/40 backdrop-blur',
              t.tone === 'ok' && 'border-ok/40 bg-[#132015]/95 text-ok',
              t.tone === 'bad' && 'border-bad/40 bg-[#241210]/95 text-bad',
              t.tone === 'info' && 'border-line-strong bg-surface-2/95 text-ink',
            )}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast outside ToastProvider')
  return useMemo(
    () => ({
      ok: (m: string) => ctx.push('ok', m),
      error: (e: unknown) => ctx.push('bad', e instanceof Error ? e.message : String(e)),
      info: (m: string) => ctx.push('info', m),
    }),
    [ctx],
  )
}

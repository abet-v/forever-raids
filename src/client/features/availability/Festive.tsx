// Christmas look of the availability page during the holidays (FESTIVE_SEASONS in week.ts): a
// banner with snow on its edge and a string of lights instead of the plain page header, and snow
// falling over the page. Decorative only: hidden from screen readers, never in the way of a tap,
// and no falling snow for people who ask for less motion.

import type { CSSProperties, ReactNode } from 'react'
import { clsx } from '../../components/ui.tsx'
import type { HolidayWeek } from './week.ts'

// Christmas colours live here, not in the design tokens: they decorate this banner and nothing else.
const BERRY = '#d0473f'
const LEAF = '#3f8f5a'
const LEAF_VEIN = '#2b6640'
const SPARK = '#f1c96b'
const NIGHT = '#67aee6'
const BULBS = [SPARK, BERRY, '#5fae6e', NIGHT]

/** Bulbs along the wire: fewer on phones (every other one is hidden). */
const BULB_COUNT = 16
/** The wire sags between hooks, three bulbs per sag. */
const sag = (x: number) => 6 + 9 * Math.abs(Math.sin((x * BULB_COUNT * Math.PI) / 3))

/** Same numbers on every render, so the snow and the snow cap do not jump about. */
function seeded(seed: number) {
  let n = seed
  return () => {
    n = (n * 16807) % 2147483647
    return (n - 1) / 2147483646
  }
}

/** The page-wide snowfall: dots of every size and, now and then, a real six-branch flake. */
const SNOWFALL = (() => {
  const rand = seeded(1225)
  return Array.from({ length: 56 }, (_, i) => ({
    left: rand() * 100,
    size: 2.5 + rand() * 4.5,
    glyph: i % 7 === 3,
    duration: 11 + rand() * 13,
    delay: -rand() * 24,
    drift: (rand() - 0.5) * 90,
    sway: 1.8 + rand() * 2.4,
    opacity: 0.4 + rand() * 0.45,
  }))
})()

/** Snow piled along the banner's top edge: bumps of uneven width and depth, in a 100 × 12 box. */
const SNOW_CAP = (() => {
  const rand = seeded(2412)
  let d = 'M0 0H100V6'
  let x = 100
  while (x > 0) {
    const w = Math.min(x, 3 + rand() * 5)
    const depth = 5 + rand() * 3
    d += `Q${(x - w / 2).toFixed(2)} ${(depth + 3 + rand() * 3).toFixed(2)} ${(x - w).toFixed(2)} ${depth.toFixed(2)}`
    x -= w
  }
  return `${d}V0Z`
})()

function Lights() {
  const points = Array.from({ length: 97 }, (_, i) => `${(i / 96) * 100},${sag(i / 96).toFixed(2)}`)
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 h-7" aria-hidden="true">
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="absolute inset-0 size-full">
        <polyline points={points.join(' ')} fill="none" stroke="#4f4331" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
      </svg>
      {Array.from({ length: BULB_COUNT }, (_, i) => {
        const x = (i + 0.5) / BULB_COUNT
        const color = BULBS[i % BULBS.length]!
        return (
          <span
            key={i}
            className={clsx('festive-bulb absolute h-2.5 w-2 -translate-x-1/2 rounded-full', i % 2 === 1 && 'hidden sm:block')}
            style={{
              left: `${x * 100}%`,
              top: `${sag(x) + 1}px`,
              background: color,
              boxShadow: `0 0 6px 1px ${color}`,
              animationDelay: `${(i % 5) * -0.55}s`,
            }}
          />
        )
      })}
    </div>
  )
}

function SnowCap() {
  return (
    <svg
      viewBox="0 0 100 12"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-4 w-full drop-shadow-[0_2px_2px_rgb(0_0_0/0.35)]"
      aria-hidden="true"
      focusable="false"
    >
      <path d={SNOW_CAP} fill="#f4f0e7" />
    </svg>
  )
}

/**
 * Snow falling over the whole page, above the content but under dialogs and toasts, and never in
 * the way of a tap. Half the flakes on phones.
 */
export function Snowfall() {
  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden="true">
      {SNOWFALL.map((f, i) => (
        <span
          key={i}
          className={clsx('festive-fall', i % 2 === 1 && 'max-sm:hidden')}
          style={
            {
              left: `${f.left}%`,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              '--festive-drift': `${f.drift.toFixed(1)}px`,
            } as CSSProperties
          }
        >
          <span className="festive-sway" style={{ animationDuration: `${f.sway}s`, opacity: f.opacity }}>
            {f.glyph ? (
              <Snowflake className="size-3.5 text-[#f4f0e7]" />
            ) : (
              <span className="festive-dot" style={{ width: f.size, height: f.size }} />
            )}
          </span>
        </span>
      ))}
    </div>
  )
}

/** A sprig of holly: two spiky leaves and three berries. */
export function Holly({ className }: { className?: string }) {
  const leaf = 'M0 0 L2 1.6 L4 4.2 L6 2.6 L8 4.6 L10 2.6 L12 4.2 L14 1.8 L16.5 0 L14 -1.8 L12 -4.2 L10 -2.6 L8 -4.6 L6 -2.6 L4 -4.2 L2 -1.6 Z'
  return (
    <svg viewBox="0 0 40 36" className={className} aria-hidden="true" focusable="false">
      {[-152, -28].map((angle) => (
        <g key={angle} transform={`translate(20 22) rotate(${angle})`}>
          <path d={leaf} fill={LEAF} stroke={LEAF} strokeWidth="0.8" strokeLinejoin="round" />
          <path d="M0.5 0 H15" stroke={LEAF_VEIN} strokeWidth="0.9" strokeLinecap="round" />
        </g>
      ))}
      {[
        [16.5, 24],
        [23.5, 24],
        [20, 28.5],
      ].map(([cx, cy]) => (
        <g key={`${cx}-${cy}`}>
          <circle cx={cx} cy={cy} r="3.3" fill={BERRY} />
          <circle cx={cx! - 1} cy={cy! - 1.1} r="0.9" fill="#f3a093" />
        </g>
      ))}
    </svg>
  )
}

/** Two bursts of fireworks, gold and blue: the New Year week's mark. */
export function Fireworks({ className }: { className?: string }) {
  const burst = (cx: number, cy: number, r: number, rays: number, color: string) =>
    Array.from({ length: rays }, (_, i) => {
      const a = (i / rays) * Math.PI * 2 - Math.PI / 2
      const p = (k: number) => `${(cx + Math.cos(a) * r * k).toFixed(2)} ${(cy + Math.sin(a) * r * k).toFixed(2)}`
      const [tx, ty] = p(1.25).split(' ')
      return (
        <g key={`${cx}-${i}`}>
          <path d={`M${p(0.4)}L${p(1)}`} stroke={color} strokeWidth="1.7" strokeLinecap="round" />
          <circle cx={tx} cy={ty} r="1" fill={color} />
        </g>
      )
    })
  return (
    <svg viewBox="0 0 40 36" className={className} aria-hidden="true" focusable="false">
      {burst(15, 15, 10, 10, SPARK)}
      {burst(31, 25, 5.5, 8, NIGHT)}
      <circle cx="15" cy="15" r="1.6" fill={SPARK} />
      <circle cx="31" cy="25" r="1.1" fill={NIGHT} />
    </svg>
  )
}

/**
 * How a week shows on the page, so the two weeks side by side in time never look alike: red and
 * holly for Christmas week, night blue and fireworks for New Year's, the plain look otherwise.
 * Literal class names, for Tailwind to find them.
 */
export interface WeekLook {
  /** The week's banner: left edge and tint. */
  banner: string
  /** The week's cards: top edge. */
  card: string
  /** The week's name. */
  name: string
  /** The chip that leads to the week. */
  chip: string
  icon: (className: string) => ReactNode
}

export function weekLook(kind: HolidayWeek | null): WeekLook {
  if (kind === 'christmas')
    return {
      banner: 'border-l-[#d0473f] bg-[#d0473f]/10',
      card: 'border-t-2 border-t-[#d0473f]',
      name: 'text-[#ef8075]',
      chip: 'border-[#d0473f]/60 bg-[#d0473f]/10 hover:bg-[#d0473f]/20',
      icon: (className) => <Holly className={className} />,
    }
  if (kind === 'newyear')
    return {
      banner: 'border-l-[#67aee6] bg-[#67aee6]/10',
      card: 'border-t-2 border-t-[#67aee6]',
      name: 'text-[#8fc6f0]',
      chip: 'border-[#67aee6]/60 bg-[#67aee6]/10 hover:bg-[#67aee6]/20',
      icon: (className) => <Fireworks className={className} />,
    }
  return {
    banner: 'border-l-gold/70 bg-surface/90',
    card: '',
    name: 'text-gold',
    chip: 'border-line-strong bg-surface-2 hover:bg-surface-3',
    icon: () => null,
  }
}

/** A six-branch snowflake, for small festive marks. */
export function Snowflake({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={clsx('inline-block shrink-0', className ?? 'size-4')}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title && <title>{title}</title>}
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        {[0, 60, 120].map((a) => (
          <g key={a} transform={`rotate(${a} 10 10)`}>
            <path d="M10 2.5v15" />
            <path d="M7.6 4.3 10 6.2l2.4-1.9M7.6 15.7 10 13.8l2.4 1.9" />
          </g>
        ))}
      </g>
    </svg>
  )
}

/** The page header in Christmas dress: title, subtitle, snow on the edge and lights under it. */
export function FestiveBanner({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="relative mb-6 overflow-hidden rounded-card border border-line bg-surface/90 px-4 pt-10 pb-5 shadow-lg shadow-black/20 sm:px-6">
      <SnowCap />
      <Lights />
      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <Holly className="mt-0.5 h-9 w-10 shrink-0" />
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold tracking-wide text-ink sm:text-3xl">{title}</h1>
            {subtitle && <div className="mt-1 text-ink-muted">{subtitle}</div>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}

// Top of the character panel: identity, specs, level, item level, Discord link and outside links.

import type { ReactNode } from 'react'
import { Link } from 'wouter'
import { armoryUrl, raiderIoUrl, warcraftLogsUrl } from '../../../shared/armory.ts'
import { CLASSES } from '../../../shared/game/classes.ts'
import { SPECS } from '../../../shared/game/specs.ts'
import type { CharacterDetail, PublicConfig } from '../../../shared/types.ts'
import { Badge } from '../../components/ui.tsx'
import { classColor, ClassIcon, RoleIcon, SpecIcon } from '../../components/wow.tsx'
import { DiscordGlyph, discordLinkText, ExternalLink, buttonLinkClass } from './bits.tsx'
import { formatIlvl } from './gear.ts'

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-ink-faint">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  )
}

export function CharacterHeader({
  character,
  config,
  headingLevel,
  pageHref,
  onNavigate,
}: {
  character: CharacterDetail
  config: PublicConfig | null
  headingLevel: 1 | 2 | 3
  /** Link to the full page, shown in the drawer. */
  pageHref?: string
  onNavigate?: () => void
}) {
  const c = character
  const Heading = `h${headingLevel}` as const
  const spec = SPECS[c.spec]
  const offspec = c.offspec ? SPECS[c.offspec] : null
  const region = config?.region ?? 'eu'
  const armory = armoryUrl(c.name, c.surname, region)
  const ruleset = config?.armory.ruleset ?? 'normal'
  const raiderIo = raiderIoUrl(c.name, c.surname, region, ruleset)
  const warcraftLogs = warcraftLogsUrl(c.name, c.surname, region, ruleset)
  const linked = !!c.discordUserId

  // Grid: the icon sits beside the name and specs; facts and links take the full width on
  // phones and line up under the name from the sm breakpoint.
  return (
    <header className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3 sm:gap-y-0">
      <span className="row-span-2 sm:row-span-4">
        <ClassIcon cls={c.class} size="xl" />
      </span>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <Heading
          className="min-w-0 font-display text-xl leading-tight font-semibold tracking-wide break-words sm:text-3xl"
          style={{ color: classColor(c.class) }}
        >
          {c.name}
          {c.surname && (
            <>
              {' '}
              <span className="text-ink-muted">{c.surname}</span>
            </>
          )}
        </Heading>
        {c.archived && <Badge tone="warn">Archivé</Badge>}
      </div>
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted sm:mt-1">
        <span style={{ color: classColor(c.class) }}>{CLASSES[c.class].nameFr}</span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5 text-ink">
          <SpecIcon spec={c.spec} size="xs" />
          {spec?.nameFr ?? c.spec}
          {spec && <RoleIcon role={spec.role} className="size-3.5" />}
        </span>
        {offspec && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              offspec
              <SpecIcon spec={offspec.key} size="xs" />
              {offspec.nameFr}
              <RoleIcon role={offspec.role} className="size-3.5" />
            </span>
          </>
        )}
      </p>
      <dl className="col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-sm sm:col-span-1 sm:col-start-2 sm:mt-2">
        <Fact label="Race">{c.race ?? '–'}</Fact>
        <Fact label="Niveau">{c.level ?? '–'}</Fact>
        <Fact label="ilvl">
          <span className="tabular">{formatIlvl(c.ilvl)}</span>
        </Fact>
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">Discord</dt>
          <dd className={linked ? 'flex items-center gap-1.5 text-info' : 'flex items-center gap-1.5 text-ink-faint'}>
            <DiscordGlyph className="size-4" />
            {discordLinkText(linked, c.discordName)}
          </dd>
        </div>
      </dl>
      <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:col-start-2 sm:mt-3">
        {armory && <ExternalLink href={armory}>Armurerie</ExternalLink>}
        {raiderIo && <ExternalLink href={raiderIo}>Raider.IO</ExternalLink>}
        {warcraftLogs && <ExternalLink href={warcraftLogs}>Warcraft Logs</ExternalLink>}
        {!c.surname && (
          <p className="text-xs text-ink-faint">Ajoute son nom de famille pour les liens armurerie, Raider.IO et Warcraft Logs.</p>
        )}
        {pageHref && (
          <Link href={pageHref} onClick={onNavigate} className={`${buttonLinkClass} ml-auto`}>
            Ouvrir la fiche
          </Link>
        )}
      </div>
    </header>
  )
}

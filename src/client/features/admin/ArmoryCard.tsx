// Where gear refreshes come from, and the in-game add-on for everything else.

import type { PublicConfig } from '../../../shared/types.ts'
import { Badge, Card, clsx } from '../../components/ui.tsx'
import { ADDON_NAME, ADDON_URL, ADDON_ZIP_NAME } from '../addon/addon.ts'
import { buttonLinkClass } from '../character/bits.tsx'
import { AddonSteps } from '../character/GearImport.tsx'

type SourceKey = NonNullable<PublicConfig['armory']['source']> | 'off'

const SOURCES: { key: SourceKey; label: string; text: string }[] = [
  {
    key: 'battlenet',
    label: 'Battle.net',
    text: 'L’API officielle de Blizzard : le stuff suit le jeu à chaque déconnexion, si le joueur autorise les sites communautaires dans ses réglages Battle.net.',
  },
  {
    key: 'raiderio',
    label: 'Raider.IO',
    text: 'Aucune clé à configurer, mais ses données peuvent avoir plusieurs jours de retard.',
  },
  {
    key: 'off',
    label: 'Désactivée',
    text: 'Pas d’actualisation automatique : chacun importe son stuff depuis le jeu avec l’add-on.',
  },
]

export function ArmoryCard({ armory }: { armory: PublicConfig['armory'] }) {
  const current: SourceKey = armory.enabled && armory.source ? armory.source : 'off'
  const label = SOURCES.find((s) => s.key === current)?.label ?? 'Désactivée'
  return (
    <Card title="Armurerie" subtitle="D’où vient le stuff quand on clique sur « Actualiser depuis l’armurerie »." actions={<Badge tone="gold">{label}</Badge>}>
      <ul className="flex flex-col gap-2">
        {SOURCES.map((s) => {
          const active = s.key === current
          return (
            <li
              key={s.key}
              className={clsx(
                'rounded-lg border px-3 py-2.5 text-sm',
                active ? 'border-gold/45 bg-gold/10' : 'border-line bg-surface-2/50 text-ink-muted',
              )}
            >
              <p className="flex flex-wrap items-center gap-2">
                <span className={clsx('font-semibold', active ? 'text-gold-strong' : 'text-ink')}>{s.label}</span>
                {active && <Badge tone="gold">source actuelle</Badge>}
              </p>
              <p className="mt-0.5">{s.text}</p>
            </li>
          )
        })}
      </ul>
      {current !== 'battlenet' && (
        <p className="mt-3 text-sm text-ink-faint">
          Pour passer sur Battle.net, crée un client sur develop.battle.net puis ajoute les secrets{' '}
          <code className="rounded bg-surface-3 px-1 text-ink-muted">BNET_CLIENT_ID</code> et{' '}
          <code className="rounded bg-surface-3 px-1 text-ink-muted">BNET_CLIENT_SECRET</code>.
        </p>
      )}

      <div className="mt-5 border-t border-line pt-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold tracking-wider text-gold uppercase">Add-on {ADDON_NAME}</h3>
          <a href={ADDON_URL} download className={buttonLinkClass}>
            Télécharger {ADDON_ZIP_NAME}
          </a>
        </div>
        <p className="mb-3 text-sm text-ink-muted">
          Marche toujours, même avec un profil privé. À partager sur Discord pour que chacun mette son stuff à jour :
        </p>
        <AddonSteps lastStep="Sur le site, ouvre ta fiche (Roster, puis ton perso), onglet Stuff, « Importer depuis le jeu », et colle le code." />
      </div>
    </Card>
  )
}

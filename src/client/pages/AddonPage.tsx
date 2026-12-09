// /addon: download and install the in-game add-on, and what it does for raiders and for the
// master looter.

import type { ReactNode } from 'react'
import { Link } from 'wouter'
import { Card, Kbd, PageHeader, buttonClass } from '../components/ui.tsx'
import {
  ADDON_FOLDER,
  ADDON_NAME,
  ADDON_RELEASES_URL,
  ADDON_URL,
  ADDON_VERSION,
  ADDON_ZIP_NAME,
  OLD_ADDON_NAME,
} from '../features/addon/addon.ts'
import { ExternalLink } from '../features/character/bits.tsx'

const linkClass = 'font-medium text-gold underline-offset-4 hover:text-gold-strong hover:underline'

export default function AddonPage() {
  return (
    <>
      <PageHeader
        title={ADDON_NAME}
        subtitle="L’add-on de la guilde pour WoW Forever. Il donne le code de ton perso pour le site et gère les jets de butin en raid."
        actions={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <a href={ADDON_URL} download className={buttonClass('primary')}>
              <DownloadIcon />
              Télécharger {ADDON_ZIP_NAME}
            </a>
            {ADDON_VERSION && <span className="text-sm text-ink-faint">version {ADDON_VERSION}</span>}
          </div>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card title="Installation" subtitle="Une fois suffit, il sert pour tous tes persos.">
          <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm text-ink-muted marker:text-gold">
            <li>
              <a href={ADDON_URL} download className={linkClass}>
                Télécharge {ADDON_ZIP_NAME}
              </a>
              .
            </li>
            <li>
              Dézippe-le dans <Path>{ADDON_FOLDER}</Path>. Le zip contient déjà le dossier {ADDON_NAME}. À la fin, le fichier{' '}
              <Path>{`AddOns/${ADDON_NAME}/${ADDON_NAME}.toc`}</Path> doit exister. Si tu as un dossier {ADDON_NAME} dans un
              autre («&nbsp;Extraire tout&nbsp;» de Windows en ajoute un), garde celui de l’intérieur.
            </li>
            <li>Relance le jeu. Sur l’écran des personnages, le bouton AddOns doit montrer «&nbsp;{ADDON_NAME}&nbsp;», coché.</li>
          </ol>
          <h3 className="mt-5 font-display text-sm font-semibold tracking-wider text-gold uppercase">Mise à jour</h3>
          <p className="mt-1.5 text-sm text-ink-muted">
            Remplace le dossier {ADDON_NAME} par celui du nouveau zip, puis relance le jeu. Tes réglages restent, le jeu les
            garde ailleurs.
          </p>
          <p className="mt-2 text-sm text-ink-muted">
            Jusqu’à la version 2.0.0, l’add-on s’appelait {OLD_ADDON_NAME}. Si ce dossier est encore dans AddOns, supprime-le.
          </p>
        </Card>

        <div className="flex flex-col gap-6">
          <Card title="Pour tout le monde">
            <Uses>
              <li>
                <Kbd>/fraid</Kbd> affiche le code de ton perso (stuff et talents). Copie-le avec <Kbd>Ctrl+C</Kbd>, puis colle-le
                sur ta fiche (<Link href="/roster" className={linkClass}>Roster</Link>, ton perso, onglet Stuff, «&nbsp;Importer
                depuis le jeu&nbsp;»).
              </li>
              <li>
                Quand le maître du butin lance un jet, une fenêtre Besoin / Second / Passer s’ouvre. Un clic et l’add-on lance le
                bon dé pour toi. Sans l’add-on, un <Kbd>/roll</Kbd> marche aussi.
              </li>
            </Uses>
          </Card>

          <Card
            title="Pour le maître du butin"
            subtitle="En mode de butin «&nbsp;Maître du butin&nbsp;». Le chef de raid et ses assistants peuvent aussi lancer les jets."
          >
            <p className="text-sm text-ink-muted">
              Tout se passe dans la fenêtre «&nbsp;Butin du raid&nbsp;». Elle s’ouvre toute seule quand tu ouvres le corps d’un
              boss, ou avec <Kbd>/butin</Kbd>.
            </p>
            <dl className="mt-4 flex flex-col gap-3 text-sm">
              <Part label="À distribuer">
                Les objets du boss. «&nbsp;Jet&nbsp;» annonce le jet en raid, lit les dés et classe Besoin avant Second, puis tu
                attribues en un clic. «&nbsp;Donner…&nbsp;» donne sans jet. L’objet part du corps directement chez le gagnant.
              </Part>
              <Part label="À échanger">
                Les objets gagnés qui sont dans tes sacs. Quand le gagnant ouvre l’échange, l’add-on y pose ses objets.
              </Part>
              <Part label="Attribués">Tout ce qui a été donné dans la soirée, avec le dé du gagnant.</Part>
              <Part label="Réservations">
                Colle l’export «&nbsp;Gargul&nbsp;» de softres.it (<Kbd>/butin sr</Kbd>). Sur un objet réservé, seuls les
                réservataires lancent les dés.
              </Part>
              <Part label="Exporter">
                Le code à coller sur le site, dans l’onglet Butin du raid (<Kbd>/butin export</Kbd>).
              </Part>
            </dl>
            <p className="mt-4 text-sm text-ink-muted">
              <Kbd>Alt+clic</Kbd> sur un objet prépare aussi son jet. <Kbd>/butin aide</Kbd> liste toutes les commandes.
            </p>
          </Card>
        </div>
      </div>

      <p className="mt-6 text-sm text-ink-faint">
        Les anciennes versions et le code de l’add-on sont sur{' '}
        <ExternalLink href={ADDON_RELEASES_URL} className="inline-flex items-center gap-1 text-gold underline-offset-4 hover:underline">
          GitHub
        </ExternalLink>
        .
      </p>
    </>
  )
}

function Uses({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col gap-3 text-sm leading-relaxed text-ink-muted">{children}</ul>
}

function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="font-semibold text-ink">{label}</dt>
      <dd className="mt-0.5 leading-relaxed text-ink-muted">{children}</dd>
    </div>
  )
}

function Path({ children }: { children: string }) {
  return <code className="rounded bg-surface-3 px-1 py-0.5 text-xs wrap-anywhere text-ink">{children}</code>
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-4">
      <path
        d="M10 3.5v8.5m0 0-3.25-3.25M10 12l3.25-3.25M4 13.5v1.25A1.75 1.75 0 0 0 5.75 16.5h8.5A1.75 1.75 0 0 0 16 14.75V13.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

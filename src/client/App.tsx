import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, Route, Switch, useLocation } from 'wouter'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError, qk, useCharacters, useConfig, useLiveUpdates } from './api.ts'
import { Button, clsx, EmptyState, ErrorBox, Field, Input, Loading, Modal, useToast } from './components/ui.tsx'
import { CharacterName, ClassIcon } from './components/wow.tsx'
import { setMe, useMe } from './lib/identity.ts'
import { PageBoundary } from './components/ErrorBoundary.tsx'
import { RefreshError } from './features/raid/RaidBits.tsx'
import { EMPTY_FILTERS, filterRoster } from './features/character/roster.ts'
import { Snowflake } from './features/availability/Festive.tsx'
import { isFestive } from './features/availability/week.ts'

const RaidsPage = lazy(() => import('./pages/RaidsPage.tsx'))
const RaidPage = lazy(() => import('./pages/RaidPage.tsx'))
const HistoryPage = lazy(() => import('./pages/HistoryPage.tsx'))
const RosterPage = lazy(() => import('./pages/RosterPage.tsx'))
const CharacterPage = lazy(() => import('./pages/CharacterPage.tsx'))
const AdminPage = lazy(() => import('./pages/AdminPage.tsx'))
const LootPage = lazy(() => import('./pages/LootPage.tsx'))
const AddonPage = lazy(() => import('./pages/AddonPage.tsx'))
const AvailabilityPage = lazy(() => import('./pages/AvailabilityPage.tsx'))

const NAV = [
  { href: '/', label: 'Raids', match: (p: string) => p === '/' || p.startsWith('/raids') },
  { href: '/dispos', label: 'Dispos', match: (p: string) => p.startsWith('/dispos') },
  { href: '/historique', label: 'Historique', match: (p: string) => p.startsWith('/historique') },
  { href: '/butin', label: 'Butin', match: (p: string) => p.startsWith('/butin') },
  { href: '/roster', label: 'Roster', match: (p: string) => p.startsWith('/roster') || p.startsWith('/persos') },
  { href: '/addon', label: 'Add-on', match: (p: string) => p.startsWith('/addon') },
]

export default function App() {
  const config = useConfig()
  const [location] = useLocation()
  const role = config.data?.role ?? null
  const gated = !!config.data?.memberCodeRequired && role == null
  useLiveUpdates(!!config.data && !gated)

  useEffect(() => {
    if (config.data) document.title = `Raids · ${config.data.guildName}`
  }, [config.data])

  // A failed background refetch keeps the site up with what it already knows (banner below):
  // the full-page error is only for a first load that failed.
  if (!config.data) {
    if (config.isError)
      return (
        <div className="mx-auto max-w-md p-6">
          <ErrorBox error={config.error} />
        </div>
      )
    return <Loading label="Connexion à la guilde…" />
  }
  if (gated) return <GuildGate guildName={config.data.guildName} />

  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-16 sm:px-6">
        {config.isError && <RefreshError error={config.error} onRetry={() => void config.refetch()} className="mb-4" />}
        <PageBoundary resetKey={location}>
        <Suspense fallback={<Loading />}>
          <Switch>
            <Route path="/" component={RaidsPage} />
            <Route path="/raids/:id/:tab?" component={RaidPage} />
            <Route path="/dispos/:tab?" component={AvailabilityPage} />
            <Route path="/historique" component={HistoryPage} />
            <Route path="/butin" component={LootPage} />
            <Route path="/roster" component={RosterPage} />
            <Route path="/persos/:id" component={CharacterPage} />
            <Route path="/addon" component={AddonPage} />
            <Route path="/reglages" component={AdminPage} />
            <Route>
              <EmptyState title="Page introuvable" action={<Link href="/" className="text-gold hover:underline">Retour aux raids</Link>}>
                Ce lien ne mène nulle part.
              </EmptyState>
            </Route>
          </Switch>
        </Suspense>
        </PageBoundary>
      </main>
      <footer className="border-t border-line px-4 py-4 text-center text-xs text-ink-faint">
        {config.data.guildName} · WoW Forever · {config.data.faction} · icônes et infobulles Wowhead
      </footer>
    </div>
  )
}

function Header() {
  const config = useConfig().data!
  const [location] = useLocation()
  const officer = config.role === 'officer'
  const [loginOpen, setLoginOpen] = useState(false)
  const [whoOpen, setWhoOpen] = useState(false)
  const qc = useQueryClient()
  const toast = useToast()

  const logout = async () => {
    try {
      await api.logout()
      await qc.invalidateQueries({ queryKey: qk.config })
      toast.info('Déconnecté')
    } catch (e) {
      toast.error(e)
    }
  }

  const nav = officer ? [...NAV, { href: '/reglages', label: 'Réglages', match: (p: string) => p.startsWith('/reglages') }] : NAV
  // During the holidays the availability page wears its Christmas look: a snowflake points to it.
  const festive = isFestive(Date.now())

  return (
    <header data-sticky-header="" className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="size-8" />
          <span className="truncate font-display text-lg font-semibold tracking-wider text-gold">{config.guildName}</span>
        </Link>
        <nav className="order-3 -mx-1 flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto" aria-label="Navigation">
          {nav.map((item) => {
            const active = item.match(location)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={clsx(
                  'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
                  active ? 'bg-gold/15 text-gold-strong' : 'text-ink-muted hover:bg-surface-3 hover:text-ink',
                )}
              >
                {item.label}
                {festive && item.href === '/dispos' && <Snowflake className="size-3.5 text-gold" />}
              </Link>
            )
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <MeChip onClick={() => setWhoOpen(true)} />
          {officer ? (
            <Button size="sm" variant="ghost" onClick={logout} title="Se déconnecter du mode officier">
              Officier · quitter
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setLoginOpen(true)}>
              Officier
            </Button>
          )}
        </div>
      </div>
      <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} />
      <WhoAmIModal open={whoOpen} onClose={() => setWhoOpen(false)} />
    </header>
  )
}

function MeChip({ onClick }: { onClick: () => void }) {
  const meId = useMe()
  const characters = useCharacters()
  const me = characters.data?.find((c) => c.id === meId)
  return (
    <button
      type="button"
      onClick={onClick}
      title="Choisir ton personnage sur cet appareil"
      className="flex h-8 max-w-44 items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-2 text-sm hover:border-gold/50"
    >
      {me ? (
        <CharacterName character={me} isStatic showIcon />
      ) : (
        <span className="text-ink-muted">Qui es-tu ?</span>
      )}
    </button>
  )
}

function WhoAmIModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const characters = useCharacters()
  const meId = useMe()
  const [q, setQ] = useState('')
  // Same search as the Roster page: first name, surname or Discord name, accents aside.
  const list = useMemo(() => filterRoster(characters.data ?? [], { ...EMPTY_FILTERS, q }), [characters.data, q])
  return (
    <Modal open={open} onClose={onClose} title="Qui es-tu ?" size="sm">
      <p className="mb-3 text-sm text-ink-muted">
        Choisis ton personnage : le site s’en souviendra sur cet appareil pour pré-remplir tes inscriptions.
        Pas encore dans la liste ? Inscris-toi à un raid, ton personnage sera créé.
      </p>
      <Input autoFocus placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} className="mb-3" />
      <ul className="scrollbar-thin max-h-72 overflow-y-auto">
        {list.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => {
                setMe(c.id)
                onClose()
              }}
              className={clsx(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-3',
                c.id === meId && 'bg-gold/10',
              )}
            >
              <ClassIcon cls={c.class} size="sm" />
              <CharacterName character={c} isStatic showIcon={false} showSurname />
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="py-4 text-center text-sm text-ink-faint">Aucun personnage</li>}
      </ul>
      {meId != null && (
        <div className="mt-3 border-t border-line pt-3 text-right">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setMe(null)
              onClose()
            }}
          >
            Oublier sur cet appareil
          </Button>
        </div>
      )}
    </Modal>
  )
}

function LoginModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const toast = useToast()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await api.login(password)
      await qc.invalidateQueries()
      setPassword('')
      onClose()
      toast.ok(res.role === 'officer' ? 'Mode officier activé' : 'Connecté')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title="Accès officier" size="sm">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-ink-muted">Les officiers créent les raids, placent les groupes et notent la présence.</p>
        <Field label="Mot de passe officier" htmlFor="officer-password">
          <Input
            id="officer-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!password}>
            Se connecter
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function GuildGate({ guildName }: { guildName: string }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.login(code)
      await qc.invalidateQueries()
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? new Error('Code incorrect') : err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-card border border-line bg-surface p-6 shadow-2xl shadow-black/40">
        <img src="/favicon.svg" alt="" className="mx-auto mb-3 size-12" />
        <h1 className="mb-1 text-center font-display text-xl font-semibold tracking-wider text-gold">{guildName}</h1>
        <p className="mb-5 text-center text-sm text-ink-muted">Entre le code de la guilde (demande-le sur Discord).</p>
        <Field label="Code de guilde" htmlFor="guild-code">
          <Input id="guild-code" type="password" autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <ErrorBox error={error} className="mt-3" />
        <Button type="submit" variant="primary" className="mt-4 w-full" loading={busy} disabled={!code}>
          Entrer
        </Button>
      </form>
    </div>
  )
}

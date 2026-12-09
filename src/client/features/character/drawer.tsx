// Global "character panel": any CharacterName click opens it (gear, spec, raid history).

import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { PageBoundary } from '../../components/ErrorBoundary.tsx'
import { Loading, Modal } from '../../components/ui.tsx'

const CharacterPanel = lazy(() => import('./CharacterPanel.tsx'))

interface DrawerApi {
  open: (characterId: number) => void
  close: () => void
}

const DrawerContext = createContext<DrawerApi | null>(null)

export function CharacterDrawerProvider({ children }: { children: ReactNode }) {
  const [id, setId] = useState<number | null>(null)
  const open = useCallback((characterId: number) => setId(characterId), [])
  const close = useCallback(() => setId(null), [])
  const value = useMemo(() => ({ open, close }), [open, close])
  return (
    <DrawerContext.Provider value={value}>
      {children}
      <Modal open={id != null} onClose={close} title="Personnage" size="xl">
        {/* The panel is a separate chunk: if it fails to load (a deploy), say so here. */}
        {id != null && (
          <PageBoundary resetKey={String(id)}>
            <Suspense fallback={<Loading />}>
              <CharacterPanel characterId={id} onClose={close} />
            </Suspense>
          </PageBoundary>
        )}
      </Modal>
    </DrawerContext.Provider>
  )
}

export function useCharacterDrawer(): DrawerApi {
  const ctx = useContext(DrawerContext)
  if (!ctx) throw new Error('useCharacterDrawer outside CharacterDrawerProvider')
  return ctx
}

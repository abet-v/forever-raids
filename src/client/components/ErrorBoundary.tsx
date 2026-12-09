// Keeps a broken page from blanking the whole site: a page chunk that no longer exists after a
// deploy, or any render error, shows a way out instead. Navigating elsewhere resets it.

import { Component, type ReactNode } from 'react'
import { Button } from './ui.tsx'

interface Props {
  /** Changing it (another page) gives the content a new chance. */
  resetKey: string
  children: ReactNode
}

interface State {
  error: Error | null
}

export class PageBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: unknown) {
    console.error('[page]', error)
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div role="alert" className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-card border border-bad/40 bg-bad/10 px-6 py-10 text-center">
        <p className="font-display text-lg text-ink">Cette page n’a pas pu s’afficher</p>
        <p className="text-sm text-ink-muted">Le site vient sans doute d’être mis à jour : recharge la page. Si ça recommence, préviens un officier.</p>
        <p className="w-full text-xs break-all text-ink-faint">{error.message}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Recharger la page
        </Button>
      </div>
    )
  }
}

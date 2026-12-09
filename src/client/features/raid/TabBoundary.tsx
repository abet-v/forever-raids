// Keeps a broken tab from taking the whole site down. The Compo and Groupes tabs are loaded on
// demand: after a deploy, the old chunk is gone and the import fails; any render error in a
// tab lands here too. Switching tab clears it.

import { Component, type ReactNode } from 'react'
import { Button } from '../../components/ui.tsx'

interface Props {
  /** Changing it (another tab) gives the content a new chance. */
  resetKey: string
  children: ReactNode
}

interface State {
  error: Error | null
}

export class TabBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-card border border-bad/40 bg-bad/10 px-6 py-8 text-center">
        <p className="font-display text-lg text-ink">Cet onglet n’a pas pu s’afficher</p>
        <p className="max-w-md text-sm text-ink-muted">
          Le site vient sans doute d’être mis à jour : recharge la page. Si ça recommence, préviens un officier.
        </p>
        {/* Often a long chunk URL: break anywhere so it never widens the page on phones. */}
        <p className="w-full max-w-md text-xs break-all text-ink-faint">{error.message}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Recharger la page
        </Button>
      </div>
    )
  }
}

// Wowhead tooltips (https://wow.zamimg.com/js/tooltips.js). The script knows Forever as
// dataEnv 16: links must point at /forever/ and carry domain=fr.forever (a bare domain=fr
// silently switches to retail data). We render names and icons ourselves, so the script only
// adds hover tooltips (no recolouring, no renaming: renaming would drop random suffixes).

declare global {
  interface Window {
    whTooltips?: Record<string, unknown>
    WH?: { Tooltips?: { refreshLinks?: () => void } }
    $WowheadPower?: { refreshLinks?: () => void }
  }
}

let loading: Promise<void> | null = null
let timer: number | null = null

export function loadWowhead(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  if (loading) return loading
  bridgeTooltipsIntoDialogs()
  window.whTooltips = { colorLinks: false, iconizeLinks: false, renameLinks: false }
  loading = new Promise<void>((resolve) => {
    const s = document.createElement('script')
    s.src = 'https://wow.zamimg.com/js/tooltips.js'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => resolve()
    document.head.appendChild(s)
  })
  return loading
}

/** Re-scans the page for new links; coalesced so many links trigger one scan. */
export function scheduleWowheadRefresh(): void {
  if (typeof window === 'undefined') return
  if (timer != null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    void loadWowhead().then(() => {
      const refresh = window.WH?.Tooltips?.refreshLinks ?? window.$WowheadPower?.refreshLinks
      refresh?.()
    })
  }, 60)
}

/** data-wowhead attribute for an item or spell, French Forever data. */
export function wowheadData(type: 'item' | 'spell', id: number, opts: { ench?: number | null; bonus?: readonly number[] } = {}): string {
  const parts = [`${type}=${id}`]
  if (opts.ench) parts.push(`ench=${opts.ench}`)
  if (opts.bonus && opts.bonus.length > 0) parts.push(`bonus=${opts.bonus.join(':')}`)
  parts.push('domain=fr.forever')
  return parts.join('&')
}

// ---------------------------------------------------------------------------
// Tooltips above modal dialogs.
//
// Wowhead appends its tooltip (and, on touch screens, its full-screen overlay) to <body>. A
// modal <dialog> lives in the browser's top layer, above everything in <body> whatever the
// z-index, so tooltips of links inside a dialog would open hidden behind it. This moves the
// floating elements into the topmost open modal dialog while one is open. For links inside a
// dialog the script positions the tooltip with position: fixed, so it lands in the same place.

const TOOLTIP_SELECTOR = '.wowhead-tooltip, .wowhead-tooltip-screen'
let bridged = false

function topModalDialog(): HTMLDialogElement | null {
  const open = document.querySelectorAll<HTMLDialogElement>('dialog[open]')
  for (let i = open.length - 1; i >= 0; i--) {
    const dialog = open[i]!
    let modal = true
    try {
      modal = dialog.matches(':modal')
    } catch {
      // Browsers without :modal: every open dialog of this app is modal.
    }
    if (modal) return dialog
  }
  return null
}

function placeTooltip(el: Element): void {
  if (!(el instanceof HTMLElement) || !el.matches(TOOLTIP_SELECTOR)) return
  const parent = el.parentElement
  // Only the floating copies move: on touch screens the script nests the tooltip in its overlay.
  if (parent !== document.body && !(parent instanceof HTMLDialogElement)) return
  const host = topModalDialog() ?? document.body
  if (parent !== host) host.appendChild(el)
}

function bridgeTooltipsIntoDialogs(): void {
  if (bridged || typeof MutationObserver === 'undefined') return
  bridged = true
  const tracked = new WeakSet<Element>()
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(track)
      else placeTooltip(r.target as Element)
    }
  })
  function track(node: Node): void {
    if (!(node instanceof HTMLElement) || !node.matches(TOOLTIP_SELECTOR)) return
    if (!tracked.has(node)) {
      tracked.add(node)
      // The script shows and hides these elements through their style.
      observer.observe(node, { attributes: true, attributeFilter: ['style', 'data-visible'] })
    }
    placeTooltip(node)
  }
  // The script (re)appends its tooltip to <body> each time it shows one.
  observer.observe(document.body, { childList: true })
  document.querySelectorAll(TOOLTIP_SELECTOR).forEach(track)
  // A tooltip left inside a dialog that closes would stay hidden: give it back to <body>.
  document.addEventListener(
    'close',
    (e) => {
      if (!(e.target instanceof HTMLDialogElement)) return
      e.target.querySelectorAll(TOOLTIP_SELECTOR).forEach((el) => {
        if (el.parentElement === e.target) (topModalDialog() ?? document.body).appendChild(el)
      })
    },
    true,
  )
}

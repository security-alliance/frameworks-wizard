import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Tooltip from './editor/Tooltip.js'

// The panel beside a new page, on Write and on Check: always open on wide
// screens, to the left of the card so Formatting help keeps the right. "Hide"
// gives the card the room, and a button in the card's header, with what's
// left, brings it back (ShowPanelButton); the choice is kept in this browser. Below xl there's no room beside the card, so it's a bar
// above it that opens the same panel as a drawer from the left.

const HIDDEN_KEY = 'fw-side-panel-hidden'

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1'
  } catch {
    return false
  }
}

/** Whether the panel is hidden, kept in this browser. Shared by the panel
 *  and the button in the card's header that brings it back. */
export function usePanelHidden(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = useState(readHidden)
  const set = (h: boolean) => {
    setHidden(h)
    try {
      if (h) localStorage.setItem(HIDDEN_KEY, '1')
      else localStorage.removeItem(HIDDEN_KEY)
    } catch {
      /* it just opens again next visit */
    }
  }
  return [hidden, set]
}

/** A group of the panel, as an icon on the folded rail. */
export interface RailGroup {
  /** The PanelSection's id, which the panel opens scrolled to. */
  id: string
  label: string
  icon: ReactNode
  /** Something in it is still open. */
  attention?: boolean
  /** An action instead of a place in the panel ("+ New page"). */
  onClick?: () => void
}

export default function SidePanel({
  title,
  status,
  count,
  hidden,
  onHide,
  onShow,
  needed = 0,
  review = 0,
  groups = [],
  children,
}: {
  /** Hidden on wide screens (see usePanelHidden): folded to a rail. */
  hidden: boolean
  onHide: () => void
  onShow: () => void
  /** What sending waits for, in red on the rail. */
  needed?: number
  /** What reviewers will ask about, in amber. */
  review?: number
  groups?: RailGroup[]
  /** "Monitoring bridge flows", "Before you send". */
  title: string
  /** What's left, said in words: "2 things left before you can send". */
  status: string
  /** The same, short, for the strip and the bar: "2 left". Empty when done. */
  count: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const bar = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLDivElement>(null)
  const id = useId()

  // The drawer keeps focus while it's open: Tab cycles inside it, Esc closes
  // it, and focus goes back to the bar.
  useEffect(() => {
    if (!open) return
    const el = drawer.current
    const focusables = () =>
      [...(el?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, textarea, select, [tabindex]:not([tabindex="-1"])') ?? [])]
    focusables()[0]?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        return
      }
      if (e.key !== 'Tab') return
      const items = focusables()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      bar.current?.focus()
    }
  }, [open])

  const countChip = count && (
    <span className="rounded-full bg-warn-soft px-2 py-0.5 text-[0.6875rem] font-medium text-warn">{count}</span>
  )

  return (
    <>
      {/* Below xl: the bar, and the drawer it opens. */}
      <div className="mb-4 xl:hidden">
        <button
          ref={bar}
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls={id}
          className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-fw-border bg-fw-surface px-4 py-2 text-left"
        >
          <span className="min-w-0 truncate text-sm font-semibold text-fw-strong">{title}</span>
          {countChip}
          <span className="ml-auto shrink-0 text-xs font-medium text-fw-muted">Open</span>
        </button>
        {open && (
          <div className="fixed inset-0 z-50 xl:hidden">
            <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} aria-hidden />
            <div
              ref={drawer}
              id={id}
              role="dialog"
              aria-modal="true"
              aria-label={title}
              className="fw-quiet-scroll absolute inset-y-0 left-0 w-[min(22rem,calc(100vw-3rem))] overflow-y-auto bg-fw-surface p-5 shadow-xl"
            >
              <Header title={title} status={status} action="Close" onAction={() => setOpen(false)} />
              {children}
            </div>
          </div>
        )}
      </div>

      {/* xl and up: the card's left side, open or folded to a rail. */}
      {hidden ? (
        // Folded: the card's own left edge, as tall as the card, with its
        // controls staying in view as the page scrolls. Layered above the card,
        // so the icons' hints aren't drawn under it.
        <nav
          aria-label={title}
          className="relative z-30 hidden w-12 shrink-0 self-stretch rounded-l-2xl border border-r-0 border-fw-border bg-fw-surface-2/60 xl:block"
        >
          <div className="sticky top-4 flex flex-col items-center gap-2 py-3">
          <RailButton
            label={`Show ${title}${[needed && `${needed} needed`, review && `${review} to review`].filter(Boolean).map((x) => `, ${x}`).join('')}`}
            onClick={onShow}
            expanded={false}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
              <rect x="2" y="2.5" width="12" height="11" rx="2" />
              <path d="M6 2.5v11M8.5 6.5 10 8l-1.5 1.5" />
            </svg>
          </RailButton>
          {needed > 0 && <span className="rounded-full bg-del-soft px-1.5 text-[0.6875rem] font-semibold text-del" aria-hidden>{needed}</span>}
          {review > 0 && <span className="rounded-full bg-warn-soft px-1.5 text-[0.6875rem] font-semibold text-warn" aria-hidden>{review}</span>}
          {groups.length > 0 && <span className="my-1 h-px w-6 bg-fw-border" aria-hidden />}
          {groups.map((g) => (
            <RailButton
              key={g.id}
              label={g.label}
              tone={g.onClick ? 'brand' : g.attention ? 'warn' : undefined}
              onClick={() => {
                if (g.onClick) return g.onClick()
                onShow()
                // Once it's open, to the group.
                setTimeout(() => document.getElementById(g.id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 0)
              }}
            >
              {g.icon}
            </RailButton>
          ))}
          </div>
        </nav>
      ) : (
        <aside
          aria-label={title}
          className="hidden w-72 shrink-0 self-stretch rounded-l-2xl border border-r-0 border-fw-border bg-fw-surface xl:block"
        >
          {/* Open, it's the card's left side as the rail is, just wider; its
              content stays in view as the page scrolls. */}
          <div className="fw-quiet-scroll sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto p-5">
            <Header title={title} status={status} action="Hide" onAction={onHide} />
            {children}
          </div>
        </aside>
      )}
    </>
  )
}

function Header({ title, status, action, onAction }: { title: string; status: string; action: string; onAction: () => void }) {
  return (
    <div className="mb-4">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-base font-semibold text-fw-strong">{title}</h2>
        <button
          type="button"
          onClick={onAction}
          className="min-h-11 shrink-0 rounded-md border border-fw-border px-2.5 text-xs font-medium text-fw-text hover:border-brand/60 xl:min-h-0 xl:py-1"
        >
          {action}
        </button>
      </div>
      {status && <p className="mt-0.5 text-xs text-fw-faint">{status}</p>}
    </div>
  )
}

/** A titled group inside the panel, divided from the one above. */
export function PanelSection({
  id,
  title,
  aside,
  children,
}: {
  id?: string
  title?: ReactNode
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} className="scroll-mt-4 border-t border-fw-border-soft py-4 first:border-t-0 first:pt-0 last:pb-0">
      {title && (
        <div className="mb-2 flex items-center gap-2">
          <h3 className="text-xs font-semibold text-fw-strong">{title}</h3>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

function RailButton({
  label,
  onClick,
  expanded,
  tone,
  children,
}: {
  label: string
  onClick: () => void
  expanded?: boolean
  tone?: 'warn' | 'brand'
  children: ReactNode
}) {
  return (
    <Tooltip name={label} side="right">
      {(trigger) => (
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          aria-expanded={expanded}
          {...trigger}
          className={`flex h-8 w-8 items-center justify-center rounded-md hover:bg-fw-surface ${
            tone === 'warn' ? 'text-warn' : tone === 'brand' ? 'text-brand-hover' : 'text-fw-muted hover:text-fw-text'
          }`}
        >
          {children}
        </button>
      )}
    </Tooltip>
  )
}

const icon = (d: string) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
)

/** The rail's icons. */
export const RailIcons = {
  details: icon('M3 4.5h10M3 8h7M3 11.5h4'),
  list: icon('M6 4.5h7M6 8h7M6 11.5h7M3 4.5h.01M3 8h.01M3 11.5h.01'),
  folder: icon('M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z'),
  plus: icon('M8 3v10M3 8h10'),
  check: icon('M2 8a6 6 0 1 0 12 0A6 6 0 1 0 2 8M5.5 8l1.75 1.75L10.5 6.5'),
  page: icon('M4 2h5l3 3v9H4zM9 2v3h3'),
}

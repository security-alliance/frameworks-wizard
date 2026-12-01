import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, PencilIcon, TrashIcon } from './ui.js'
import type { DraftSummary } from '../lib/drafts.js'

/** New frameworks in this browser, each listed as one draft with its pages. */
export interface DraftFrameworks {
  groups: {
    slug: string
    title: string
    savedAt: number
    /** Overview first, in sidebar order. `meta` is what's left to do. */
    pages: { path: string; title: string; meta: string }[]
  }[]
  onDiscard: (slug: string) => void
  /** Just discarded, still undoable. */
  discarded: { slug: string; title: string; pages: number; savedAt: number }[]
  onUndo: (slug: string) => void
}

const NO_FRAMEWORKS: DraftFrameworks = { groups: [], onDiscard: () => {}, discarded: [], onUndo: () => {} }

/** How many drafts the chip counts: a new framework is one. */
export function draftCount(drafts: DraftSummary[], frameworks: DraftFrameworks = NO_FRAMEWORKS): number {
  const inGroups = new Set(frameworks.groups.flatMap((g) => g.pages.map((p) => p.path)))
  return drafts.filter((d) => !inGroups.has(d.path)).length + frameworks.groups.length
}

// Unfinished work, from anywhere in the wizard.
//
// A draft announced only on the editor, for the page you happen to have open,
// disappears from the screen as soon as you change page. It's still on disk,
// but a contributor has no way to know that, and "I lost everything" is what it
// looks like. Somewhere in the header is the only place that's true on every
// step.
//
// It's absent entirely when there's nothing saved, so it costs nothing to
// someone who has never left a page half-finished.
export default function DraftsMenu({
  drafts,
  currentPath,
  pageLabel,
  onOpen,
  onDiscard,
  discarded,
  onUndo,
  frameworks = NO_FRAMEWORKS,
}: {
  drafts: DraftSummary[]
  currentPath: string
  /** `docs/pages/ai-security/overview.mdx` → `AI Security › Overview`. */
  pageLabel: (path: string) => string
  onOpen: (path: string) => void
  onDiscard: (path: string) => void
  /** Drafts just discarded, still undoable. */
  discarded: DraftSummary[]
  onUndo: (path: string) => void
  frameworks?: DraftFrameworks
}) {
  const [open, setOpen] = useState(false)
  const count = draftCount(drafts, frameworks)
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // Kept on screen while the last draft's Undo is still offered.
  if (count === 0 && !(open && (discarded.length || frameworks.discarded.length))) return null

  return (
    <div ref={ref} className="relative">
      <button
        ref={trigger}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand-soft py-1 pl-2.5 pr-2 text-xs font-medium text-brand-hover transition-colors hover:border-brand"
      >
        <PencilIcon width={13} height={13} />
        {count} draft{count === 1 ? '' : 's'}
        <ChevronDown
          className={`transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          id={panelId}
          className="fw-card-shadow absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-fw-border bg-fw-surface"
        >
          <div className="border-b border-fw-border px-4 py-2.5">
            <p className="text-[0.8125rem] font-semibold text-fw-strong">
              Unfinished changes
            </p>
            <p className="mt-0.5 text-[0.7188rem] leading-relaxed text-fw-faint">
              Kept in this browser. Nothing has been sent.
            </p>
          </div>

          <DraftList
            drafts={drafts}
            currentPath={currentPath}
            pageLabel={pageLabel}
            onOpen={(p) => {
              onOpen(p)
              setOpen(false)
            }}
            onDiscard={onDiscard}
            discarded={discarded}
            onUndo={onUndo}
            frameworks={frameworks}
          />
        </div>
      )}
    </div>
  )
}

/**
 * The drafts, each with open and discard. A draft just discarded keeps its
 * place for a few seconds as "Draft discarded" with Undo. Also used by the
 * account menu.
 */
export function DraftList({
  drafts,
  currentPath,
  pageLabel,
  onOpen,
  onDiscard,
  discarded,
  onUndo,
  frameworks = NO_FRAMEWORKS,
}: {
  drafts: DraftSummary[]
  currentPath: string
  pageLabel: (path: string) => string
  onOpen: (path: string) => void
  onDiscard: (path: string) => void
  discarded: DraftSummary[]
  onUndo: (path: string) => void
  frameworks?: DraftFrameworks
}) {
  const live = new Set(drafts.map((d) => d.path))
  const inGroups = new Set(frameworks.groups.flatMap((g) => g.pages.map((p) => p.path)))
  type Row =
    | { kind: 'draft'; d: DraftSummary; gone: boolean; at: number }
    | { kind: 'framework'; g: DraftFrameworks['groups'][number]; at: number }
    | { kind: 'frameworkGone'; f: DraftFrameworks['discarded'][number]; at: number }
  const rows: Row[] = [
    ...drafts.filter((d) => !inGroups.has(d.path)).map((d) => ({ kind: 'draft' as const, d, gone: false, at: d.savedAt })),
    ...discarded
      .filter((d) => !live.has(d.path) && !inGroups.has(d.path))
      .map((d) => ({ kind: 'draft' as const, d, gone: true, at: d.savedAt })),
    ...frameworks.groups.map((g) => ({ kind: 'framework' as const, g, at: g.savedAt })),
    ...frameworks.discarded.map((f) => ({ kind: 'frameworkGone' as const, f, at: f.savedAt })),
  ].sort((a, b) => b.at - a.at)

  return (
    <ul className="max-h-72 overflow-y-auto">
      {rows.map((row) =>
        row.kind === 'frameworkGone' ? (
          <li key={`fw-${row.f.slug}`} className="px-2 py-1.5">
            <div role="status" className="flex items-center justify-between gap-2 rounded-lg bg-fw-surface-2 px-3 py-2">
              <span className="text-[0.8125rem] text-fw-text">
                {row.f.pages === 0
                  ? `${row.f.title} discarded`
                  : `${row.f.title} and its ${row.f.pages} page${row.f.pages === 1 ? '' : 's'} discarded`}
              </span>
              <button
                type="button"
                onClick={() => frameworks.onUndo(row.f.slug)}
                className="min-h-11 shrink-0 rounded-md border border-fw-border px-2.5 text-xs font-medium text-brand-hover hover:border-brand sm:min-h-0 sm:py-1"
              >
                Undo
              </button>
            </div>
          </li>
        ) : row.kind === 'framework' ? (
          <li key={`fw-${row.g.slug}`} className="px-2 py-1.5">
            <div className="overflow-hidden rounded-lg border border-fw-border-soft">
              <div className="flex items-center gap-2 bg-fw-surface-2/60 px-2.5 py-2">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-fw-text">
                    {row.g.title}
                    <span className="hidden rounded-full bg-add-soft px-1.5 py-px text-[0.625rem] font-semibold text-add sm:inline">
                      New framework
                    </span>
                  </p>
                  <p className="text-xs text-fw-faint">
                    <span className="sm:hidden">New framework, </span>
                    {row.g.pages.length} page{row.g.pages.length === 1 ? '' : 's'}
                    <span className="hidden sm:inline">, edited {relativeTime(row.g.savedAt)}</span>
                  </p>
                </div>
                <button
                  onClick={() => frameworks.onDiscard(row.g.slug)}
                  title="Discard this framework"
                  aria-label={`Discard the ${row.g.title} framework and its ${row.g.pages.length - 1} page${row.g.pages.length === 2 ? '' : 's'}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-fw-faint hover:bg-fw-surface-2 hover:text-fw-text sm:h-8 sm:w-8"
                >
                  <TrashIcon />
                </button>
              </div>
              <ul>
                {row.g.pages.map((p) => (
                  <li key={p.path}>
                    <button
                      onClick={() => onOpen(p.path)}
                      className="flex min-h-11 w-full flex-col justify-center py-1 pl-7 pr-2 text-left hover:bg-fw-surface-2 sm:min-h-0"
                    >
                      <span className="text-[0.8125rem] text-fw-text">
                        {p.title}
                        {p.path === currentPath && <span className="ml-1.5 text-xs text-fw-faint">· open</span>}
                      </span>
                      <span className="hidden text-xs text-fw-faint sm:block">{p.meta}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ) : row.gone ? (
          <li key={row.d.path} className="px-2 py-1.5">
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-lg bg-fw-surface-2 px-3 py-2"
            >
              <span className="text-[0.8125rem] text-fw-text">Draft discarded</span>
              <button
                type="button"
                onClick={() => onUndo(row.d.path)}
                className="rounded-md border border-fw-border px-2.5 py-1 text-xs font-medium text-brand-hover hover:border-brand"
              >
                Undo
              </button>
            </div>
          </li>
        ) : (
          <DraftRow
            key={row.d.path}
            d={row.d}
            currentPath={currentPath}
            pageLabel={pageLabel}
            onOpen={onOpen}
            onDiscard={onDiscard}
          />
        ),
      )}
    </ul>
  )
}

function DraftRow({
  d,
  currentPath,
  pageLabel,
  onOpen,
  onDiscard,
}: {
  d: DraftSummary
  currentPath: string
  pageLabel: (path: string) => string
  onOpen: (path: string) => void
  onDiscard: (path: string) => void
}) {
  return (
          <li
            className="flex items-center gap-2 border-b border-fw-border-soft px-3 py-2 last:border-b-0"
          >
            <button
              onClick={() => onOpen(d.path)}
              className="min-w-0 flex-1 rounded-md px-1 py-0.5 text-left hover:bg-fw-surface-2"
            >
              <span className="line-clamp-2 text-sm font-medium text-fw-text">
                {pageLabel(d.path)}
                {d.path === currentPath && (
                  <span className="ml-1.5 text-xs font-normal text-fw-faint">· open</span>
                )}
              </span>
              <span className="block text-xs text-fw-faint">
                {d.edits} section{d.edits === 1 ? '' : 's'}, {relativeTime(d.savedAt)}
              </span>
            </button>
            <button
              onClick={() => onDiscard(d.path)}
              title="Discard this draft"
              aria-label={`Discard the draft for ${pageLabel(d.path)}`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-fw-faint hover:bg-fw-surface-2 hover:text-fw-text sm:h-8 sm:w-8"
            >
              <TrashIcon />
            </button>
          </li>
  )
}

/** Enough to recognise a draft by. */
export function relativeTime(at: number): string {
  const mins = Math.round((Date.now() - at) / 60000)
  if (mins < 2) return 'a moment ago'
  if (mins < 60) return `${mins} minutes ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Card, LockSmallIcon, PlusIcon, SearchIcon, TrashIcon } from '../components/ui.js'
import { titleize } from '../lib/format.js'
import { toSegments } from '../lib/pageGroups.js'
import EditingSummary from './choose/EditingSummary.js'
import NewPageStart from './choose/NewPageStart.js'
import NewFrameworkStart from './choose/NewFrameworkStart.js'
import type { NewPage } from '../lib/newPages.js'
import type { FrameworkGroup, PageEntry } from '../lib/types.js'

/** A framework just discarded, while it can still be undone. */
export interface DiscardedFramework {
  title: string
  /** Its pages besides the overview. */
  pages: number
  onUndo: () => void
}

/** "Bridge Security and its 2 pages discarded". */
export const discardedLabel = (d: { title: string; pages: number }) =>
  d.pages === 0 ? `${d.title} discarded` : `${d.title} and its ${d.pages} page${d.pages === 1 ? '' : 's'} discarded`

export function UndoStrip({ label, onUndo }: { label: string; onUndo: () => void }) {
  return (
    <div role="status" className="mx-3 my-1.5 flex items-center gap-3 rounded-lg bg-fw-surface-2 px-3 py-2 text-[0.8125rem] text-fw-text">
      <span className="min-w-0 flex-1">{label}</span>
      <button
        type="button"
        onClick={onUndo}
        className="min-h-11 shrink-0 rounded-md border border-fw-border px-3 text-xs font-semibold text-brand-hover hover:border-brand sm:min-h-0 sm:py-1"
      >
        Undo
      </button>
    </div>
  )
}

// Two-panel page browser: topics on the left, that topic's pages (grouped by
// subfolder) on the right — mirroring the docs sidebar contributors already know.
//
// With 350+ pages across 20+ topics, browsing alone is a lot to ask of someone
// who just wants to fix one paragraph, so a search box short-circuits the two
// panels and searches every page at once.
export default function ChoosePageStep({
  groups,
  framework,
  path,
  current,
  onPickFramework,
  onPickPage,
  listFailed,
  onRetry,
  onCreatePage,
  onRemoveNew,
  topLevel,
  onCreateFramework,
  onDiscardFramework,
  discardedFramework,
  startIn = null,
  onStarted,
}: {
  /** Arriving from "+ New page in …" on Write: the folder whose start panel
   *  opens straight away, as if its button had been clicked. */
  startIn?: string | null
  onStarted?: () => void
  /** The page list couldn't be loaded from GitHub. */
  listFailed: boolean
  onRetry: () => void
  groups: FrameworkGroup[]
  framework: string
  path: string
  current?: PageEntry
  onPickFramework: (framework: string) => void
  onPickPage: (path: string) => void
  onCreatePage: (page: NewPage) => void
  /** Drop a new page that hasn't been sent, with whatever was written in it. */
  onRemoveNew: (path: string) => void
  /** Every name directly under docs/pages, for a new framework's address. */
  topLevel: string[]
  onCreateFramework: (title: string) => void
  onDiscardFramework: (framework: string) => void
  /** Shown where the list starts, for the few seconds Undo lasts. */
  discardedFramework: DiscardedFramework | null
}) {
  const [query, setQuery] = useState('')
  // "Propose a new framework" is picked like a topic: its panel opens where a
  // topic's pages would.
  const [proposing, setProposing] = useState(false)
  // Starting a page that doesn't exist yet: a small panel opens where the
  // button was, at the top for the framework itself or under a section for
  // that section. `slot` says which button.
  const [creating, setCreating] = useState<{ slot: string; folder: string; name: string } | null>(null)
  // On a phone the two panels can't sit side by side, and stacked in one box
  // the topic list took all of its height and buried the pages. So narrow
  // screens drill down instead: topics, then that topic's pages, with a way
  // back. Above `sm` both panels show and this is ignored.
  const [pane, setPane] = useState<'topics' | 'pages'>(framework ? 'pages' : 'topics')
  const loading = groups.length === 0
  const q = query.trim().toLowerCase()

  const activeGroup = proposing ? undefined : groups.find((g) => g.framework === framework)
  const segments = activeGroup ? toSegments(activeGroup.pages) : []
  const taken = useMemo(() => new Set(groups.flatMap((g) => g.pages.map((p) => p.path))), [groups])

  // The start panel asked for on Write: the framework's own, at the top, or
  // the one under the section it's for.
  useEffect(() => {
    if (!startIn || !activeGroup) return
    const i = segments.findIndex((seg) => seg.key && `${activeGroup.framework}/${seg.key}` === startIn)
    setCreating(
      i >= 0
        ? { slot: `seg-${i}`, folder: startIn, name: segments[i].label }
        : { slot: 'top', folder: activeGroup.framework, name: activeGroup.title },
    )
    setPane('pages')
    onStarted?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startIn, activeGroup?.framework])

  // Flat cross-topic search results, capped so the list stays scannable.
  const results = useMemo(() => {
    if (!q) return []
    return groups
      .flatMap((g) => g.pages)
      // The names people read, and the slugs too: a URL they half remember
      // ("isolation") is as good a way in as the title.
      .filter((p) =>
        [p.title, p.frameworkTitle, ...p.subdirTitles, p.name, p.framework, ...p.subdir].some((s) =>
          s.toLowerCase().includes(q) || titleize(s).toLowerCase().includes(q),
        ),
      )
      .slice(0, 60)
  }, [groups, q])

  // The panel for a slot, if it's the one open, else its button.
  const startHere = (slot: string, folder: string, name: string, button: (open: () => void) => React.ReactNode) =>
    creating?.slot === slot && activeGroup ? (
      <NewPageStart
        folder={folder}
        sectionName={name}
        // In a new framework every page is new, and each can be placed after.
        siblings={activeGroup.pages.filter(
          (p) => (activeGroup.isNew || !p.isNew) && [activeGroup.framework, ...p.subdir].join('/') === folder,
        )}
        taken={taken}
        onStart={(page) => {
          setCreating(null)
          onCreatePage(page)
        }}
        onCancel={() => setCreating(null)}
      />
    ) : (
      button(() => setCreating({ slot, folder, name }))
    )

  return (
    <Card className="mx-auto max-w-3xl overflow-hidden p-0">
      <div className="border-b border-fw-border px-6 py-5">
        <h2 className="text-xl font-semibold text-fw-strong">
          Which page would you like to improve?
        </h2>
        <p className="mt-1.5 text-sm text-fw-muted">
          Pick a topic<span className="hidden sm:inline"> on the left</span>, then a
          page. Or start a new one where it belongs.
        </p>

        <div className="relative mt-4">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fw-faint">
            <SearchIcon />
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search all pages…"
            className="w-full rounded-lg border border-fw-border bg-fw-surface-2 py-2.5 pl-10 pr-3 text-sm text-fw-text placeholder:text-fw-faint focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
        </div>
      </div>

      {q ? (
        <SearchResults results={results} path={path} onPickPage={onPickPage} />
      ) : (
        <div className="flex h-105 flex-col sm:flex-row">
          <aside
            className={`min-h-0 flex-1 overflow-y-auto bg-fw-surface-2/30 py-2 sm:block sm:w-56 sm:flex-none sm:border-r sm:border-fw-border ${
              pane === 'topics' ? '' : 'hidden'
            }`}
          >
            {loading && listFailed ? (
              // Usually GitHub's hourly limit on requests from one address.
              <div className="px-4 py-3 text-sm text-fw-muted">
                <p>Couldn&apos;t load the pages from GitHub. Try again in a minute.</p>
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-2 text-xs font-medium text-brand-hover underline"
                >
                  Try again
                </button>
              </div>
            ) : loading ? (
              <div className="px-4 py-3 text-sm text-fw-faint">Loading…</div>
            ) : (
              <>
                <button
                  type="button"
                  aria-pressed={proposing}
                  onClick={() => {
                    setProposing(true)
                    setCreating(null)
                    setPane('pages')
                  }}
                  className={`mx-2 mb-1.5 flex min-h-11 w-[calc(100%-1rem)] items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-sm font-medium transition-colors ${
                    proposing
                      ? 'border-brand/60 bg-brand/15 text-fw-strong'
                      : 'border-dashed border-fw-border text-brand-hover hover:border-brand/60'
                  }`}
                >
                  <PlusIcon width={14} height={14} className="shrink-0" />
                  Propose a new framework
                </button>
                {discardedFramework && (
                  <UndoStrip label={discardedLabel(discardedFramework)} onUndo={discardedFramework.onUndo} />
                )}
                {groups.map((g) => {
                  const active = !proposing && g.framework === framework
                  return (
                    <button
                      key={g.framework}
                      onClick={() => {
                        setProposing(false)
                        onPickFramework(g.framework)
                        setPane('pages')
                      }}
                      className={`flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm transition-colors sm:min-h-0 ${
                        active
                          ? 'bg-brand/15 font-medium text-fw-strong'
                          : 'text-fw-muted hover:bg-fw-surface-2 hover:text-fw-text'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{g.title}</span>
                        {g.isNew && <NewChip />}
                      </span>
                      {active && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                      )}
                    </button>
                  )
                })}
              </>
            )}
          </aside>

          <div
            className={`min-h-0 min-w-0 flex-1 overflow-y-auto pb-2 sm:block sm:pt-2 ${
              pane === 'pages' ? '' : 'hidden'
            }`}
          >
            <button
              type="button"
              onClick={() => setPane('topics')}
              className="sticky top-0 z-10 flex w-full items-center gap-2 border-b border-fw-border bg-fw-surface px-5 py-3 text-left text-sm sm:hidden"
            >
              <ArrowLeft />
              <span className="text-fw-muted">All topics</span>
              {activeGroup && (
                <span className="ml-auto truncate font-medium text-fw-strong">
                  {activeGroup.title}
                </span>
              )}
            </button>
            {proposing ? (
              <NewFrameworkStart
                groups={groups}
                topLevel={topLevel}
                onStart={(title) => {
                  setProposing(false)
                  onCreateFramework(title)
                }}
                onCancel={() => {
                  setProposing(false)
                  setPane('topics')
                }}
                onPickFramework={(fw) => {
                  setProposing(false)
                  onPickFramework(fw)
                }}
              />
            ) : !activeGroup ? (
              <div className="px-5 py-4 text-sm text-fw-faint">
                Select a topic to see its pages.
              </div>
            ) : activeGroup.isNew ? (
              <NewFrameworkPages
                group={activeGroup}
                path={path}
                onPickPage={onPickPage}
                onRemoveNew={onRemoveNew}
                onDiscard={() => onDiscardFramework(activeGroup.framework)}
                newPage={startHere('top', activeGroup.framework, activeGroup.title, (open) => (
                  <NewPageButton title={activeGroup.title} onClick={open} />
                ))}
              />
            ) : (
              <>
              {/* First, so it's there before anyone scrolls a long framework. */}
              {startHere('top', activeGroup.framework, activeGroup.title, (open) => (
                <NewPageButton title={activeGroup.title} onClick={open} />
              ))}
              {segments.map((seg, i) => (
                <div key={`${seg.key || '_root'}-${i}`} className="mb-1">
                  {/* The framework's own pages after a subsection (DevSecOps'
                      Code Signing… after Developer-Targeted Intrusions) get the
                      framework's name, or they read as part of that subsection. */}
                  {(seg.label || i > 0) && (
                    <div className="px-5 pb-1 pt-3 text-xs font-medium text-fw-muted">
                      {seg.label || activeGroup.title}
                    </div>
                  )}
                  {seg.pages.map((p) => (
                    <PageRow
                      key={p.path}
                      page={p}
                      active={p.path === path}
                      onPick={onPickPage}
                      onRemove={p.isNew ? () => onRemoveNew(p.path) : undefined}
                    />
                  ))}
                  {/* Frameworks like DevSecOps keep most pages in subfolders,
                      so each has its own way in, right under its pages. */}
                  {seg.key &&
                    startHere(`seg-${i}`, `${activeGroup.framework}/${seg.key}`, seg.label, (open) => (
                      <button
                        type="button"
                        onClick={open}
                        className="flex w-full items-center gap-2 px-5 py-1.5 text-left text-xs font-medium text-brand-hover transition-colors hover:bg-fw-surface-2"
                      >
                        <PlusIcon width={12} height={12} />
                        New page in {seg.label}
                      </button>
                    ))}
                </div>
              ))}
              </>
            )}
          </div>
        </div>
      )}

      <EditingSummary current={current} />
    </Card>
  )
}

function NewPageButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mx-3 mb-1 mt-1 flex min-h-11 w-[calc(100%-1.5rem)] items-center gap-2 rounded-lg border border-dashed border-fw-border px-3 py-2 text-left text-sm font-medium text-brand-hover transition-colors hover:border-brand/60 sm:min-h-0"
    >
      <PlusIcon width={14} height={14} className="shrink-0" />
      New page in {title}
    </button>
  )
}

const NewChip = () => (
  <span className="shrink-0 rounded-full bg-brand-soft px-1.5 py-px text-[0.625rem] font-semibold uppercase tracking-wide text-brand-hover">
    New
  </span>
)

// A framework started in this browser: it can be thrown away whole, its
// overview stays first, and every page in it is new.
function NewFrameworkPages({
  group,
  path,
  onPickPage,
  onRemoveNew,
  onDiscard,
  newPage,
}: {
  group: FrameworkGroup
  path: string
  onPickPage: (path: string) => void
  onRemoveNew: (path: string) => void
  onDiscard: () => void
  newPage: React.ReactNode
}) {
  const [overview, ...rest] = group.pages
  return (
    <>
      <div className="flex items-center gap-3 border-b border-fw-border px-5 py-2 text-[0.8125rem] text-fw-muted">
        <span className="min-w-0 flex-1">
          <span className="hidden sm:inline">New framework. </span>Saved in this browser until you send it.
        </span>
        <button
          type="button"
          onClick={onDiscard}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-[0.8125rem] font-medium text-del hover:bg-fw-surface-2 sm:min-h-0 sm:py-1"
        >
          <TrashIcon width={14} height={14} aria-hidden />
          <span className="hidden sm:inline">Discard framework</span>
          <span className="sm:hidden">Discard</span>
        </button>
      </div>
      <div className="pt-1">{newPage}</div>
      {overview && (
        <div className="relative">
          <PageRow page={overview} active={overview.path === path} onPick={onPickPage} />
          <span className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1 text-xs text-fw-faint">
            <LockSmallIcon width={12} height={12} aria-hidden />
            Always first
          </span>
        </div>
      )}
      {rest.map((p) => (
        <PageRow key={p.path} page={p} active={p.path === path} onPick={onPickPage} onRemove={() => onRemoveNew(p.path)} />
      ))}
      <p className="px-5 pb-2 pt-3 text-xs leading-relaxed text-fw-faint">
        Each page you add gets a row in the overview&apos;s &ldquo;What this framework covers&rdquo; list, ready for its
        one-line summary.
      </p>
    </>
  )
}

function SearchResults({
  results,
  path,
  onPickPage,
}: {
  results: PageEntry[]
  path: string
  onPickPage: (path: string) => void
}) {
  if (results.length === 0) {
    return (
      <div className="flex h-105 items-center justify-center px-6 text-center text-sm text-fw-faint">
        No pages match that search.
      </div>
    )
  }
  return (
    <div className="h-105 overflow-y-auto py-2">
      {results.map((p) => (
        <PageRow
          key={p.path}
          page={p}
          active={p.path === path}
          onPick={onPickPage}
          context={[p.frameworkTitle, ...p.subdirTitles].join(' › ')}
        />
      ))}
    </div>
  )
}

function PageRow({
  page,
  active,
  onPick,
  context,
  onRemove,
}: {
  page: PageEntry
  active: boolean
  onPick: (path: string) => void
  context?: string
  onRemove?: () => void
}) {
  const row = (
    <button
      onClick={() => onPick(page.path)}
      className={`flex w-full items-center gap-2 px-5 py-1.5 text-left text-sm transition-colors ${
        active
          ? 'font-medium text-brand-hover'
          : 'text-fw-muted hover:bg-fw-surface-2 hover:text-fw-text'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
          active ? 'bg-brand' : 'bg-transparent'
        }`}
      />
      {/* Narrow: the trail goes under the title, so neither squeezes the other. */}
      <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center">
        <span className="truncate">{page.title}</span>
        {page.isNew && (
          <span className="ml-2 self-start sm:self-auto">
            <NewChip />
          </span>
        )}
        {context && (
          <span className="truncate text-xs text-fw-faint sm:ml-auto sm:max-w-[50%] sm:shrink-0 sm:pl-3">
            {context}
          </span>
        )}
      </span>
    </button>
  )
  if (!onRemove) return row
  // A new page exists only in this browser, so this is the only way to drop it.
  // Shown on hover with a mouse; always, on a touch screen, which has none.
  return (
    <div className="group/row relative">
      {row}
      <button
        type="button"
        onClick={onRemove}
        className="absolute right-3 top-1/2 hidden min-h-11 -translate-y-1/2 rounded px-1.5 py-0.5 text-xs text-fw-faint hover:bg-fw-surface-2 hover:text-del group-hover/row:block group-focus-within/row:block sm:min-h-0 [@media(hover:none)]:block"
      >
        Remove
      </button>
    </div>
  )
}

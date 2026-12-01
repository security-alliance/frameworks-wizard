import { useEffect, useState } from 'react'
import { LockSmallIcon, PlusIcon } from '../ui.js'
import { PanelSection } from '../SidePanel.js'
import { DESCRIPTION_RANGE, PRIMARY_TAGS, fetchTags, linkOf } from '../../lib/newPages.js'
import type { NewPage } from '../../lib/newPages.js'
import type { PageEntry } from '../../lib/types.js'
import { descriptionPrompt } from '../../lib/descriptionPrompt.js'

// What a new page needs besides its text, in the panel beside the editor (see
// SidePanel): the description and tags its frontmatter can't do without, its
// line in the overview's page list, and its place among its section's pages.
// The title is the page's own heading, edited in the page.

/** What sending waits for: its description and its tags. */
export const detailsLeft = (page: NewPage) => [page.description.trim(), page.tags?.length].filter((x) => !x).length

/** Its row in the overview's page list, edited from here. */
export interface MapLine {
  /** "Bridge Security", "Isolation & Sandboxing". */
  where: string
  /** False while the overview doesn't list it yet. */
  listed: boolean
  /** What its row says about it; '' while that's empty. */
  value: string
  onChange: (line: string) => void
  /** Add its row, where it isn't listed yet. */
  onAdd?: () => void
}

export default function PageDetails({
  page,
  kind = 'page',
  siblings,
  listName,
  newFramework = false,
  mapLine,
  onChange,
  onOpenPage,
  onNewPage,
}: {
  page: NewPage
  /** A new framework's overview, which is its map and always first, or
   *  another page of a new framework, whose map row is kept for it. */
  kind?: 'page' | 'overview' | 'frameworkPage'
  /** The section's pages in the sidebar, in order, without this one. */
  siblings: PageEntry[]
  /** The section or framework they're in. */
  listName: string
  newFramework?: boolean
  mapLine: MapLine | null
  onChange: (page: NewPage) => void
  onOpenPage: (path: string) => void
  /** "+ New page in <section>". */
  onNewPage: () => void
}) {
  const overview = kind === 'overview'
  // Where it sits among the section's pages: after `after`, or first.
  const at = overview ? 0 : page.after ? siblings.findIndex((p) => linkOf(p.path) === page.after) + 1 : 0
  // A section's overview introduces it and maps its pages, so it stays first:
  // a new page can go anywhere after it, never above it.
  const floor = siblings[0] && /\/overview\.mdx$/.test(siblings[0].path) ? 1 : 0
  const moveTo = (i: number) =>
    onChange({
      ...page,
      after: i === 0 ? '' : linkOf(siblings[i - 1].path),
      before: i === 0 && siblings.length ? linkOf(siblings[0].path) : '',
    })
  const rows: { title: string; path: string; mine: boolean }[] = siblings.map((p) => ({
    title: p.title,
    path: p.path,
    mine: false,
  }))
  rows.splice(at, 0, { title: overview ? 'Overview' : page.title, path: page.path, mine: true })

  return (
    <div className="text-sm">
      <PanelSection id="pd-details">
        <DescriptionField
          id="pd-desc"
          page={page}
          onChange={onChange}
          hint={
            overview
              ? 'What search engines show for the framework. Name the domain, then the main topics its pages cover.'
              : undefined
          }
        />
        <div className="mt-5">
          <TagPicker
            page={page}
            onChange={onChange}
            hint={
              overview
                ? 'A new framework has no pages to learn from yet, so nothing is pre-picked. Choose who it’s for.'
                : undefined
            }
          />
        </div>
      </PanelSection>

      {mapLine && <MapLineField page={page} line={mapLine} />}

      <PanelSection
        id="pd-pages"
        title={`Pages in ${listName}`}
        aside={
          newFramework && (
            <span className="rounded-full bg-brand-soft px-1.5 py-px text-[0.625rem] font-semibold uppercase tracking-wide text-brand-hover">
              New
            </span>
          )
        }
      >
        <ol className="space-y-0.5 text-[0.8125rem]">
          {rows.map((r, i) => {
            const isOverview = i === 0 && /\/overview\.mdx$/.test(r.path)
            return r.mine ? (
              <li
                key={r.path}
                className="flex min-h-9 items-center gap-1 rounded-md bg-brand-soft px-2 py-1 font-medium text-fw-strong"
              >
                <span className="min-w-0 flex-1 truncate">{r.title}</span>
                {overview ? (
                  <span className="flex shrink-0 items-center gap-1 text-xs font-normal text-fw-faint">
                    <LockSmallIcon width={11} height={11} aria-hidden />
                    Always first
                  </span>
                ) : (
                  <>
                    <MoveButton label="Move up" disabled={i <= floor} onClick={() => moveTo(i - 1)}>
                      ↑
                    </MoveButton>
                    <MoveButton label="Move down" disabled={i === rows.length - 1} onClick={() => moveTo(i + 1)}>
                      ↓
                    </MoveButton>
                  </>
                )}
              </li>
            ) : (
              <li key={r.path}>
                <button
                  type="button"
                  onClick={() => onOpenPage(r.path)}
                  className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-fw-muted hover:bg-fw-surface-2 hover:text-fw-text"
                >
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  {isOverview && <span className="shrink-0 text-xs text-fw-faint">Always first</span>}
                </button>
              </li>
            )
          })}
        </ol>
        <button
          type="button"
          onClick={onNewPage}
          className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg border border-dashed border-fw-border px-3 text-left text-[0.8125rem] font-medium text-brand-hover hover:border-brand/60 xl:min-h-9"
        >
          <PlusIcon width={13} height={13} className="shrink-0" />
          New page in {listName}
        </button>
      </PanelSection>
    </div>
  )
}

// Its line in the overview's page list. The row is in the overview, a page of
// its own that joins the suggestion; this edits it from here, so nobody has to
// go and find it.
function MapLineField({ page, line }: { page: NewPage; line: MapLine }) {
  const id = `pd-map-${page.path}`
  const [value, setValue] = useState(line.value)
  // From the overview, except while it's being typed in here.
  useEffect(() => {
    if (document.activeElement?.id !== id) setValue(line.value)
  }, [line.value, id])
  return (
    <PanelSection id="pd-map" title={<label htmlFor={id}>Its line in the {line.where} overview</label>}>
      {line.listed ? (
        <>
          <input
            id={id}
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              line.onChange(e.target.value)
            }}
            placeholder="One line on what this page covers"
            className="w-full rounded-lg border border-fw-border bg-fw-surface-2 px-3 py-2 text-sm text-fw-text placeholder:text-fw-faint focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
          />
          {page.description.trim() && value.trim() !== page.description.trim() && (
            <button
              type="button"
              onClick={() => {
                setValue(page.description.trim())
                line.onChange(page.description.trim())
              }}
              className="mt-1.5 text-xs font-medium text-brand-hover underline"
            >
              Use your page description
            </button>
          )}
          <p className="mt-1.5 text-xs leading-relaxed text-fw-faint">
            Saved into the overview&apos;s page list, which goes out with this suggestion.
          </p>
        </>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-fw-muted">
            The {line.where} overview lists its pages, one line each. Reviewers will ask for this page&apos;s line.
          </p>
          {line.onAdd && (
            <button
              type="button"
              onClick={line.onAdd}
              className="mt-2 min-h-11 rounded-lg bg-brand px-3 text-xs font-semibold text-white hover:bg-brand-hover xl:min-h-0 xl:py-1.5"
            >
              Add it to the list
            </button>
          )}
        </>
      )}
    </PanelSection>
  )
}

function Tag({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
        on ? 'border-brand bg-brand/15 text-fw-strong' : 'border-fw-border text-fw-muted hover:border-brand/60 hover:text-fw-text'
      }`}
    >
      {children}
    </button>
  )
}

function MoveButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded text-fw-muted hover:bg-fw-surface hover:text-fw-strong disabled:opacity-30"
    >
      {children}
    </button>
  )
}

const LABEL = 'text-sm font-semibold text-fw-strong'
const HINT = 'mt-1 text-[0.8125rem] leading-relaxed text-fw-muted'

/** A new page's description, with the template's length range. Also on Send. */
export function DescriptionField({
  id,
  page,
  onChange,
  hint = 'What search engines show. Start with the topic, then name the tools, attacks or standards it covers.',
}: {
  id: string
  page: NewPage
  onChange: (page: NewPage) => void
  hint?: string
}) {
  const length = page.description.trim().length
  const [lo, hi] = DESCRIPTION_RANGE
  return (
    <>
      <label htmlFor={id} className={LABEL}>
        Description
      </label>
      <p className={HINT}>{hint}</p>
      {/* Right under the hint, where it's seen before the empty box. */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <AskAi path={page.path} />
      </div>
      <textarea
        id={id}
        value={page.description}
        onChange={(e) => onChange({ ...page, description: e.target.value.replace(/\n/g, ' ') })}
        rows={3}
        className="mt-2 w-full rounded-lg border border-fw-border bg-fw-surface-2 px-3 py-2 text-sm text-fw-text placeholder:text-fw-faint focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
      />
      <p className={`mt-1 text-xs ${length >= lo && length <= hi ? 'text-add' : 'text-fw-faint'}`}>
        {length} of {lo} to {hi} characters
      </p>
    </>
  )
}

// A prompt the contributor gives their own AI tool, which writes a description
// from the page (see descriptionPrompt.ts). The note says what to do with it;
// where the clipboard isn't allowed, the prompt is shown to copy by hand.
function AskAi({ path }: { path: string }) {
  const [state, setState] = useState<null | { failed: boolean; text: string }>(null)
  async function copy() {
    const text = descriptionPrompt(path)
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setState({ failed: false, text })
    } catch {
      setState({ failed: true, text })
    }
  }
  return (
    <>
      <button type="button" onClick={copy} className="text-xs font-medium text-brand-hover underline">
        Copy a prompt for your AI
      </button>
      {state && (
        <div role="status" className="basis-full rounded-lg bg-brand-soft/40 px-3 py-2 text-xs leading-relaxed text-fw-text">
          {state.failed ? (
            <>
              <p>Copy this into your AI chat, then paste its answer in the description below.</p>
              <textarea
                readOnly
                value={state.text}
                rows={5}
                onFocus={(e) => e.currentTarget.select()}
                className="mt-2 w-full rounded border border-fw-border bg-fw-surface-2 p-2 font-mono text-[0.6875rem] text-fw-muted"
              />
            </>
          ) : (
            <p>
              Copied. Paste it into your AI chat (ChatGPT, Claude, or any other), then paste its answer in the
              description below and check it reads right.
            </p>
          )}
          <button type="button" onClick={() => setState(null)} className="mt-1 text-fw-faint underline hover:text-fw-text">
            Close
          </button>
        </div>
      )}
    </>
  )
}

/** A new page's tags: the usual five first, the rest on request. Also on Send. */
export function TagPicker({
  page,
  onChange,
  hint = 'Who the page is for. Pre-picked from what this section usually uses.',
}: {
  page: NewPage
  onChange: (page: NewPage) => void
  hint?: string
}) {
  const [known, setKnown] = useState<string[]>([])
  const [more, setMore] = useState(false)
  const [own, setOwn] = useState('')
  useEffect(() => {
    fetchTags().then(setKnown)
  }, [])

  const tags = page.tags ?? []
  const others = [...new Set([...known, ...tags])].filter((t) => !PRIMARY_TAGS.includes(t))
  const shown = more ? others : others.filter((t) => tags.includes(t))
  const toggle = (t: string) =>
    onChange({ ...page, tags: tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t] })
  const addOwn = () => {
    const t = own.trim().replace(/\s+/g, ' ')
    if (t && !tags.includes(t)) onChange({ ...page, tags: [...tags, t] })
    setOwn('')
  }

  return (
    <>
      <span className={LABEL}>Tags</span>
      <p className={HINT}>{hint}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {[...PRIMARY_TAGS, ...shown].map((t) => (
          <Tag key={t} on={tags.includes(t)} onClick={() => toggle(t)}>
            {t}
          </Tag>
        ))}
      </div>
      {others.length > shown.length || more ? (
        <button
          type="button"
          onClick={() => setMore((m) => !m)}
          className="mt-2 text-xs font-medium text-brand-hover underline"
        >
          {more ? 'Fewer tags' : `More tags (${others.length - shown.length})`}
        </button>
      ) : null}
      <div className="mt-2 flex gap-2">
        <input
          value={own}
          onChange={(e) => setOwn(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addOwn()
            }
          }}
          placeholder="Another tag"
          aria-label="Add another tag"
          className="min-w-0 flex-1 rounded-lg border border-fw-border bg-fw-surface-2 px-2.5 py-1.5 text-xs text-fw-text placeholder:text-fw-faint focus:border-brand focus:outline-none"
        />
        <button
          type="button"
          onClick={addOwn}
          disabled={!own.trim()}
          className="rounded-lg border border-fw-border px-2.5 text-xs font-medium text-fw-text hover:border-brand disabled:opacity-40"
        >
          Add
        </button>
      </div>
    </>
  )
}

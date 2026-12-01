import { useEffect, useMemo, useRef, useState } from 'react'
import Preview from '../components/Preview.js'
import DiffView from '../components/DiffView.js'
import { ArrowDown, Card, ChevronDown } from '../components/ui.js'
import SidePanel, { PanelSection, RailIcons, usePanelHidden } from '../components/SidePanel.js'
import { annotateBlocks, changesOnly } from '../lib/inlineDiff.js'
import { joinBlocks } from '../lib/blocks.js'
import { headingSkips } from '../lib/headings.js'
import { MAP_PLACEHOLDERS, dropEmptySections, placeholdersLeft, stripPlaceholders } from '../lib/placeholders.js'
import type { Block, ContributorDirectory, Frontmatter, PageEntry } from '../lib/types.js'

// Step: review changes.
//
// The contributor sees their page rendered, with what they added highlighted
// and what they removed struck through in place, rather than a red/green
// unified diff, which is unreadable if you've never used git. The line-by-line
// diff is still available, one click away, for anyone who wants it.
export default function ReviewStep({
  blocks,
  fm,
  originalBody,
  contributors,
  dirty,
  isNew = false,
  mapNudge = null,
  framework = null,
  needed = [],
  onEdit,
  pagesBar = [],
  onCheckPage,
}: {
  /** What sending waits for, for a new page or framework (see Send). */
  needed?: { label: string; done: boolean; onFix?: () => void }[]
  /** Back to Write, on this page. */
  onEdit?: () => void
  /** A new framework's pages, to check one after another. */
  pagesBar?: { path: string; title: string; current: boolean }[]
  onCheckPage?: (path: string) => void
  blocks: Block[]
  fm: Frontmatter
  originalBody: string
  contributors: ContributorDirectory
  dirty: boolean
  /** A page written from scratch: its starter guidance should all be gone. */
  isNew?: boolean
  /** A new page its section map doesn't list yet: the overview that holds
   *  the map, and the two ways on. Never blocks sending. */
  mapNudge?: { where: PageEntry; onAdd: () => void; onSkip: () => void } | null
  /** The open page is in a new framework: the framework as a whole. */
  framework?: FrameworkCheck | null
}) {
  const [technical, setTechnical] = useState(false)
  const [panelHidden, setPanelHidden] = usePanelHidden()
  const [pendingJump, setPendingJump] = useState(0)
  const previewRef = useRef<HTMLDivElement>(null)
  const stop = useRef(0)

  const { body, changedBlocks, pieces } = useMemo(() => annotateBlocks(blocks), [blocks])

  // Opens on the changes alone, the way a pull request does; the whole page is
  // one click away, and so is each run of unchanged sections in between. With
  // nothing changed yet there's nothing to narrow down to, so it's the page.
  const [wholePage, setWholePage] = useState(false)
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const changesView = dirty && !wholePage
  // The page as it will be sent: without the placeholders still in it, a new
  // page's empty parts or a section map's empty new row.
  // A new page has nothing to compare with: everything in it is the
  // contributor's, and marked against the template it read as the template
  // crossed out. It shows plainly, whole.
  const shownBody = useMemo(
    () =>
      isNew
        ? dropEmptySections(stripPlaceholders(joinBlocks(blocks)))
        : stripPlaceholders(changesView ? changesOnly(blocks, pieces, expanded) : body, MAP_PLACEHOLDERS),
    [isNew, changesView, blocks, pieces, expanded, body],
  )
  const editedBody = useMemo(() => joinBlocks(blocks), [blocks])
  const skips = useMemo(() => headingSkips(editedBody), [editedBody])
  const leftover = useMemo(() => (isNew ? placeholdersLeft(editedBody) : 0), [isNew, editedBody])

  // On a long page a one-word fix is invisible until you find it, so the count
  // is the control that takes you there — and takes you to the next one on each
  // further click.
  function jumpToChange() {
    const root = previewRef.current
    if (!root) return
    const stops = changedElements(root)
    if (stops.length === 0) return
    const target = stops[stop.current % stops.length]
    stop.current++
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target.classList.remove('fw-jump')
    void target.offsetWidth // restart the flash if it's the same element again
    target.classList.add('fw-jump')
  }

  function handleCount() {
    if (!dirty) return
    // Coming from the technical view, the page has to render before it can be
    // scrolled; the effect below picks it up once it has.
    if (technical) {
      setTechnical(false)
      setPendingJump((n) => n + 1)
      return
    }
    jumpToChange()
  }

  useEffect(() => {
    if (!technical && pendingJump) jumpToChange()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [technical, pendingJump])

  const card = (
    <Card
      className={`mx-auto flex h-[72vh] h-[72dvh] w-full max-w-4xl flex-col overflow-hidden p-0 ${
        isNew ? 'xl:h-auto xl:min-h-[72vh] xl:max-w-none xl:flex-1 xl:rounded-l-none' : ''
      }`}
    >
      {/* Narrow: the controls go under the title rather than squeezing it
          into a column a word wide. */}
      <div className="flex flex-col gap-2 border-b border-fw-border px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fw-strong">
            {isNew ? 'Check your new page' : 'Check your changes'}
          </h2>
          {pagesBar.length > 1 && (
            <nav aria-label="Pages of the framework" className="mt-0.5 flex flex-wrap gap-x-1.5 text-xs text-fw-muted">
              {pagesBar.map((p, i) => (
                <span key={p.path}>
                  {i > 0 && <span className="mr-1.5 text-fw-faint">·</span>}
                  {p.current ? (
                    <span className="font-semibold text-fw-strong">{p.title}</span>
                  ) : (
                    <button type="button" onClick={() => onCheckPage?.(p.path)} className="hover:text-fw-text hover:underline">
                      {p.title}
                    </button>
                  )}
                </span>
              ))}
            </nav>
          )}
          <p className="text-xs text-fw-faint">
            {isNew
              ? 'The page as it will be published. Empty sections are left out.'
              : dirty
                ? 'Your additions are highlighted, removals are crossed out.'
                : 'You haven’t changed anything yet.'}
          </p>
        </div>
        <div className={`flex flex-wrap items-center gap-2 sm:shrink-0 sm:flex-nowrap ${isNew ? 'hidden' : ''}`}>
        {dirty && !technical && (
          <div role="group" aria-label="What to show" className="flex rounded-full bg-fw-surface-2 p-0.5 text-xs font-medium">
            {[
              { whole: false, label: 'Changes only' },
              { whole: true, label: 'Whole page' },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                aria-pressed={wholePage === o.whole}
                onClick={() => {
                  setWholePage(o.whole)
                  setExpanded(new Set())
                  stop.current = 0
                }}
                className={`rounded-full px-2.5 py-1 transition-colors ${
                  wholePage === o.whole ? 'bg-fw-surface text-fw-strong shadow-sm' : 'text-fw-muted hover:text-fw-text'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={handleCount}
          disabled={!dirty}
          title={dirty ? 'Jump to the next change' : undefined}
          className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
            dirty
              ? 'bg-brand-soft text-brand-hover hover:bg-brand hover:text-white'
              : 'cursor-default bg-fw-surface-2 text-fw-faint'
          }`}
        >
          {dirty
            ? `${changedBlocks} section${changedBlocks === 1 ? '' : 's'} changed`
            : 'No changes'}
          {/* The arrow says it goes somewhere: each press scrolls to the next
              change, which a count on its own doesn't suggest. */}
          {dirty && <ArrowDown width={13} height={13} aria-hidden />}
        </button>
        </div>
      </div>

      {/* A new page's notices are in the panel instead (see CheckPanel). */}
      {!isNew && mapNudge && <MapNudge {...mapNudge} />}
      {!isNew && skips.length > 0 && <HeadingSkips skips={skips} />}
      {!isNew && leftover > 0 && (
        // A new page's template parts still holding only their placeholder.
        // They're left out of what's sent, so an empty one would just be
        // missing from the page: said here, while it's one step back to write.
        <div className="border-b border-fw-border bg-brand-soft/50 px-5 py-2.5 text-[0.7813rem] leading-relaxed text-fw-text">
          <p className="font-semibold text-fw-strong">
            {leftover === 1 ? '1 section still empty' : `${leftover} sections still empty`}
          </p>
          <p className="mt-0.5 text-fw-muted">
            The grey hints in the editor show where. Empty sections are left out of what you send, so write them
            or leave them out on purpose.
          </p>
        </div>
      )}

      <div className="min-h-0 flex-1 basis-0 overflow-hidden bg-fw-bg">
        {technical ? (
          <DiffView original={originalBody} edited={editedBody} />
        ) : (
          <Preview
            body={shownBody}
            frontmatter={fm}
            contributors={contributors}
            scrollRef={previewRef}
            onExpandGap={(id) => setExpanded((e) => new Set(e).add(id))}
          />
        )}
      </div>

      <button
        onClick={() => setTechnical((t) => !t)}
        className="flex items-center gap-1.5 border-t border-fw-border px-5 py-2.5 text-xs font-medium text-fw-faint transition-colors hover:bg-fw-surface-2 hover:text-fw-text"
      >
        <ChevronDown className={technical ? 'rotate-180' : ''} />
        {technical ? 'Back to the page view' : 'Technical view (line by line)'}
      </button>
    </Card>
  )
  if (!isNew) return card

  const review = [
    ...(framework
      ? []
      : leftover > 0
        ? [{ label: `${leftover} section${leftover === 1 ? '' : 's'} still empty`, action: 'Show me', onClick: onEdit }]
        : []),
    ...skips.map((sk) => ({ label: `A heading skips a level: “${sk.heading.text}”`, action: 'Fix', onClick: onEdit })),
  ]
  return (
    <div className={`xl:-mx-14 xl:flex xl:items-stretch`}>
      <CheckPanel
        needed={needed}
        framework={framework}
        mapNudge={mapNudge}
        review={review}
        hidden={panelHidden}
        onHide={() => setPanelHidden(true)}
        onShow={() => setPanelHidden(false)}
      />
      {/* As tall as the panel beside it, and never shorter than usual. */}
      <div className="min-w-0 xl:flex xl:flex-1 xl:flex-col">{card}</div>
    </div>
  )
}

const LEVEL_NAMES: Record<number, string> = {
  1: 'the page title',
  2: 'a heading',
  3: 'a subheading',
  4: 'a small heading',
}
const levelName = (n: number) => LEVEL_NAMES[n] ?? `a level ${n} heading`

// A heading that skips a level. The edit step's menu won't make one, but it can
// still happen, e.g. by turning a subheading into a heading above the small
// headings that were under it. The docs' automatic check would fail the pull
// request, so it's said here, while it's one step back to fix.
function HeadingSkips({ skips }: { skips: ReturnType<typeof headingSkips> }) {
  return (
    <div className="border-b border-fw-border bg-brand-soft/50 px-5 py-2.5 text-[0.7813rem] leading-relaxed text-fw-text">
      <p className="font-semibold text-fw-strong">
        {skips.length === 1 ? 'A heading skips a level' : `${skips.length} headings skip a level`}
      </p>
      <ul className="mt-1 space-y-0.5 text-fw-muted">
        {skips.map(({ heading, above }, i) => (
          <li key={i}>
            &ldquo;{heading.text}&rdquo; is {levelName(heading.level)} straight under{' '}
            {levelName(above.level)}, &ldquo;{above.text}&rdquo;. Go back and make it{' '}
            {levelName(above.level + 1)}.
          </li>
        ))}
      </ul>
      <p className="mt-1 text-fw-faint">
        Headings go down one level at a time. The docs&apos; automatic check
        fails a page that skips one.
      </p>
    </div>
  )
}

// The page elements carrying a change mark, in document order and de-duplicated:
// a paragraph with four edited words is one stop, not four.
function changedElements(root: HTMLElement): HTMLElement[] {
  const article = root.querySelector('article') ?? root
  const stops: HTMLElement[] = []
  const MARKS = '.fw-ins, .fw-del, .fw-code-ins, .fw-code-del'
  for (const mark of root.querySelectorAll<HTMLElement>(MARKS)) {
    let el: HTMLElement = mark
    while (el.parentElement && el.parentElement !== article) el = el.parentElement
    if (el.parentElement === article && stops[stops.length - 1] !== el) stops.push(el)
  }
  return stops
}

/** What Check shows about a new framework as a whole. */
export interface FrameworkCheck {
  name: string
  slug: string
  /** Overview first, in sidebar order: each page's empty sections, by name. */
  pages: { path: string; title: string; empty: string[] }[]
  /** Pages whose row in the overview's map has no line yet. */
  rowsMissing: string[]
  /** Open a page to write in it. */
  onOpen: (path: string) => void
  onAddPage: () => void
  listing: ListingOffer | null
}

/** Its paragraph in Overview of each framework. */
export interface ListingOffer {
  state: 'offer' | 'added' | 'skipped'
  paragraph: string
  /** The frameworks it goes between, once the page has been read. */
  prev: string | null
  next: string | null
  onAdd: (paragraph: string) => void
  onSkip: () => void
}

const CHIP = 'shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium'
const LINK = 'shrink-0 text-xs font-medium text-brand-hover underline'
const Dot = ({ done }: { done: boolean }) => (
  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${done ? 'bg-add' : 'bg-warn'}`} aria-hidden />
)

// Every Check notice for a new page or framework, in the panel beside the
// preview, so the preview keeps the whole card. What sending waits for first,
// then the framework as a whole, then what reviewers will ask about. Only the
// first group blocks sending.
function CheckPanel({
  needed,
  framework,
  mapNudge,
  review,
  hidden,
  onHide,
  onShow,
}: {
  hidden: boolean
  onHide: () => void
  onShow: () => void
  needed: { label: string; done: boolean; onFix?: () => void }[]
  framework: FrameworkCheck | null
  mapNudge: { where: PageEntry; onAdd: () => void; onSkip: () => void } | null
  review: { label: string; action: string; onClick?: () => void }[]
}) {
  const empty = framework ? framework.pages.flatMap((p) => p.empty.map(() => p.path)) : []
  const items = [
    ...(empty.length
      ? [{ label: `${empty.length} section${empty.length === 1 ? '' : 's'} still empty`, action: 'Show me', onClick: () => framework!.onOpen(empty[0]) }]
      : []),
    ...(framework?.rowsMissing.length
      ? [
          {
            label: `${framework.rowsMissing.length} overview row${framework.rowsMissing.length === 1 ? ' has' : 's have'} no summary`,
            action: 'Write it',
            onClick: () => framework.onOpen(framework.pages[0].path),
          },
        ]
      : []),
    ...review,
  ]
  const left = needed.filter((n) => !n.done).length
  const toReview = items.length + (mapNudge ? 1 : 0)
  const count = [left && `${left} needed`, toReview && `${toReview} to review`].filter(Boolean).join(', ')
  return (
    <SidePanel
      title="Before you send"
      status={left ? `${left} thing${left === 1 ? '' : 's'} needed before you can send` : 'Nothing here stops you sending'}
      count={count}
      hidden={hidden}
      onHide={onHide}
      onShow={onShow}
      needed={left}
      review={toReview}
      groups={[
        ...(needed.length ? [{ id: 'ck-needed', label: 'Needed to send', icon: RailIcons.check, attention: left > 0 }] : []),
        ...(framework ? [{ id: 'ck-framework', label: framework.name, icon: RailIcons.folder }] : []),
        ...(toReview ? [{ id: 'ck-review', label: 'Reviewers will ask about', icon: RailIcons.list, attention: true }] : []),
        ...(framework?.listing ? [{ id: 'ck-listing', label: 'Overview of each framework', icon: RailIcons.page }] : []),
      ]}
    >
      {needed.length > 0 && (
        <PanelSection id="ck-needed" title="Needed to send">
          <ul className="space-y-1.5 text-[0.8125rem] text-fw-text">
            {needed.map((n) => (
              <li key={n.label} className="flex gap-2">
                <Dot done={n.done} />
                <span className="min-w-0 flex-1">{n.label}</span>
                {!n.done && n.onFix && (
                  <button type="button" onClick={n.onFix} className={LINK}>
                    Add
                  </button>
                )}
              </li>
            ))}
          </ul>
        </PanelSection>
      )}

      {framework && (
        <PanelSection
          id="ck-framework"
          title={framework.name}
          aside={<span className={`${CHIP} bg-add-soft text-add`}>New framework</span>}
        >
          <p className="-mt-1 mb-2 font-mono text-[0.6875rem] text-fw-faint">
            /{framework.slug}, {framework.pages.length} page{framework.pages.length === 1 ? '' : 's'}
          </p>
          <ul className="space-y-1 text-[0.8125rem] text-fw-text">
            {framework.pages.map((p) => (
              <li key={p.path} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{p.title}</span>
                {p.empty.length ? (
                  <span className={`${CHIP} bg-warn-soft text-warn`}>
                    {p.empty.length} section{p.empty.length === 1 ? '' : 's'} empty
                  </span>
                ) : (
                  <span className={`${CHIP} bg-add-soft text-add`}>Ready</span>
                )}
              </li>
            ))}
          </ul>
          {framework.pages.length === 1 && (
            <p className="mt-2.5 text-xs leading-relaxed text-fw-muted">
              Only the overview so far, and that&apos;s a fine start. Reviewers can agree on the scope first.{' '}
              <button type="button" onClick={framework.onAddPage} className="font-medium text-brand-hover underline">
                Add a page now
              </button>
            </p>
          )}
        </PanelSection>
      )}

      {(items.length > 0 || mapNudge) && (
        <PanelSection id="ck-review" title="Reviewers will ask about">
          <ul className="space-y-1.5 text-[0.8125rem] text-fw-text">
            {items.map((it) => (
              <li key={it.label} className="flex gap-2">
                <Dot done={false} />
                <span className="min-w-0 flex-1">{it.label}</span>
                {it.onClick && (
                  <button type="button" onClick={it.onClick} className={LINK}>
                    {it.action}
                  </button>
                )}
              </li>
            ))}
            {mapNudge && (
              <li className="flex gap-2">
                <Dot done={false} />
                <span className="min-w-0 flex-1">
                  Its line in the {[mapNudge.where.frameworkTitle, ...mapNudge.where.subdirTitles].join(' › ')} overview
                  <span className="mt-1 flex gap-3">
                    <button type="button" onClick={mapNudge.onAdd} className={LINK}>
                      Add it
                    </button>
                    <button type="button" onClick={mapNudge.onSkip} className="text-xs text-fw-muted underline">
                      Send without it
                    </button>
                  </span>
                </span>
              </li>
            )}
          </ul>
        </PanelSection>
      )}

      {framework?.listing && (
        <PanelSection id="ck-listing">
          <ListingCard name={framework.name} slug={framework.slug} {...framework.listing} />
        </PanelSection>
      )}
    </SidePanel>
  )
}

// Overview of each framework introduces every framework in a paragraph. Added
// at Send, wrapped in <DevOnly> like every framework not yet on the main site.
// Offered once; the paragraph can be changed before and after adding it.
function ListingCard({ name, slug, state, paragraph, prev, next, onAdd, onSkip }: ListingOffer & { name: string; slug: string }) {
  const [editing, setEditing] = useState(false)
  const [preview, setPreview] = useState(false)
  const [text, setText] = useState(paragraph)
  useEffect(() => setText(paragraph), [paragraph])
  if (state === 'skipped') {
    return (
      <p className="text-xs text-fw-muted">
        Not added to Overview of each framework.{' '}
        <button type="button" onClick={() => onAdd(paragraph)} className="font-medium text-brand-hover underline">
          Add it after all
        </button>
      </p>
    )
  }
  const placed = prev && next ? `between ${prev} and ${next}` : prev ? `after ${prev}` : next ? `before ${next}` : ''
  const btn = 'min-h-11 rounded-lg px-3 text-xs font-semibold xl:min-h-0 xl:py-1.5'
  return (
    <div className="rounded-xl border border-brand/40 bg-brand-soft/30 p-3 text-[0.8125rem] leading-relaxed">
      <p className="font-semibold text-fw-strong">
        {state === 'added' ? 'Added to Overview of each framework' : 'Add it to Overview of each framework'}
      </p>
      <p className="mt-1 text-xs text-fw-muted">
        A short paragraph, draft-only{placed && `, ${placed}`}.
      </p>
      {editing ? (
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
          rows={4}
          aria-label={`Paragraph about ${name}`}
          className="mt-2 w-full rounded-lg border border-fw-border bg-fw-surface-2 px-2.5 py-2 text-xs text-fw-text focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
        />
      ) : (
        <button type="button" onClick={() => setPreview((v) => !v)} className="mt-1.5 text-xs font-medium text-brand-hover underline">
          {preview ? 'Hide the preview' : 'Preview it'}
        </button>
      )}
      {preview && !editing && (
        <div className="mt-2 rounded-lg border border-fw-border bg-fw-surface px-3 py-2">
          <p className="font-semibold text-fw-strong">{name}</p>
          <p className={`mt-1 text-xs ${text.trim() ? 'text-fw-text' : 'text-fw-faint'}`}>
            {text.trim() || 'One or two sentences on what this framework covers.'}
          </p>
          <p className="mt-1 text-xs text-brand-hover underline">Explore the {name} framework →</p>
          <p className="sr-only">Links to /{slug}/overview</p>
        </div>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {editing ? (
          <button
            type="button"
            onClick={() => {
              setEditing(false)
              if (state === 'added') onAdd(text)
            }}
            className={`${btn} bg-brand text-white hover:bg-brand-hover`}
          >
            Done
          </button>
        ) : state === 'offer' ? (
          <>
            <button type="button" onClick={() => onAdd(text)} className={`${btn} bg-brand text-white hover:bg-brand-hover`}>
              Add it
            </button>
            <button type="button" onClick={onSkip} className={`${btn} text-fw-text hover:bg-fw-surface-2`}>
              Send without it
            </button>
          </>
        ) : (
          <button type="button" onClick={onSkip} className={`${btn} text-fw-text hover:bg-fw-surface-2`}>
            Take it out
          </button>
        )}
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className={`${btn} text-brand-hover hover:bg-fw-surface-2`}>
            Edit
          </button>
        )}
      </div>
    </div>
  )
}

// Every overview maps its section's pages, one line each, and reviewers ask for
// a new page's row when it's missing. Offered, not added: the row needs a line
// only the contributor can write.
function MapNudge({ where, onAdd, onSkip }: { where: PageEntry; onAdd: () => void; onSkip: () => void }) {
  const name = [where.frameworkTitle, ...where.subdirTitles].join(' › ')
  return (
    <div className="border-b border-fw-border bg-brand-soft/50 px-5 py-3.5 text-[0.8125rem] leading-relaxed text-fw-text">
      <p className="font-semibold text-fw-strong">One more step: list your page in the {name} overview</p>
      <p className="mt-1 text-fw-muted">
        Every overview has a map of its pages, each with one line on what it covers. Readers use it to find their
        way, and reviewers will ask for it if it&apos;s missing. It&apos;s one line, and it goes out with this same
        suggestion.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onAdd}
          className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-hover"
        >
          Add it to the map
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="rounded-lg border border-fw-border px-3 py-1.5 text-xs font-semibold text-fw-text hover:border-brand"
        >
          Send without it
        </button>
      </div>
    </div>
  )
}

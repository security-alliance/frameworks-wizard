import { joinBlocks, splitBlocks, updateBlock } from './blocks.js'
import { applyDraft, clearDraft, readDraft, readSuggestion, restoreDraft, saveDraft, saveSuggestion } from './drafts.js'
import type { Draft, Suggestion } from './drafts.js'
import { splitFrontmatter, toPageEntry } from './github.js'
import {
  frameworkOverviewStarter,
  linkOf,
  listNewPages,
  newPageRaw,
  readNewPage,
  removeNewPage,
  saveNewPage,
  slugify,
} from './newPages.js'
import type { NewPage } from './newPages.js'
import { PLACEHOLDERS, TEMPLATE_PLACEHOLDERS } from './placeholders.js'
import type { FrameworkGroup, PageEntry } from './types.js'

// Frameworks a contributor is starting, kept in this browser.
//
// A new framework is a folder of new pages: its overview, made with it, and
// any pages added after. The pages are ordinary new pages (newPages.ts); this
// file keeps what belongs to the framework as a whole, its name and the
// contributor's answers about it, and what follows from a page being in one:
// where it sits in the page list, and its row in the overview's page map,
// which the wizard keeps up to date itself.

const KEY = 'fw-new-frameworks'
const DOCS_ROOT = 'docs/pages/'

export interface NewFramework {
  /** Its folder: `docs/pages/<slug>/`. */
  slug: string
  /** As the sidebar will show it. */
  title: string
  createdAt: number
  /** "I'd like to steward this framework", on the Send step. */
  stewardInterest: boolean
  /** Its paragraph in Overview of each framework: added (with the text it
   *  says), or left out. Unset until the contributor chooses. */
  listedInOverviewOfEach?: 'added' | 'skipped'
  overviewOfEachText?: string
}

function readAll(): Record<string, NewFramework> {
  try {
    const raw = localStorage.getItem(KEY)
    const all = raw ? (JSON.parse(raw) as Record<string, NewFramework>) : {}
    return all && typeof all === 'object' ? all : {}
  } catch {
    return {}
  }
}

function writeAll(all: Record<string, NewFramework>): boolean {
  try {
    if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all))
    else localStorage.removeItem(KEY)
    return true
  } catch {
    return false
  }
}

export const listNewFrameworks = (): NewFramework[] =>
  Object.values(readAll()).sort((a, b) => a.createdAt - b.createdAt)

export const readNewFramework = (slug: string): NewFramework | null => readAll()[slug] ?? null

export function saveNewFramework(fw: NewFramework): boolean {
  return writeAll({ ...readAll(), [fw.slug]: fw })
}

function removeNewFrameworkRecord(slug: string): void {
  const all = readAll()
  delete all[slug]
  writeAll(all)
}

export const frameworkOverviewPath = (slug: string) => `${DOCS_ROOT}${slug}/overview.mdx`

/** The new framework a page belongs to, if it's in one. The one test for it. */
export function newFrameworkOf(path: string): NewFramework | null {
  if (!path.startsWith(DOCS_ROOT)) return null
  const slug = path.slice(DOCS_ROOT.length).split('/')[0]
  return path.split('/').length > 3 ? readNewFramework(slug) : null
}

export const isFrameworkOverview = (path: string) => {
  const fw = newFrameworkOf(path)
  return !!fw && path === frameworkOverviewPath(fw.slug)
}

/** A framework and its overview, made together. */
export function startFramework(title: string): { framework: NewFramework; overview: NewPage } {
  const slug = slugify(title)
  const now = Date.now()
  return {
    framework: { slug, title, createdAt: now, stewardInterest: false },
    overview: {
      path: frameworkOverviewPath(slug),
      title,
      description: '',
      // Nothing to suggest tags from yet: none are pre-picked.
      tags: [],
      after: '',
      starter: frameworkOverviewStarter(slug, title),
      createdAt: now,
    },
  }
}

/* ------------------------------------------------------------------ *
 * its pages, in order
 * ------------------------------------------------------------------ */

/**
 * The framework's pages in sidebar order: its overview, then each page right
 * after the page it was placed after; pages placed after the same page keep
 * the order they were created in. The Worker orders the sidebar with the same
 * rule (`orderFrameworkPages` in functions/_lib/sidebar.ts). A page placed
 * after one that's gone goes last.
 */
export function frameworkPages(slug: string, all: NewPage[] = listNewPages()): NewPage[] {
  const overviewPath = frameworkOverviewPath(slug)
  const mine = all.filter((p) => p.path.startsWith(`${DOCS_ROOT}${slug}/`)).sort((a, b) => a.createdAt - b.createdAt)
  const overview = mine.find((p) => p.path === overviewPath)
  const out: NewPage[] = overview ? [overview] : []
  const placed = new Map<string, string>()
  let pending = mine.filter((p) => p !== overview)
  while (pending.length) {
    const left: NewPage[] = []
    for (const p of pending) {
      let at = out.findIndex((x) => linkOf(x.path) === p.after)
      if (at < 0) {
        left.push(p)
        continue
      }
      while (at + 1 < out.length && placed.get(linkOf(out[at + 1].path)) === p.after) at++
      out.splice(at + 1, 0, p)
      placed.set(linkOf(p.path), p.after)
    }
    if (left.length === pending.length) {
      out.push(...left)
      break
    }
    pending = left
  }
  return out
}

// In a new framework every page is placed after another new page, so the
// pages are kept as a chain: each one after the page right above it. Moving
// or removing one re-anchors the pages around it, so no two pages ever claim
// the same place.
function rechain(order: NewPage[]): void {
  order.forEach((p, i) => {
    if (i === 0) return
    const after = linkOf(order[i - 1].path)
    if (p.after !== after || p.before) saveNewPage({ ...p, after, before: undefined })
  })
}

/** Put a page of a new framework right after `after` (a link), or last if
 *  that's not one of its pages. Its other details are saved as they are. */
export function placeFrameworkPage(slug: string, page: NewPage, after: string): void {
  const order = frameworkPages(slug).filter((p) => p.path !== page.path)
  let at = order.findIndex((p) => linkOf(p.path) === after)
  if (at < 0) at = order.length - 1
  order.splice(at + 1, 0, page)
  saveNewPage(page)
  rechain(order)
}

/** Take a page out of a new framework; the page below it moves up. */
export function removeFrameworkPage(slug: string, path: string): void {
  const order = frameworkPages(slug).filter((p) => p.path !== path)
  removeNewPage(path)
  rechain(order)
}

/**
 * The page list with this browser's new frameworks in it, each at its
 * alphabetical place among the frameworks. Introduction, Guides and the other
 * groups outside Frameworks keep their places.
 */
export function withNewFrameworks(
  groups: FrameworkGroup[],
  frameworks: NewFramework[],
  pages: NewPage[],
): FrameworkGroup[] {
  if (!frameworks.length) return groups
  const out = [...groups]
  for (const fw of frameworks) {
    const overviewPath = frameworkOverviewPath(fw.slug)
    const entries: PageEntry[] = frameworkPages(fw.slug, pages).map((p) => ({
      ...toPageEntry(p.path),
      title: p.path === overviewPath ? 'Overview' : p.title,
      frameworkTitle: fw.title,
      isNew: true,
    }))
    const group: FrameworkGroup = { framework: fw.slug, title: fw.title, pages: entries, isFramework: true, isNew: true }
    const after = out.findIndex((g) => g.isFramework && g.title.localeCompare(fw.title, 'en', { sensitivity: 'base' }) > 0)
    if (after >= 0) {
      out.splice(after, 0, group)
    } else {
      let last = -1
      out.forEach((g, i) => g.isFramework && (last = i))
      out.splice(last >= 0 ? last + 1 : out.length, 0, group)
    }
  }
  return out
}

/* ------------------------------------------------------------------ *
 * the overview's page map
 * ------------------------------------------------------------------ */

const MAP_HEAD = /^##\s+What this framework covers\s*$/
const ROW_RE = /^\s*(?:\d+[.)]|[-*+])\s+\[[^\]]*\]\((\/[^)#\s]+)\)\s*(.*)$/
const ITEM_START = /^\s*(?:\d+[.)]|[-*+])\s/

/**
 * The section holding a new framework's page map, with one numbered row per
 * page in `rows`, in that order. Each row is the page's title, linked, and the
 * line the contributor wrote about it, kept by its link when the page moves or
 * is renamed (a placeholder until they write one). Rows for pages no longer in
 * the framework go. Anything else in the section is left as it is. With no
 * rows, the hint holds the list's place.
 */
export function syncFrameworkMap(text: string, slug: string, rows: { route: string; title: string }[]): string {
  const lines = text.split('\n')
  const head = lines.findIndex((l) => MAP_HEAD.test(l))
  if (head < 0) return text
  let end = lines.findIndex((l, i) => i > head && /^#{1,2}\s/.test(l))
  if (end < 0) end = lines.length

  const summaries = new Map<string, string>()
  const kept: string[] = []
  let insertAt = -1
  for (let i = head + 1; i < end; i++) {
    const line = lines[i]
    const row = ROW_RE.exec(line)
    if (row && row[1].startsWith(`/${slug}/`)) {
      // The row and its wrapped lines are the wizard's to rewrite.
      const parts = [row[2]]
      while (i + 1 < end && lines[i + 1].trim() !== '' && !ITEM_START.test(lines[i + 1])) parts.push(lines[++i].trim())
      const summary = parts
        .join(' ')
        .replace(/^\s*(?::|—|-)\s*/, '')
        .trim()
      if (summary && summary !== PLACEHOLDERS.frameworkRow) summaries.set(row[1], summary)
      if (insertAt < 0) insertAt = kept.length
      continue
    }
    if (line.trim() === PLACEHOLDERS.mapIntro) {
      if (insertAt < 0) insertAt = kept.length
      continue
    }
    kept.push(line)
  }
  if (insertAt < 0) insertAt = kept.length

  const list = rows.length
    ? rows.map(
        (r, i) =>
          `${i + 1}. [${r.title.replace(/[[\]]/g, '')}](${r.route}): ${summaries.get(r.route) ?? PLACEHOLDERS.frameworkRow}`,
      )
    : [PLACEHOLDERS.mapIntro]
  const section = [...kept.slice(0, insertAt), '', ...list, '', ...kept.slice(insertAt)]
  // One blank line around the list and between paragraphs, none at the ends.
  const tidy = section.filter((l, i) => l.trim() !== '' || (i > 0 && section[i - 1].trim() !== ''))
  while (tidy.length && tidy[tidy.length - 1].trim() === '') tidy.pop()
  const rest = lines.slice(end)
  return [...lines.slice(0, head + 1), '', ...tidy, ...(rest.length ? ['', ...rest] : [])].join('\n')
}

/**
 * Bring a new framework's page map up to date with its pages, in the
 * overview's draft, the way "Add it to the map" edits an overview: the
 * overview's starter stays as it was made. True if the map changed.
 */
export function refreshFrameworkMap(slug: string): boolean {
  const overview = readNewPage(frameworkOverviewPath(slug))
  if (!overview) return false
  const rows = frameworkPages(slug)
    .filter((p) => p.path !== overview.path)
    .map((p) => ({ route: linkOf(p.path), title: p.title }))
  const base = splitBlocks(splitFrontmatter(newPageRaw(overview)).body)
  const draft = readDraft(overview.path)
  const blocks = draft ? applyDraft(base, draft).blocks : base
  const block = blocks.find((b) => b.text.split('\n').some((l) => MAP_HEAD.test(l)))
  if (!block) return false
  const next = syncFrameworkMap(block.text, slug, rows)
  if (next === block.text) return false
  saveDraft(overview.path, updateBlock(blocks, block.id, next))
  return true
}

/** The page map's rows still waiting for their line, by link. */
export function rowsWithoutSummary(overviewText: string, slug: string): string[] {
  return overviewText
    .split('\n')
    .map((l) => ROW_RE.exec(l))
    .filter((m): m is RegExpExecArray => !!m && m[1].startsWith(`/${slug}/`) && m[2].includes(PLACEHOLDERS.frameworkRow))
    .map((m) => m[1])
}

/** A new page's body as it is in this browser: its starter, with its draft. */
export function newPageBody(page: NewPage): string {
  const base = splitBlocks(splitFrontmatter(newPageRaw(page)).body)
  const draft = readDraft(page.path)
  return joinBlocks(draft ? applyDraft(base, draft).blocks : base)
}

/**
 * The parts of a new page still holding their placeholder, by the name a
 * reader would find them under: the Key Takeaway, the introduction, or the
 * heading above. A page map row waiting for its line isn't counted here
 * (`rowsWithoutSummary` is).
 */
export function emptySections(text: string): string[] {
  const out: string[] = []
  let heading: string | null = null
  const checks = TEMPLATE_PLACEHOLDERS.filter((p) => p !== PLACEHOLDERS.frameworkRow && p !== PLACEHOLDERS.mapIntro)
  for (const line of text.split('\n')) {
    const h = /^#{2,6}\s+(.*)$/.exec(line)
    const holds = checks.find((p) => line.trimEnd().endsWith(p))
    if (h) {
      heading = h[1].trim()
      if (holds) out.push('an unnamed section')
      continue
    }
    if (!holds) continue
    const name =
      holds === PLACEHOLDERS.takeaway || holds === PLACEHOLDERS.frameworkTakeaway
        ? 'Key Takeaway'
        : heading && !checks.includes(heading)
          ? heading
          : heading
            ? 'an unnamed section'
            : 'the introduction'
    if (!out.includes(name)) out.push(name)
  }
  return out
}

/**
 * At Send: a page map with no rows (an overview sent on its own) goes with
 * its heading, rather than publishing an empty section. Run after the
 * placeholders are stripped.
 */
export function dropEmptyMap(text: string): string {
  const lines = text.split('\n')
  const head = lines.findIndex((l) => MAP_HEAD.test(l))
  if (head < 0) return text
  let end = lines.findIndex((l, i) => i > head && /^#{1,2}\s/.test(l))
  if (end < 0) end = lines.length
  if (lines.slice(head + 1, end).some((l) => l.trim() !== '')) return text
  lines.splice(head, end - head)
  return lines.join('\n')
}

/* ------------------------------------------------------------------ *
 * discarding, and undoing it
 * ------------------------------------------------------------------ */

export interface FrameworkSnapshot {
  framework: NewFramework
  pages: NewPage[]
  drafts: Record<string, Draft>
  suggestion: Suggestion
}

/** Remove a framework with its pages and their drafts; what it returns puts
 *  them all back (`restoreFramework`). */
export function discardFramework(slug: string): FrameworkSnapshot | null {
  const framework = readNewFramework(slug)
  if (!framework) return null
  const pages = frameworkPages(slug)
  const drafts: Record<string, Draft> = {}
  for (const p of pages) {
    const d = readDraft(p.path)
    if (d) drafts[p.path] = d
  }
  const snapshot = { framework, pages, drafts, suggestion: readSuggestion() }
  for (const p of pages) {
    clearDraft(p.path)
    removeNewPage(p.path)
  }
  removeNewFrameworkRecord(slug)
  return snapshot
}

export function restoreFramework(s: FrameworkSnapshot): void {
  saveNewFramework(s.framework)
  for (const p of s.pages) saveNewPage(p)
  for (const [path, d] of Object.entries(s.drafts)) restoreDraft(path, d)
  saveSuggestion(s.suggestion)
}

/** Once it's sent: the framework's record goes, its pages go with the drafts sent. */
export function forgetFramework(slug: string): void {
  removeNewFrameworkRecord(slug)
}

/* ------------------------------------------------------------------ *
 * Overview of each framework
 * ------------------------------------------------------------------ */

// The intro page that introduces every framework in a short paragraph. A new
// framework's paragraph goes in wrapped in <DevOnly>, as every framework not
// yet on the main site is, and is added at Send rather than as a draft: the
// editor shows a page's components as frames around existing text, and a new
// frame inside a section can't be drawn as one.

export const FRAMEWORK_LIST_PATH = 'docs/pages/intro/overview-of-each-framework.mdx'

/** The paragraph, started from the overview's description: "This framework
 *  covers …", without a leading "<Name> framework:". Empty if there's none. */
export function frameworkParagraph(name: string, description: string): string {
  const escape = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let d = description
    .trim()
    .replace(new RegExp(`^${escape}(?:\\s+framework)?\\s*:\\s*`, 'i'), '')
    .trim()
  if (!d) return ''
  if (!/[.!?]$/.test(d)) d += '.'
  // Lowercased to follow the lead-in, unless it starts with an acronym ("DNS").
  const first = /^[A-Z][^A-Z]/.test(d) ? d.charAt(0).toLowerCase() : d.charAt(0)
  return `This framework covers ${first}${d.slice(1)}`
}

// The docs keep prose lines under 120 characters.
function wrap(text: string, width = 120): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) out.push(line)
  return out
}

/** The section as it goes into the page. */
export function frameworkListSection(name: string, slug: string, paragraph: string): string[] {
  return [
    '<DevOnly>',
    '',
    `## ${name}`,
    '',
    ...wrap(paragraph.trim() || PLACEHOLDERS.frameworkSummary),
    '',
    `[Explore the ${name} framework →](/${slug}/overview)`,
    '',
    '</DevOnly>',
  ]
}

/**
 * The page with the framework's section at its alphabetical place among the
 * frameworks' sections, and which frameworks it sits between. Sections are
 * placed by their framework's sidebar name (`frameworkTitles`, by folder), so
 * "Insider Threats (DPRK IT Workers)" counts as DPRK IT Workers. Sections for
 * anything that isn't a framework, like SEAL Certifications, are passed over.
 */
export function insertFrameworkSection(
  text: string,
  name: string,
  slug: string,
  paragraph: string,
  frameworkTitles: Map<string, string>,
): { text: string; prev: string | null; next: string | null } | null {
  const lines = text.split('\n')
  const sections: { start: number; end: number; heading: string; title: string }[] = []
  const heads = lines.map((l, i) => (/^##\s+/.test(l) ? i : -1)).filter((i) => i >= 0)
  heads.forEach((h, n) => {
    const limit = n + 1 < heads.length ? heads[n + 1] : lines.length
    const body = lines.slice(h, limit).join('\n')
    const folder = /\]\(\/([a-z0-9-]+)\//.exec(body)?.[1]
    const title = folder ? frameworkTitles.get(folder) : undefined
    if (!title) return
    let start = h
    let k = h - 1
    while (k >= 0 && lines[k].trim() === '') k--
    if (k >= 0 && lines[k].trim() === '<DevOnly>') start = k
    let end = limit - 1
    while (end > h && (lines[end].trim() === '' || lines[end].trim() === '<DevOnly>')) end--
    sections.push({ start, end, heading: lines[h].replace(/^##\s+/, '').trim(), title })
  })
  if (!sections.length) return null
  if (sections.some((s) => s.title.localeCompare(name, 'en', { sensitivity: 'base' }) === 0)) return null

  const nextAt = sections.findIndex((s) => s.title.localeCompare(name, 'en', { sensitivity: 'base' }) > 0)
  const block = frameworkListSection(name, slug, paragraph)
  if (nextAt >= 0) {
    lines.splice(sections[nextAt].start, 0, ...block, '')
  } else {
    lines.splice(sections[sections.length - 1].end + 1, 0, '', ...block)
  }
  return {
    text: lines.join('\n'),
    prev: nextAt === 0 ? null : sections[(nextAt >= 0 ? nextAt : sections.length) - 1].heading,
    next: nextAt >= 0 ? sections[nextAt].heading : null,
  }
}

/** Whether the page imports DevOnly already; the section needs it. */
export function withDevOnlyImport(text: string): string {
  return text.replace(/^(import\s*\{)([^}]*)(\}\s*from\s*['"][^'"]*components['"];?)/m, (m, a: string, names: string, b: string) =>
    /\bDevOnly\b/.test(names) ? m : `${a}${names.trimEnd()}, DevOnly ${b}`,
  )
}

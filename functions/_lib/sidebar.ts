// Adding a new page to the docs' sidebar, in vocs.config.ts.
//
// The browser never sends this file. It says which page goes in and which
// sidebar entry it follows, and the line is written here, into the copy of the
// file the commit starts from. So a suggestion can add one line of the expected
// shape to the sidebar and nothing else: no other part of the site's config is
// within reach of the wizard.
//
// The line follows the contributing guide: new content goes in with
// `dev: true`, so it shows on the preview site and stays off the main one until
// a maintainer promotes it.
//
// A new framework works the same way: the browser sends its name and its
// pages, and its whole group is written here (`addFrameworkGroup`).

export interface SidebarLink {
  /** `/supply-chain/hardware-wallets` */
  link: string
  /** What the sidebar shows. */
  text: string
  /** The existing entry it goes after: `/supply-chain/dependency-awareness`.
   *  Or, for first in its section, `before`: the entry it goes in front of. */
  after?: string
  before?: string
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const linkRe = (link: string) => new RegExp(`\\blink:\\s*['"]${escapeRe(link)}['"]`)
const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
// An entry on one line, `{ text: 'Overview', link: '/x/overview' },` (maybe
// with a comment after it), or spread over several, from a `{` line to a `}`
// line, as some sections write theirs.
const ENTRY_RE = /^(\s*)\{.*\}\s*(,?)\s*(\/\/.*)?$/
const OPEN_RE = /^(\s*)\{\s*$/
const CLOSE_RE = /^\s*\}\s*(,?)\s*(\/\/.*)?$/

/** The lines of the entry holding line `at`: its first and last, and its indent. */
function entryAround(lines: string[], at: number): { first: number; last: number; indent: string } | null {
  const one = ENTRY_RE.exec(lines[at])
  if (one) return { first: at, last: at, indent: one[1] }
  let first = at
  while (first > 0 && !OPEN_RE.test(lines[first]) && at - first < 8) first--
  let last = at
  while (last < lines.length - 1 && !CLOSE_RE.test(lines[last]) && last - at < 8) last++
  const open = OPEN_RE.exec(lines[first])
  return open && CLOSE_RE.test(lines[last]) ? { first, last, indent: open[1] } : null
}

/** A new framework: its sidebar name and its pages, overview first. */
export interface FrameworkGroup {
  name: string
  pages: { link: string; text: string }[]
}

// A line with its string literals emptied and any comment dropped, so a brace
// or a bracket inside a title doesn't count as one.
const code = (line: string) => line.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''").replace(/\/\/.*$/, '')
const depthChange = (line: string) => {
  const c = code(line)
  return (c.match(/[{[]/g)?.length ?? 0) - (c.match(/[}\]]/g)?.length ?? 0)
}
const TEXT_RE = /\btext:\s*(['"])((?:\\.|(?!\1).)*)\1/
const unquote = (s: string) => s.replace(/\\(.)/g, '$1')
const sameName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' }) === 0

/**
 * The config with a new framework's group added under Frameworks, where the
 * frameworks are listed in alphabetical order. The group and each of its pages
 * carry `dev: true`, as new content does, and the group starts collapsed like
 * its neighbours.
 */
export function addFrameworkGroup(config: string, fw: FrameworkGroup): string | { error: string } {
  const lines = config.split('\n')
  const unreadable = { error: 'The docs’ sidebar couldn’t be read. Please tell us on Discord.' }
  const start = lines.findIndex((l) => /\bsidebar\s*:/.test(l))
  if (start < 0) return unreadable
  const head = lines.findIndex((l, i) => i > start && /^\s*text:\s*['"]Frameworks['"]\s*,?\s*$/.test(l))
  const open = lines.findIndex((l, i) => i > head && /^\s*items:\s*\[\s*$/.test(l))
  if (head < 0 || open < 0) return unreadable

  // The frameworks: each entry directly inside the Frameworks group's items,
  // with the lines it spans and its name.
  const children: { first: number; last: number; text: string }[] = []
  let depth = 0
  let close = -1
  let first = -1
  for (let i = open + 1; i < lines.length; i++) {
    if (depth === 0 && /^\s*\{/.test(lines[i])) first = i
    depth += depthChange(lines[i])
    if (depth < 0) {
      close = i
      break
    }
    if (depth === 0 && first >= 0) {
      const text = TEXT_RE.exec(lines.slice(first, i + 1).join('\n'))?.[2]
      children.push({ first, last: i, text: text ? unquote(text) : '' })
      first = -1
    }
  }
  if (close < 0 || !children.length) return unreadable

  const name = fw.name.trim()
  const taken = children.find((c) => sameName(c.text, name))
  if (taken) return { error: `There's already a framework called ${taken.text}. Choose another name.` }
  const folder = fw.pages[0].link.slice(0, fw.pages[0].link.lastIndexOf('/') + 1)
  if (lines.some((x) => new RegExp(`\\blink:\\s*['"]${escapeRe(folder)}`).test(x))) {
    return { error: `The sidebar already has pages under ${folder}. Choose another name.` }
  }

  // Indents copied from the first framework: its braces, its keys, its pages.
  const lead = (l: string) => l.match(/^\s*/)![0]
  const sample = lines.slice(children[0].first, children[0].last + 1)
  const groupIndent = lead(sample[0])
  const keyLine = sample.slice(1).find((l) => /^\s*[a-z]+\s*:/.test(l))
  const keyIndent = keyLine ? lead(keyLine) : `${groupIndent}  `
  const itemLine = sample.slice(1).find((l) => /^\s*\{.*\blink:/.test(l))
  const itemIndent = itemLine ? lead(itemLine) : `${keyIndent}  `

  const block = [
    `${groupIndent}{`,
    `${keyIndent}text: ${quote(name)},`,
    `${keyIndent}collapsed: true,`,
    `${keyIndent}dev: true,`,
    `${keyIndent}items: [`,
    ...fw.pages.map((p) => `${itemIndent}{ text: ${quote(p.text)}, link: '${p.link}', dev: true },`),
    `${keyIndent}]`,
    `${groupIndent}},`,
  ]
  const next = children.find((c) => c.text.localeCompare(name, 'en', { sensitivity: 'base' }) > 0)
  if (next) {
    lines.splice(next.first, 0, ...block)
  } else {
    // Last: the framework before it may close without a comma.
    const last = children[children.length - 1].last
    lines[last] = lines[last].replace(/\}(\s*)(\/\/.*)?$/, (m, sp: string, c = '') => (m.startsWith('},') ? m : `},${sp}${c}`))
    lines.splice(last + 1, 0, ...block)
  }
  return lines.join('\n')
}

/**
 * A new framework's pages in sidebar order: its overview, then each page right
 * after the page it was placed after. Pages placed after the same page keep
 * the order they were created in, as `addSidebarLinks` does. Null if a page
 * is placed after one that isn't in the framework.
 *
 * The browser orders its page list with the same rule (`orderFrameworkPages`
 * in src/lib/newFrameworks.ts).
 */
export function orderFrameworkPages<T extends { link: string; after?: string }>(overview: T, rest: T[]): T[] | null {
  const out: T[] = [overview]
  const placed = new Map<string, string>()
  let pending = [...rest]
  while (pending.length) {
    const left: T[] = []
    for (const p of pending) {
      let at = out.findIndex((x) => x.link === p.after)
      if (at < 0) {
        left.push(p)
        continue
      }
      while (at + 1 < out.length && placed.get(out[at + 1].link) === p.after) at++
      out.splice(at + 1, 0, p)
      placed.set(p.link, p.after!)
    }
    if (left.length === pending.length) return null
    pending = left
  }
  return out
}

/** The config with each link added, or the reason it couldn't be, for the contributor. */
export function addSidebarLinks(config: string, links: SidebarLink[]): string | { error: string } {
  const lines = config.split('\n')
  const start = lines.findIndex((l) => /\bsidebar\s*:/.test(l))
  if (start < 0) return { error: 'The docs’ sidebar couldn’t be read. Please tell us on Discord.' }

  const added: string[] = []
  for (const l of links) {
    if (lines.some((x) => linkRe(l.link).test(x))) {
      return { error: `${l.link} is already in the sidebar.` }
    }
    const anchor = l.after || l.before || ''
    const found = anchor ? lines.findIndex((x, i) => i > start && linkRe(anchor).test(x)) : -1
    const entry = found >= 0 ? entryAround(lines, found) : null
    if (!entry) {
      return {
        error: `The page your new page was placed next to (${anchor}) has moved in the sidebar. Move it in Page details and send again.`,
      }
    }
    const line = `${entry.indent}{ text: ${quote(l.text)}, link: '${l.link}', dev: true },`
    if (l.after) {
      // The entry it follows may be the last in its list, written without a comma.
      lines[entry.last] = lines[entry.last].replace(/\}(\s*)(\/\/.*)?$/, (m, sp: string, c = '') =>
        m.startsWith('},') ? m : `},${sp}${c}`,
      )
      // Two new pages after the same one keep the order they were created in.
      let at = entry.last
      while (at + 1 < lines.length && added.some((a) => linkRe(a).test(lines[at + 1]))) at++
      lines.splice(at + 1, 0, line)
    } else {
      // In front of the section's first entry; a second one goes after the first.
      lines.splice(entry.first, 0, line)
    }
    added.push(l.link)
  }
  return lines.join('\n')
}

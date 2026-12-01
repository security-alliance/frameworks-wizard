// `utils/fetched-tags.json`, which the docs' tag filter reads, kept up to date
// for new pages.
//
// The docs build regenerates it (utils/tags-fetcher.cjs in the frameworks
// repo), and the committed copy is refreshed now and then. A suggestion adding
// pages adds them to it as that script would: each page's tags under its
// route, every tag in the sorted list, and the sidebar's sections, read from
// the vocs.config.ts the commit writes. Nothing else in the file changes.

export const TAGS_FILE = 'utils/fetched-tags.json'

interface TagsFile {
  allTags: string[]
  pageTagsMap: Record<string, string[]>
  sectionMappings: Record<string, string>
  [key: string]: unknown
}

/** A page's tags as the script reads them: the `- ` items under `tags:`,
 *  taken as written, once each. */
export function frontmatterTags(raw: string): string[] {
  const fm = /^---\n([\s\S]*?)\n---/.exec(raw)?.[1] ?? ''
  const tags: string[] = []
  let inTags = false
  for (const line of fm.split('\n')) {
    const t = line.trim()
    if (!t) continue
    if (t.startsWith('- ')) {
      if (inTags) tags.push(t.slice(2).trim())
      continue
    }
    if (t.includes(':')) inTags = t.split(':')[0].trim() === 'tags' && t.split(':').slice(1).join(':').trim() === ''
  }
  return [...new Set(tags)]
}

/** The order the script walks the docs folder in: each folder's entries by
 *  name, a page as its file name. */
function walkOrder(a: string, b: string): number {
  const pa = a.split('/').filter(Boolean)
  const pb = b.split('/').filter(Boolean)
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = i === pa.length - 1 ? `${pa[i]}.mdx` : pa[i]
    const y = i === pb.length - 1 ? `${pb[i]}.mdx` : pb[i]
    if (x !== y) return x < y ? -1 : 1
  }
  return pa.length - pb.length
}

/** The sidebar's sections, read the way the script reads them. */
export function sectionMappings(config: string): Record<string, string> {
  const out: Record<string, string> = {}
  const lines = config.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const text = /text:\s*['"`]([^'"`]+)['"`]/.exec(lines[i])
    if (!text) continue
    const title = text[1]
    if (['Introduction', 'Frameworks', 'About this'].includes(title)) continue
    let hasItems = false
    let firstLink: string | null = null
    for (let j = i; j < Math.min(i + 20, lines.length); j++) {
      if (lines[j].includes('items:')) hasItems = true
      if (hasItems && !firstLink) {
        const link = /link:\s*['"`](\/[^'"`]+)['"`]/.exec(lines[j])
        if (link) {
          firstLink = link[1]
          break
        }
      }
      // The next section's `text:` ends the look.
      if (j > i && /^\s*text:\s*['"`]/.test(lines[j])) break
    }
    if (hasItems && firstLink) {
      const parts = firstLink.split('/').filter(Boolean)
      const segment = parts.length <= 1 ? (parts[0] ?? '') : parts[parts.length - 2]
      if (segment) out[title] = segment
    }
  }
  return out
}

/**
 * The file with these new pages in it, or null if it couldn't be read (then
 * it's left for the next refresh). `config` is the vocs.config.ts going out
 * in the same commit.
 */
export function withNewPages(file: string, pages: { route: string; raw: string }[], config: string): string | null {
  let data: TagsFile
  try {
    data = JSON.parse(file)
  } catch {
    return null
  }
  if (!Array.isArray(data.allTags) || !data.pageTagsMap || typeof data.pageTagsMap !== 'object') return null
  const map = Object.entries(data.pageTagsMap)
  const tags = new Set(data.allTags)
  for (const page of pages) {
    const pageTags = frontmatterTags(page.raw)
    if (!pageTags.length) continue
    pageTags.forEach((t) => tags.add(t))
    const at = map.findIndex(([route]) => walkOrder(route, page.route) > 0)
    const entry: [string, string[]] = [page.route, pageTags]
    if (at < 0) map.push(entry)
    else map.splice(at, 0, entry)
  }
  const out: TagsFile = {
    ...data,
    allTags: [...tags].sort(),
    pageTagsMap: Object.fromEntries(map),
    sectionMappings: sectionMappings(config),
  }
  return JSON.stringify(out, null, 2)
}

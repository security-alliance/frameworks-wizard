// POST /wizard/api/submit — send the contributor's suggestion: commit their
// edited page to a new branch in their copy, and open a pull request from it.
//
// The browser sends, for each page in the suggestion, its path, the page as it
// loaded it and the page as the contributor left it, and then the pull
// request's title and body. All the pages go in one commit and one PR. Where it all goes,
// which repo and which branch, is decided here and nowhere else.
//
// WHERE THE BRANCH STARTS
//
// The obvious move, bringing their copy up to date first, is the one GitHub
// refuses most often: a sync that brings in changes to `.github/workflows` needs
// the Workflows permission, which this app deliberately doesn't have, and
// upstream changes its workflows every few weeks. So the branch starts at the
// last commit their copy and upstream share, which adds nothing new to the copy,
// and their edit is replayed onto that commit's version of the page. Whatever
// upstream changed since then, GitHub combines when the pull request is merged;
// `develop` doesn't require branches to be up to date.
//
// The one case that needs the contributor: the page in their copy differs from
// the one they edited, in the same lines. Then they're asked to click "Sync fork"
// on GitHub, which works where the app can't, because it's them doing it.
//
// NEW PAGES
//
// A page written from scratch comes with `create`: its sidebar title and the
// entry it follows. It must not exist yet, upstream or in their copy, and its
// sidebar line is written here into vocs.config.ts (see _lib/sidebar.ts). The
// browser never sends that file.
//
// NEW FRAMEWORK
//
// A suggestion can also start one framework: `framework` names it and its
// folder. The folder must not exist yet, upstream or in their copy; every page
// sent into it is new, sits directly in it, and one of them is its
// `overview.mdx`. Its sidebar group is written here like a new page's line,
// and so is the folder's `index.mdx` (see _lib/folderIndex.ts).

import { readSession, tokenUsable } from '../_lib/session.js'
import { PRIVATE, failure, githubFailure, json, missingEnv, sameOrigin } from '../_lib/http.js'
import { GitHubError, encodePath, gh, ghGraphql, toBase64 } from '../_lib/github.js'
import { findFork } from '../_lib/fork.js'
import { merge3 } from '../_lib/merge.js'
import { addFrameworkGroup, addSidebarLinks, orderFrameworkPages } from '../_lib/sidebar.js'
import { folderIndex } from '../_lib/folderIndex.js'
import { TAGS_FILE, withNewPages as withNewPageTags } from '../_lib/tagsFile.js'
import { CONTRIBUTORS_FILE, addProfile, hasProfile, readProfile } from '../_lib/profile.js'
import type { ProfileInput } from '../_lib/profile.js'
import type { SidebarLink } from '../_lib/sidebar.js'
import { BRANCH, type Ctx } from '../_lib/env.js'

interface FileInput {
  path: string
  /** The page as the browser loaded it: where the contributor's edit starts.
   *  Empty for a new page. */
  original: string
  /** The page with their edit. */
  content: string
  /** Only on a new page: what goes in the sidebar, and after which entry (or,
   *  first in its section, before which). A new framework's overview has
   *  neither: it comes first. */
  create?: { title: string; after?: string; before?: string }
}

/** A framework the suggestion starts: `docs/pages/<slug>/`, named `name`. */
interface FrameworkInput {
  slug: string
  name: string
}

const SIDEBAR_FILE = 'vocs.config.ts'

interface Input {
  /** One or more pages, all part of the same change: one commit, one PR. */
  files: FileInput[]
  title: string
  body: string
  /** Their contributors.json profile, to add in the same commit, if they
   *  have none yet. See _lib/profile.ts. */
  profile?: ProfileInput
  /** At most one per suggestion. */
  framework?: FrameworkInput
}

// The commit is made through GraphQL rather than REST's "update a file": GitHub
// signs commits made this way itself, so they show as Verified, the way every
// outside commit merged into frameworks does, and authors them as the token's
// owner, the contributor. The REST call makes the same commit unsigned.
const CREATE_COMMIT = `mutation ($input: CreateCommitOnBranchInput!) {
  createCommitOnBranch(input: $input) { commit { oid } }
}`

// The largest docs page is under 50 KB.
const MAX_PAGE = 500_000
// A guard, not a rule the contributor meets: no real change spans this many.
const MAX_FILES = 50
const MAX_TOTAL = 5_000_000
const MAX_TITLE = 200
// GitHub's limit is 65,536 characters; this leaves room for `withConflictWarning`.
const MAX_BODY = 60_000

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  const missing = missingEnv(env)
  if (missing) return failure(500, 'server', `Server not configured: missing ${missing}`)
  if (!sameOrigin(request)) return failure(403, 'invalid', 'Requests must come from the wizard.')

  const session = await readSession(env, request)
  if (!session || !tokenUsable(session)) return failure(401, 'reauth')

  const input = await readInput(request)
  if (typeof input === 'string') return failure(400, 'invalid', input)

  const { token } = session
  const upstream = env.UPSTREAM_REPO
  // Which call GitHub refused is said with its answer: this names the step.
  let step = ''
  try {
    step = 'finding your copy of the docs'
    const fork = await findFork(token, session, upstream)
    if (fork.status !== 'ready') return failure(409, 'needs-setup')

    step = 'comparing your copy with the docs'
    const { merge_base_commit } = await gh<{ merge_base_commit: { sha: string } }>(
      token,
      `/repos/${upstream}/compare/${BRANCH}...${fork.owner}:${encodeURIComponent(fork.branch)}?per_page=1`,
    )
    const base = merge_base_commit.sha

    const paths = input.files.map((f) => f.path)
    const creates = input.files.filter((f) => f.create)
    // The sidebar and the contributors file are read with the pages, after
    // them, when there's a page to add to the one or a profile to the other.
    // The tags file too, so the docs' tag filter has new pages (_lib/tagsFile.ts).
    const read = [...paths, ...(creates.length ? [SIDEBAR_FILE, TAGS_FILE] : []), ...(input.profile ? [CONTRIBUTORS_FILE] : [])]
    const sidebarAt = creates.length ? paths.length : -1
    const tagsAt = creates.length ? paths.length + 1 : -1
    const contributorsAt = input.profile ? read.length - 1 : -1
    // A new framework's folder, if anything is there already, here or upstream.
    const folder = input.framework ? `docs/pages/${input.framework.slug}` : null
    step = 'reading the pages'
    const [inCopy, upstreamNow, folderTaken] = await Promise.all([
      readFiles(token, fork.repo, base, read),
      readFiles(token, upstream, BRANCH, read),
      folder
        ? Promise.all([pathExists(token, fork.repo, base, folder), pathExists(token, upstream, BRANCH, folder)]).then(
            (r) => r.some(Boolean),
          )
        : false,
    ])
    if (folderTaken) {
      return failure(409, 'invalid', `Someone just added a framework at /${input.framework!.slug}. Rename yours and send again.`)
    }

    // Each page is checked on its own; anything that stops one stops the
    // whole suggestion, and the answer names the pages so the contributor
    // knows which to look at or untick.
    const gone: string[] = []
    const stale: string[] = []
    const unchanged: string[] = []
    const overlap: string[] = []
    const exists: string[] = []
    const additions: { path: string; contents: string }[] = []
    input.files.forEach((file, i) => {
      const copy = inCopy[i]
      const now = upstreamNow[i]
      if (file.create) {
        // Someone added a page at the same address meanwhile, here or upstream.
        if (now !== null || copy !== null) return void exists.push(file.path)
        return void additions.push({ path: file.path, contents: toBase64(file.content) })
      }
      if (now === null) return void gone.push(file.path)
      // The page is newer than their copy: there's nothing in the copy to edit.
      if (copy === null) return void stale.push(file.path)
      const merged = copy === file.original ? file.content : merge3(copy, file.original, file.content)
      if (merged === null) return void stale.push(file.path)
      if (merged === copy) return void unchanged.push(file.path)
      // Did someone change the same lines on `develop` while they wrote? Then
      // GitHub will report a conflict, and both sides are told. A change
      // elsewhere in the page isn't worth a word: GitHub combines it on merge.
      if (now !== file.original && merge3(now, file.original, file.content) === null) {
        overlap.push(file.path)
      }
      additions.push({ path: file.path, contents: toBase64(merged) })
    })
    if (exists.length) {
      return failure(
        409,
        'invalid',
        `There's already a page at ${exists.map((p) => p.replace(/^docs\/pages\//, '')).join(', ')}. Remove your new page from the page list and create it again under another address.`,
      )
    }
    if (gone.length) return json({ error: 'gone', pages: gone }, 400, PRIVATE)
    // Their copy needs the contributor's own "Sync fork" first. `repo` is so the
    // Send step can link to it.
    if (stale.length) return json({ error: 'needs-sync', repo: fork.repo, pages: stale }, 409, PRIVATE)
    if (unchanged.length) return json({ error: 'unchanged', pages: unchanged }, 400, PRIVATE)

    if (creates.length) {
      const copy = inCopy[sidebarAt]
      const now = upstreamNow[sidebarAt]
      if (copy === null || now === null) {
        return failure(500, 'server', "The docs' sidebar couldn't be read. Please tell us on Discord.")
      }
      const link = (f: FileInput) => `/${f.path.replace(/^docs\/pages\//, '').replace(/\.mdx$/, '')}`
      const inFramework = (f: FileInput) => !!folder && f.path.startsWith(`${folder}/`)
      const links: SidebarLink[] = creates
        .filter((f) => !inFramework(f))
        .map((f) => ({ link: link(f), text: f.create!.title, after: f.create!.after, before: f.create!.before }))
      let sidebar = links.length ? addSidebarLinks(copy, links) : copy
      if (typeof sidebar !== 'string') return failure(409, 'invalid', sidebar.error)
      if (input.framework) {
        const { slug, name } = input.framework
        // In the sidebar the overview is "Overview", as in every framework.
        const pages = creates.filter(inFramework).map((f) => ({
          link: link(f),
          text: link(f) === `/${slug}/overview` ? 'Overview' : f.create!.title,
          after: f.create!.after,
          raw: f.content,
        }))
        const overview = pages.find((p) => p.link === `/${slug}/overview`)!
        const ordered = orderFrameworkPages(
          overview,
          pages.filter((p) => p !== overview),
        )
        if (!ordered) return failure(400, 'invalid', 'A page of your framework is placed after a page that isn’t in it.')
        sidebar = addFrameworkGroup(sidebar, { name, pages: ordered })
        if (typeof sidebar !== 'string') return failure(409, 'invalid', sidebar.error)
        additions.push({
          path: `${folder}/index.mdx`,
          contents: toBase64(folderIndex(slug, ordered.map((p) => ({ route: p.link, raw: p.raw })))),
        })
      }
      if (now !== copy && merge3(now, copy, sidebar) === null) overlap.push(SIDEBAR_FILE)
      additions.push({ path: SIDEBAR_FILE, contents: toBase64(sidebar) })

      // Each new page's tags, as the docs build would list them. Left for the
      // next refresh if the file isn't there or can't be read.
      const tagsCopy = inCopy[tagsAt]
      const tagsNow = upstreamNow[tagsAt]
      if (tagsCopy !== null) {
        const tagged = withNewPageTags(tagsCopy, creates.map((f) => ({ route: link(f), raw: f.content })), sidebar)
        if (tagged && tagged !== tagsCopy) {
          if (tagsNow !== null && tagsNow !== tagsCopy && merge3(tagsNow, tagsCopy, tagged) === null) overlap.push(TAGS_FILE)
          additions.push({ path: TAGS_FILE, contents: toBase64(tagged) })
        }
      }
    }

    // Their profile, unless one is there already, here or upstream (a PR
    // merged since the Send step looked): then there's nothing to add.
    let profileAdded = false
    if (input.profile) {
      const copy = inCopy[contributorsAt]
      const now = upstreamNow[contributorsAt]
      if (copy !== null && now !== null && !hasProfile(copy, session.login) && !hasProfile(now, session.login)) {
        const withProfile = addProfile(copy, session.login, input.profile)
        if (withProfile) {
          if (now !== copy && merge3(now, copy, withProfile) === null) overlap.push(CONTRIBUTORS_FILE)
          additions.push({ path: CONTRIBUTORS_FILE, contents: toBase64(withProfile) })
          profileAdded = true
        }
      }
    }

    // The body says the profile is added; when it turned out to be there
    // already, that line goes.
    const bodyText =
      input.profile && !profileAdded ? input.body.replace(/^- \*\*Contributor profile:\*\*.*\n?/m, '') : input.body

    step = 'making a branch in your copy'
    const branch = await createBranch(token, fork.repo, paths, base)
    try {
      step = 'saving your changes in your copy'
      await ghGraphql(token, CREATE_COMMIT, {
        input: {
          branch: { repositoryNameWithOwner: fork.repo, branchName: branch },
          // GitHub refuses the commit if the branch moved since it was made.
          expectedHeadOid: base,
          message: { headline: input.title },
          fileChanges: { additions },
        },
      })
      step = 'opening the pull request'
      const pr = await gh<{ html_url: string; number: number }>(token, `/repos/${upstream}/pulls`, {
        method: 'POST',
        body: {
          title: input.title,
          body: overlap.length ? withConflictWarning(bodyText, overlap, paths.length) : bodyText,
          head: `${fork.owner}:${branch}`,
          base: BRANCH,
          // So maintainers can fix a typo themselves instead of asking for it.
          maintainer_can_modify: true,
        },
      })
      return json(
        { url: pr.html_url, number: pr.number, overlap: overlap.length > 0, overlapPaths: overlap, profileAdded },
        200,
        PRIVATE,
      )
    } catch (e) {
      // Don't leave a half-made branch behind in their copy.
      await gh(token, `/repos/${fork.repo}/git/refs/heads/${encodePath(branch)}`, {
        method: 'DELETE',
      }).catch(() => {})
      throw e
    }
  } catch (e) {
    if (e instanceof GitHubError && step) e.message = `${e.message} (while ${step})`
    return githubFailure(e)
  }
}

// Every page at `ref`, null where it isn't there, in one GraphQL query rather
// than one REST call per page. Cloudflare caps the calls a Worker makes per
// request (50 on the free plan), and a suggestion can span many pages.
async function readFiles(
  token: string,
  repo: string,
  ref: string,
  paths: string[],
): Promise<(string | null)[]> {
  const [owner, name] = repo.split('/')
  const vars = paths.map((_, i) => `$e${i}: String!`).join(', ')
  const fields = paths
    .map((_, i) => `f${i}: object(expression: $e${i}) { ... on Blob { text isBinary isTruncated } }`)
    .join('\n')
  const query = `query ($owner: String!, $name: String!, ${vars}) {
  repository(owner: $owner, name: $name) { ${fields} }
}`
  const variables: Record<string, string> = { owner, name }
  paths.forEach((p, i) => (variables[`e${i}`] = `${ref}:${p}`))
  type Blob = { text: string | null; isBinary: boolean; isTruncated: boolean } | null
  const data = await ghGraphql<{ repository: Record<string, Blob> | null }>(token, query, variables)
  if (!data.repository) throw new GitHubError(404, `Couldn't read ${repo}.`)
  return paths.map((p, i) => {
    const blob = data.repository![`f${i}`]
    if (!blob) return null
    if (blob.isBinary || blob.isTruncated || blob.text == null) {
      throw new GitHubError(422, `${p} isn't a file the wizard can read.`)
    }
    return blob.text
  })
}

// Whether anything, a file or a folder, is at `path` on `ref`: GitHub answers
// 404 when there's nothing there.
async function pathExists(token: string, repo: string, ref: string, path: string): Promise<boolean> {
  try {
    await gh(token, `/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`)
    return true
  } catch (e) {
    if (e instanceof GitHubError && e.status === 404) return false
    throw e
  }
}

// A string is the reason the input was refused, written for the contributor.
async function readInput(request: Request): Promise<Input | string> {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
    return 'Expected JSON.'
  }
  let data: Record<string, unknown>
  try {
    data = await request.json()
  } catch {
    return 'Expected JSON.'
  }
  const { title, body } = data ?? {}
  // The one-page shape from before suggestions could span pages, from a tab
  // that was open across the deploy.
  const raw = Array.isArray(data?.files) ? data.files : data?.path ? [data] : null
  if (!raw?.length) return 'There are no changes to send.'
  if (raw.length > MAX_FILES) return `A suggestion can include up to ${MAX_FILES} pages.`

  let framework: FrameworkInput | undefined
  if (data.framework !== undefined) {
    const fw = readFramework(data.framework)
    if (typeof fw === 'string') return fw
    framework = fw
  }
  const folder = framework ? `docs/pages/${framework.slug}/` : null

  const files: FileInput[] = []
  const seen = new Set<string>()
  let total = 0
  for (const f of raw as Partial<Record<keyof FileInput, unknown>>[]) {
    const { path, original, content } = f ?? {}
    if (typeof path !== 'string' || !isEditablePage(path) || seen.has(path)) {
      return "One of these pages can't be edited with the wizard."
    }
    seen.add(path)
    const inFramework = !!folder && path.startsWith(folder)
    if (inFramework && f?.create === undefined) return 'Every page of a new framework is a new page.'
    let create: FileInput['create']
    if (f?.create !== undefined) {
      const c = inFramework ? readFrameworkCreate(path, f.create, framework!.slug) : readCreate(path, f.create)
      if (typeof c === 'string') return c
      if (original !== '') return 'A new page has no earlier version.'
      create = c
    }
    if (
      typeof original !== 'string' ||
      typeof content !== 'string' ||
      original.length > MAX_PAGE ||
      content.length > MAX_PAGE
    ) {
      return 'A page is too large to send.'
    }
    total += original.length + content.length
    if (original === content) return 'One of the pages has no changes to send.'
    files.push(create ? { path, original, content, create } : { path, original, content })
  }
  if (total > MAX_TOTAL) return 'This suggestion is too large to send in one go.'
  if (typeof title !== 'string' || !title.trim() || title.length > MAX_TITLE || /[\r\n]/.test(title)) {
    return 'The title is missing or too long.'
  }
  if (typeof body !== 'string' || body.length > MAX_BODY) return 'The description is too long.'
  if (framework && !seen.has(`${folder}overview.mdx`)) return 'A new framework needs its overview page.'
  const input: Input = { files, title: title.trim(), body, ...(framework ? { framework } : {}) }
  if (data.profile !== undefined) {
    const profile = readProfile(data.profile)
    if (typeof profile === 'string') return profile
    input.profile = profile
  }
  return input
}

// A new framework's folder follows the contributing guide, like a page's
// address: kebab-case, normal dashes only.
const FOLDER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_FRAMEWORK_NAME = 60

function readFramework(raw: unknown): FrameworkInput | string {
  const { slug, name } = (raw ?? {}) as Record<string, unknown>
  if (typeof slug !== 'string' || !FOLDER.test(slug) || slug.length > 60) {
    return 'A new framework’s address can only have lowercase letters, numbers and dashes.'
  }
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > MAX_FRAMEWORK_NAME ||
    /[\u0000-\u001f]/.test(name)
  ) {
    return `A new framework needs a name of up to ${MAX_FRAMEWORK_NAME} characters.`
  }
  return { slug, name: name.trim() }
}

// A page of a new framework sits directly in its folder. The overview comes
// first and is placed after nothing; every other page goes after another page
// of the framework.
function readFrameworkCreate(path: string, raw: unknown, slug: string): FileInput['create'] | string {
  const { title, after, before } = (raw ?? {}) as Record<string, unknown>
  const parts = path.split('/')
  const name = parts.pop()!
  if (parts.length !== 3 || !NEW_NAME.test(name)) {
    return 'A new framework’s pages go directly in its folder, with lowercase letters, numbers and dashes in their address.'
  }
  if (typeof title !== 'string' || !title.trim() || title.length > 120 || /[\u0000-\u001f]/.test(title)) {
    return 'A new page needs a title of up to 120 characters.'
  }
  if (before !== undefined && before !== '') return 'A new framework’s overview stays its first page.'
  if (name === 'overview.mdx') {
    if (after !== undefined && after !== '') return 'A new framework’s overview stays its first page.'
    return { title: title.trim() }
  }
  const self = `/${slug}/${name.replace(/\.mdx$/, '')}`
  if (typeof after !== 'string' || !LINK.test(after) || after.split('/').length !== 3 || !after.startsWith(`/${slug}/`) || after === self) {
    return 'A page of a new framework has to go after another page of that framework.'
  }
  return { title: title.trim(), after }
}

// A new page's address follows the contributing guide: kebab-case, normal
// dashes only. It goes into a framework that's already there, after an entry
// of that framework's.
const NEW_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.mdx$/
const LINK = /^\/[a-z0-9][a-z0-9/._-]*$/

function readCreate(path: string, raw: unknown): FileInput['create'] | string {
  const { title, after, before } = (raw ?? {}) as Record<string, unknown>
  const anchor = typeof after === 'string' && after ? after : before
  const name = path.split('/').pop()!
  if (!NEW_NAME.test(name)) return 'A new page’s address can only have lowercase letters, numbers and dashes.'
  if (typeof title !== 'string' || !title.trim() || title.length > 120 || /[\u0000-\u001f]/.test(title)) {
    return 'A new page needs a title of up to 120 characters.'
  }
  const framework = path.split('/')[2]
  if (typeof anchor !== 'string' || !LINK.test(anchor) || anchor.includes('..') || !anchor.startsWith(`/${framework}/`)) {
    return 'A new page has to go next to another page of the same framework.'
  }
  // After a page in its own folder, which is how a new page can't invent a
  // folder: the one it goes in already has a page in the sidebar.
  const folder = (p: string) => p.slice(0, p.lastIndexOf('/'))
  if (folder(anchor) !== folder(`/${path.replace(/^docs\/pages\//, '')}`)) {
    return 'A new page has to go next to another page in the same folder.'
  }
  // The section's overview stays its first page.
  if (anchor !== after && /\/overview$/.test(anchor)) {
    return 'A new page goes after its section’s overview, not before it.'
  }
  return anchor === after ? { title: title.trim(), after: anchor } : { title: title.trim(), before: anchor }
}

// The same rules as the page picker (isEditablePage in src/lib/github.ts): an
// .mdx under docs/pages/, never the generated index.mdx or a `_` layout file.
// Checked again here because the picker runs in the browser.
const PAGE_PATH = /^docs\/pages\/(?:[\w.-]+\/)*[\w.-]+\.mdx$/

function isEditablePage(path: string): boolean {
  if (!PAGE_PATH.test(path)) return false
  const parts = path.split('/')
  if (parts.some((p) => p === '.' || p === '..')) return false
  const name = parts[parts.length - 1]
  return name !== 'index.mdx' && !name.startsWith('_')
}

// `wizard/opsec-travel-guide-20261023`, with `-2`, `-3`… for a second
// suggestion to the same page on the same day, and
// `wizard/opsec-travel-guide-and-2-more-20261023` for one spanning pages.
async function createBranch(token: string, repo: string, paths: string[], sha: string): Promise<string> {
  const slug = paths[0]
    .replace(/^docs\/pages\//, '')
    .replace(/\.mdx$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50)
  const more = paths.length > 1 ? `-and-${paths.length - 1}-more` : ''
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const stem = `wizard/${slug}${more}-${day}`

  for (let n = 1; n <= 5; n++) {
    const name = n === 1 ? stem : `${stem}-${n}`
    try {
      await gh(token, `/repos/${repo}/git/refs`, {
        method: 'POST',
        body: { ref: `refs/heads/${name}`, sha },
      })
      return name
    } catch (e) {
      // 422 is "already exists"; anything else is a real failure.
      if (!(e instanceof GitHubError && e.status === 422)) throw e
    }
  }
  const name = `${stem}-${crypto.randomUUID().slice(0, 8)}`
  await gh(token, `/repos/${repo}/git/refs`, {
    method: 'POST',
    body: { ref: `refs/heads/${name}`, sha },
  })
  return name
}

// The description ends with the wizard's one-line footer (see buildPrBody), so
// the warning goes just above it, after the checklist.
function withConflictWarning(body: string, paths: string[], total: number): string {
  const rel = (p: string) => `\`${p.replace(/^docs\/pages\//, '')}\``
  const what =
    total === 1
      ? 'This page changed'
      : paths.length === 1
        ? `${rel(paths[0])} changed`
        : `These pages changed (${paths.map(rel).join(', ')})`
  const warning = [
    '> [!WARNING]',
    `> ${what} on \`develop\` while the contributor was writing, in lines this suggestion also edits, so GitHub will report a conflict. "Allow edits by maintainers" is on, so it can be resolved here.`,
  ].join('\n')
  const footer = body.lastIndexOf('\n\n')
  return footer < 0
    ? `${body}\n\n${warning}`
    : `${body.slice(0, footer)}\n\n${warning}${body.slice(footer)}`
}

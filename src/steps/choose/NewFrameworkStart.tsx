import { useState } from 'react'
import { Button, CheckIcon } from '../../components/ui.js'
import { MAX_TITLE, slugify } from '../../lib/newPages.js'
import { DISCORD_URL } from '../../lib/prTemplate.js'
import type { FrameworkGroup } from '../../lib/types.js'

const GUIDE_URL = 'https://frameworks.securityalliance.org/contribute/contributing#3-add-a-new-framework'

// Starting a framework: its name, and nothing else. Its address is made from
// the name, as a page's is from its title. What a framework needs is said
// here, once, with a way to ask first, but nothing is asked of them before
// they start: scope is something reviewers and the contributor settle together.
export default function NewFrameworkStart({
  groups,
  topLevel,
  onStart,
  onCancel,
  onPickFramework,
}: {
  /** The page list, new frameworks in this browser included. */
  groups: FrameworkGroup[]
  /** Every name directly under docs/pages, framework or not. */
  topLevel: string[]
  onStart: (title: string) => void
  onCancel: () => void
  /** "Add a page to it": open the framework that has this name already. */
  onPickFramework: (framework: string) => void
}) {
  const [name, setName] = useState('')
  const t = name.trim()
  const slug = slugify(t)
  const same = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' }) === 0
  const existing = t
    ? groups.find((g) => g.isFramework && (g.framework === slug || same(g.title, t)))
    : undefined
  const usedElsewhere = !existing && !!slug && (topLevel.includes(slug) || groups.some((g) => g.framework === slug))
  const problem: React.ReactNode = !t ? null : t.length > MAX_TITLE ? (
    `Keep it under ${MAX_TITLE} characters.`
  ) : !slug ? (
    'Use at least one letter or number.'
  ) : existing ? (
    <>
      {existing.title} is already a framework.{' '}
      <button type="button" onClick={() => onPickFramework(existing.framework)} className="font-medium text-brand-hover underline">
        Add a page to it
      </button>{' '}
      instead, or choose another name.
    </>
  ) : usedElsewhere ? (
    'That address is already used by another part of the site. Choose another name.'
  ) : null
  const ready = !!t && !problem

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onStart(t)
      }}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      className="mx-3 my-2 rounded-xl border border-brand/60 bg-brand-soft/40 p-4"
    >
      <label htmlFor="nf-name" className="block text-sm font-semibold text-fw-strong">
        Propose a new framework
      </label>
      <input
        id="nf-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Framework name"
        maxLength={MAX_TITLE + 10}
        autoFocus
        aria-invalid={!!problem}
        aria-describedby={problem ? 'nf-problem' : 'nf-hint'}
        className={`mt-2.5 min-h-11 w-full rounded-lg border bg-fw-bg px-3 py-2 text-sm text-fw-text placeholder:text-fw-faint focus:outline-none focus:ring-1 ${
          problem ? 'border-del focus:border-del focus:ring-del' : 'border-fw-border focus:border-brand focus:ring-brand'
        }`}
      />
      <p id="nf-hint" className="mt-2 text-xs text-fw-muted">
        Title case, like the other frameworks in the list.
      </p>
      {t && slug && (
        <p className="mt-1.5 flex min-w-0 items-center gap-2 text-xs text-fw-muted">
          Address
          <code className="truncate rounded bg-fw-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-fw-text">
            /{slug}
          </code>
        </p>
      )}
      {problem && (
        <p id="nf-problem" className="mt-1.5 text-xs leading-relaxed text-del">
          {problem}
        </p>
      )}

      {!problem && (
        <>
          <ul className="mt-3 space-y-1.5 rounded-lg bg-fw-surface-2/60 p-3 text-xs leading-relaxed text-fw-text">
            {[
              'It starts with an Overview page that lists every page in the framework.',
              'An overview is enough to send. More pages can follow, now or later.',
              'You don’t need to look after it yourself. A steward can come later.',
            ].map((line) => (
              <li key={line} className="flex gap-2">
                <CheckIcon width={13} height={13} className="mt-0.5 shrink-0 text-brand-hover" aria-hidden />
                {line}
              </li>
            ))}
          </ul>
          <p className="mt-2.5 text-xs leading-relaxed text-fw-muted">
            Not sure it&apos;s a framework?{' '}
            <a href={DISCORD_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-hover underline">
              Ask us on Discord first
            </a>
            . It can save you a rewrite, but it&apos;s up to you. The{' '}
            <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-hover underline">
              contributing guide
            </a>{' '}
            has the details.
          </p>
        </>
      )}

      <div className="mt-3 flex items-center justify-end gap-2">
        {!t && <span className="mr-auto text-xs text-fw-faint">Name it to continue.</span>}
        <Button type="button" variant="ghost" className="min-h-11 px-3 py-1.5" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" className="min-h-11 px-3.5 py-1.5" disabled={!ready}>
          Create framework
        </Button>
      </div>
    </form>
  )
}

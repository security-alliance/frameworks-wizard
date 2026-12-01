import { SPOTLIGHT_URL, STEWARDSHIP_URL } from '../lib/prTemplate.js'
import { Card, Button, CheckIcon, ExternalIcon, PencilIcon } from '../components/ui.js'
import { DISCORD_URL } from '../lib/prTemplate.js'
import type { Sent } from '../lib/send.js'
import type { StepId } from '../wizard/steps.js'

// Step: it's sent.
//
// The one thing to hand over is the link. From here the conversation about the
// suggestion happens on GitHub, and GitHub, not the wizard, is where the
// contributor hears about it. The rest is what to expect next, said once, so
// nobody takes a quiet week for a rejection.
export default function DoneStep({
  sent,
  onGoTo,
}: {
  sent: Sent | null
  onGoTo: (step: StepId) => void
}) {
  if (!sent) {
    return (
      <Card className="mx-auto max-w-xl px-8 py-10 text-center">
        <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-fw-surface-2 text-fw-faint">
          <PencilIcon />
        </div>
        <h2 className="text-lg font-semibold text-fw-strong">Nothing sent yet</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-fw-muted">
          Once you send a suggestion, this is where you&apos;ll find the link
          to it.
        </p>
        <Button className="mt-6" onClick={() => onGoTo('submit')}>
          Back to Send
        </Button>
      </Card>
    )
  }

  return (
    <Card className="mx-auto max-w-xl px-8 py-10">
      <div className="text-center">
        <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
          <CheckIcon width={22} height={22} />
        </div>
        <h2 className="text-xl font-semibold text-fw-strong">Sent. Thank you!</h2>
        <p className="mt-2 text-sm leading-relaxed text-fw-muted">
          {sent.framework ? (
            <>Your proposal for the {sent.framework.name} framework</>
          ) : (
            <>Your suggestion for {describe(sent.pages ?? [sent.page ?? 'this page'])}</>
          )}{' '}
          is on GitHub as #{sent.number}, waiting for review.
        </p>
        <a href={sent.url} target="_blank" rel="noopener noreferrer" className="mt-6 inline-block">
          <Button>
            See it on GitHub <ExternalIcon width={15} height={15} />
          </Button>
        </a>
      </div>

      {sent.profileAdded && (
        <p className="mt-6 rounded-lg border border-brand/30 bg-brand-soft/30 p-3 text-[0.8125rem] leading-relaxed text-fw-muted">
          Your contributor profile goes in with it. Once it&apos;s merged you&apos;ll be in the{' '}
          <a href={SPOTLIGHT_URL} target="_blank" rel="noopener noreferrer" className="text-brand-hover underline">
            Spotlight Zone
          </a>
          , and your badges start with this one.
        </p>
      )}

      {/* Only when it happened, and only when it matters: a change elsewhere
          in the page is GitHub's to combine and not worth a word. The
          maintainers get the same news, in the pull request itself. */}
      {sent.overlap && (
        <p className="mt-6 rounded-lg border border-fw-border-soft bg-fw-surface-2/40 p-3 text-[0.8125rem] leading-relaxed text-fw-muted">
          Someone else changed the same lines
          {sent.overlapPaths && sent.overlapPaths.length > 0 && (sent.pages?.length ?? 1) > 1
            ? ` of ${sent.overlapPaths.length === 1 ? 'one of these pages' : `${sent.overlapPaths.length} of these pages`}`
            : ' of this page'}{' '}
          while you were writing. The maintainers will reconcile the two, so there&apos;s
          nothing you need to do.
        </p>
      )}

      {sent.framework ? (
        <FrameworkNext name={sent.framework.name} steward={sent.framework.steward} />
      ) : (
      <section className="mt-8">
        <h3 className="text-sm font-semibold text-fw-strong">What happens next</h3>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[0.8125rem] leading-relaxed text-fw-muted">
          <li>
            The maintainers read it. If the framework has a steward, we&apos;ve
            asked them to review it too.
          </li>
          <li>
            If someone has a question or suggests a change, GitHub lets you know.
            You reply on the page linked above.
          </li>
          <li>
            Small fixes, like a typo, the maintainers can make themselves, without
            sending it back to you.
          </li>
          <li>Once it&apos;s accepted, your change appears on the site.</li>
        </ul>
      </section>
      )}

      {/* Asked here rather than before sending: now there's a link to share. */}
      <p className="mt-6 rounded-lg border border-fw-border-soft bg-fw-surface-2/40 p-3 text-[0.8125rem] leading-relaxed text-fw-muted">
        {sent.framework ? 'Want the community’s take on the scope too?' : 'Want the community’s take too?'} Share the
        link in{' '}
        <a
          href={DISCORD_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-brand-hover underline"
        >
          our Discord
        </a>
        .{!sent.framework && <> Worth it for judgement calls, or anything you&apos;re not sure about.</>}
      </p>

      <div className="mt-8 text-center">
        <Button variant="outline" onClick={() => onGoTo('choose')}>
          Suggest another change
        </Button>
      </div>
    </Card>
  )
}

const DEV_SITE = 'https://frameworks.securityalliance.dev/'
const A = 'font-medium text-brand-hover underline'

// A new framework is reviewed for its scope before its pages, and lands on the
// dev site first: said here, so the wait reads as the process, not silence.
function FrameworkNext({ name, steward }: { name: string; steward: boolean }) {
  const link = (href: string, text: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className={A}>
      {text}
    </a>
  )
  return (
    <>
      <section className="mt-8">
        <h3 className="text-sm font-semibold text-fw-strong">What happens next for a new framework</h3>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[0.8125rem] leading-relaxed text-fw-muted">
          <li>
            The maintainers look at the scope first: is it a domain of its own, or a better fit inside an existing
            framework? If it fits elsewhere, we&apos;ll suggest where.
          </li>
          <li>Then the pages get the usual review. Questions and suggested changes reach you through GitHub.</li>
          <li>
            Once merged, it&apos;s on the {link(DEV_SITE, 'dev site')}. It moves to the main site when the maintainers
            promote it.
          </li>
          <li>More pages can come in their own suggestions once it&apos;s merged.</li>
        </ol>
      </section>
      <p className="mt-6 rounded-lg border border-brand/30 bg-brand-soft/30 p-3 text-[0.8125rem] leading-relaxed text-fw-text">
        {steward ? (
          <>
            You said you&apos;d like to steward {name}, and the pull request says so too. We&apos;ll talk about it
            there. Meanwhile, here&apos;s {link(STEWARDSHIP_URL, 'what stewards do')}.
          </>
        ) : (
          <>
            Want to look after {name} over time? {link(STEWARDSHIP_URL, 'Read what stewards do')}, then tell us in the
            pull request.
          </>
        )}
      </p>
    </>
  )
}

/** "Travel Security Guide", "A and B", "3 pages". */
function describe(pages: string[]): string {
  if (pages.length === 1) return pages[0]
  if (pages.length === 2) return `${pages[0]} and ${pages[1]}`
  return `${pages.length} pages`
}

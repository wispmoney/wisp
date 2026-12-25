import {type ParsedLocation, useNavigate, useRouter} from '@tanstack/react-router';
import {type MouseEvent, type ReactNode, useContext, useEffect, useRef} from 'react';

import {InlineAnchor, QuietAnchor, TextLink} from '@/components/core/button';
import {Fold} from '@/components/core/fold';
import {PageFrame} from '@/components/core/page-columns';
import {ScrollArea} from '@/components/core/scroll-area';
import {SectionHeading} from '@/components/core/section-heading';
import {Wordmark} from '@/components/core/wordmark';
import {InAppContext} from '@/components/shared/layout/in-app';
import {cn} from '@/utils/cn';
import {isShown} from '@/utils/is-shown';
import {opensNewTab} from '@/utils/opens-new-tab';

import {SUPPORT_EMAIL} from '../constants';
import {useHeldPlace} from '../hooks/use-held-place';

type DocumentPath = '/help' | '/privacy' | '/terms';

export type DocumentSection = {title: string; id?: string; body: ReactNode};

const DOCUMENTS: {to: DocumentPath; label: string}[] = [
  {to: '/help', label: 'Help'},
  {to: '/privacy', label: 'Privacy notice'},
  {to: '/terms', label: 'Terms'},
];

const CONTENTS = 'On this page';

const sectionId = ({id, title}: DocumentSection) =>
  id ??
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const focusInPlace = (element: HTMLElement | null | undefined) =>
  element?.focus({preventScroll: true});
const focusSection = (id: string) => focusInPlace(document.getElementById(id));

const entryIndex = ({state}: ParsedLocation) => state.__TSR_index ?? 0;

function useFocusOnBack() {
  const router = useRouter();
  const list = useRef<HTMLElement>(null);
  const fold = useRef<HTMLElement>(null);

  useEffect(
    () =>
      router.subscribe('onRendered', ({fromLocation, toLocation, pathChanged, hashChanged}) => {
        if (!fromLocation || pathChanged || !hashChanged) return;
        const wentBack = entryIndex(toLocation) < entryIndex(fromLocation);
        const chosen = list.current?.querySelector<HTMLElement>(`[href="#${fromLocation.hash}"]`);
        // Chrome: going back to an address with a hash moves the focus to its section, just after this event.
        requestAnimationFrame(() => {
          if (wentBack && chosen && isShown(chosen)) focusInPlace(chosen);
          else if (toLocation.hash) focusSection(toLocation.hash);
          else focusInPlace(fold.current?.querySelector('button'));
        });
      }),
    [router],
  );
  return {list, fold};
}

export function DocumentLayout({
  current,
  title,
  intro,
  notice,
  sections,
}: {
  current: DocumentPath;
  title: string;
  intro: ReactNode;
  notice?: ReactNode;
  sections: DocumentSection[];
}) {
  const isInApp = useContext(InAppContext);
  const content = useHeldPlace();
  const {list, fold} = useFocusOnBack();

  useEffect(() => {
    focusSection(decodeURIComponent(window.location.hash.slice(1)));
  }, []);

  return (
    <div
      className={cn(
        'bg-paper font-text text-ink [overflow-anchor:none]',
        !isInApp && 'min-h-dvh pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]',
      )}
    >
      <PageFrame className='pb-6'>
        <header
          className={cn(
            'flex flex-wrap items-center justify-between gap-x-6',
            !isInApp && 'pt-2.5',
          )}
        >
          {!isInApp && <Wordmark />}
          <DocumentLinks current={current} />
        </header>

        <div className='mt-4 wide:mt-8 wide:grid wide:grid-cols-[minmax(--spacing(52),1fr)_minmax(0,--spacing(170))_minmax(0,1fr)] wide:gap-columns'>
          <div className='max-wide:hidden'>
            <nav
              ref={list}
              aria-label={CONTENTS}
              className='flex flex-col not-short:sticky not-short:top-0 not-short:-my-6 not-short:max-h-below-chrome not-short:py-6'
            >
              <p className='text-group text-ink-quiet'>{CONTENTS}</p>
              <ScrollArea
                label={CONTENTS}
                className='-mx-hit-side mt-1 min-h-0'
                viewportClassName='px-hit-side'
              >
                <SectionLinks sections={sections} />
              </ScrollArea>
            </nav>
          </div>

          <div className='min-w-0'>
            <article ref={content} aria-labelledby='document-title'>
              <h1
                id='document-title'
                className='font-display text-access-title text-balance wrap-anywhere'
              >
                {title}
              </h1>
              <div className='mt-3 text-access-intro text-pretty wrap-anywhere text-ink-quiet'>
                {intro}
              </div>
              {notice}
              <nav
                ref={fold}
                aria-label={CONTENTS}
                className='mt-6 border-b border-rule wide:hidden'
              >
                <Fold title={CONTENTS}>
                  <SectionLinks sections={sections} />
                </Fold>
              </nav>
              <div className='mt-8 space-y-8'>
                {sections.map((section) => (
                  <Section key={section.title} {...section} />
                ))}
              </div>
            </article>

            <footer className='mt-14 border-t border-rule pt-4 text-detail wrap-anywhere text-ink-quiet'>
              Questions? Email{' '}
              <InlineAnchor href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</InlineAnchor>.
            </footer>
          </div>
        </div>
      </PageFrame>
    </div>
  );
}

function DocumentLinks({current}: {current: DocumentPath}) {
  return (
    <nav aria-label='Wisp pages' className='flex flex-wrap gap-x-6'>
      {DOCUMENTS.map(({to, label}) => (
        <TextLink
          key={to}
          look='quiet'
          to={to}
          aria-current={to === current ? 'page' : undefined}
          className='aria-[current=page]:text-ink aria-[current=page]:underline aria-[current=page]:decoration-action aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8'
        >
          {label}
        </TextLink>
      ))}
    </nav>
  );
}

function SectionLinks({sections}: {sections: DocumentSection[]}) {
  const navigate = useNavigate();
  const open = (id: string) => (event: MouseEvent) => {
    if (opensNewTab(event)) return;
    event.preventDefault();
    void navigate({to: '.', search: true, hash: id});
    focusSection(id);
  };
  return (
    <ul>
      {sections.map((section) => {
        const id = sectionId(section);
        return (
          <li key={id}>
            <QuietAnchor
              href={`#${id}`}
              onClick={open(id)}
              className='flex py-1 text-copy text-pretty wrap-anywhere text-ink-soft'
            >
              {section.title}
            </QuietAnchor>
          </li>
        );
      })}
    </ul>
  );
}

function Section(section: DocumentSection) {
  const id = sectionId(section);
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} tabIndex={-1} className='scroll-mt-6 outline-none'>
      <SectionHeading id={headingId} title={section.title} />
      <div className='mt-1 space-y-3 text-copy text-pretty wrap-anywhere text-ink-soft [&_li]:ml-5 [&_ul]:list-disc [&_ul]:space-y-2'>
        {section.body}
      </div>
    </section>
  );
}

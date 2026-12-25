import {Link, useNavigate} from '@tanstack/react-router';
import {type MouseEvent, type ReactNode, useContext, useEffect} from 'react';

import {InlineAnchor} from '@/components/core/button';
import {Fold} from '@/components/core/fold';
import {PageFrame} from '@/components/core/page-columns';
import {ScrollArea} from '@/components/core/scroll-area';
import {SectionHeading} from '@/components/core/section-heading';
import {Wordmark} from '@/components/core/wordmark';
import {InAppContext} from '@/components/shared/layout/in-app';
import {cn} from '@/utils/cn';
import {opensNewTab} from '@/utils/opens-new-tab';

import {SUPPORT_EMAIL} from '../constants';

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

const focusSection = (id: string) => document.getElementById(id)?.focus({preventScroll: true});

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

  useEffect(() => {
    focusSection(decodeURIComponent(window.location.hash.slice(1)));
  }, []);

  return (
    <div
      className={cn(
        'bg-paper font-text text-ink',
        !isInApp && 'min-h-dvh pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]',
      )}
    >
      <PageFrame className='pb-6'>
        <header
          className={cn(
            'flex flex-wrap items-center justify-between gap-x-6',
            !isInApp && 'min-h-access-top',
          )}
        >
          {!isInApp && <Wordmark />}
          <DocumentLinks current={current} />
        </header>

        <div className='mt-4 wide:mt-8 wide:grid wide:grid-cols-[minmax(--spacing(52),1fr)_minmax(0,--spacing(170))_minmax(0,1fr)] wide:gap-columns'>
          <div className='max-wide:hidden'>
            <nav aria-label={CONTENTS} className='not-short:sticky not-short:top-6'>
              <p className='text-group text-ink-quiet'>{CONTENTS}</p>
              <ScrollArea
                label={CONTENTS}
                className='-mx-hit-side mt-1 not-short:max-h-side-height'
                viewportClassName='px-hit-side'
              >
                <SectionLinks sections={sections} />
              </ScrollArea>
            </nav>
          </div>

          <div className='min-w-0'>
            <article aria-labelledby='document-title'>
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
              <nav aria-label={CONTENTS} className='mt-6 border-b border-rule wide:hidden'>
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
        <Link
          key={to}
          to={to}
          aria-current={to === current ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-link items-center rounded-focus transition-[color,scale,opacity] duration-press',
            'hit-area press text-link text-ink-quiet focus-inside hit-side hover:text-action',
            'aria-[current=page]:text-ink aria-[current=page]:underline aria-[current=page]:decoration-action aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8',
          )}
        >
          {label}
        </Link>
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
            <a
              href={`#${id}`}
              onClick={open(id)}
              className='hit-area flex min-h-link press items-center rounded-focus py-1 text-copy text-pretty wrap-anywhere text-ink-soft transition-[color,scale,opacity] duration-press focus-inside hit-side hover:text-action'
            >
              {section.title}
            </a>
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

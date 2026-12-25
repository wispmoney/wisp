import {Link} from '@tanstack/react-router';
import {ChevronDown} from 'lucide-react';
import {useContext, useEffect, useRef, useState} from 'react';

import {BrandSymbol} from '@/components/core/brand-symbol';
import {InAppContext} from '@/components/shared/layout/in-app';
import {TEXT_LINK} from '@/components/shared/text-link';
import {cn} from '@/utils/cn';

import {SUPPORT_EMAIL} from '../constants';

type DocumentPath = '/help' | '/privacy' | '/terms';

const DOCUMENTS: {to: DocumentPath; label: string}[] = [
  {to: '/help', label: 'Help'},
  {to: '/privacy', label: 'Privacy notice'},
  {to: '/terms', label: 'Terms'},
];

type Heading = {id: string; title: string};

export function DocumentLayout({
  current,
  title,
  intro,
  children,
}: {
  current: DocumentPath;
  title: string;
  intro?: React.ReactNode;
  children: React.ReactNode;
}) {
  const isInApp = useContext(InAppContext);
  const article = useRef<HTMLElement>(null);
  const [headings, setHeadings] = useState<Heading[]>([]);

  useEffect(() => {
    const found = [...(article.current?.querySelectorAll<HTMLHeadingElement>('h2[id]') ?? [])].map(
      (h) => ({id: h.id, title: h.textContent ?? ''}),
    );
    setHeadings(found);
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (hash) document.getElementById(hash)?.scrollIntoView();
  }, []);

  return (
    <div data-old-column='' className='min-h-dvh bg-background text-foreground'>
      <header className='border-b'>
        <div className='mx-auto flex min-h-14 max-w-5xl items-center justify-between px-4 md:px-6'>
          {!isInApp && (
            <Link to='/' aria-label='Wisp home' className='flex min-h-11 shrink-0 items-center'>
              <BrandSymbol size='link' />
            </Link>
          )}
          <nav
            aria-label='Wisp pages'
            className={cn('flex flex-wrap gap-1', isInApp ? '-ml-2' : 'justify-end')}
          >
            {DOCUMENTS.map(({to, label}) => (
              <Link
                key={to}
                to={to}
                aria-current={to === current ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center rounded-md px-2 text-body-small text-muted-foreground hover:text-foreground',
                  to === current && 'font-medium text-foreground',
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <div className='mx-auto max-w-5xl px-4 py-8 md:px-6 lg:grid lg:grid-cols-[13rem_minmax(0,42.5rem)] lg:gap-12 lg:py-12'>
        <aside className='hidden lg:block'>
          {headings.length > 1 && (
            <nav aria-label='On this page' className='sticky top-8'>
              <p className='text-label text-muted-foreground'>On this page</p>
              <ul className='mt-2 space-y-1 border-l'>
                {headings.map((h) => (
                  <li key={h.id}>
                    <a
                      href={`#${h.id}`}
                      className='-ml-px block border-l border-transparent py-1 pl-3 text-body-small text-muted-foreground hover:border-foreground hover:text-foreground'
                    >
                      {h.title}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </aside>

        <div>
          <article ref={article} aria-labelledby='document-title'>
            <h1 id='document-title' className='text-page-title'>
              {title}
            </h1>
            {intro && (
              <div className='mt-3 text-body text-pretty text-muted-foreground'>{intro}</div>
            )}

            {headings.length > 1 && (
              <details className='group mt-6 rounded-md border lg:hidden'>
                <summary className='flex min-h-11 list-none items-center justify-between px-3 text-body font-medium [&::-webkit-details-marker]:hidden'>
                  On this page
                  <ChevronDown
                    aria-hidden='true'
                    className='size-4 text-muted-foreground transition-transform group-open:rotate-180'
                  />
                </summary>
                <ul className='border-t px-3 py-2'>
                  {headings.map((h) => (
                    <li key={h.id}>
                      <a
                        href={`#${h.id}`}
                        className='flex min-h-11 items-center text-body text-muted-foreground hover:text-foreground'
                      >
                        {h.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <div className='mt-8 space-y-10'>{children}</div>
          </article>

          <footer className='mt-16 border-t pt-4 text-body-small text-muted-foreground'>
            Questions? Email{' '}
            <a href={`mailto:${SUPPORT_EMAIL}`} className={TEXT_LINK}>
              {SUPPORT_EMAIL}
            </a>
            .
          </footer>
        </div>
      </div>
    </div>
  );
}

import {ArrowLeft} from 'lucide-react';
import {type ReactNode, useContext, useEffect, useId, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Wordmark} from '@/components/core/wordmark';
import {InAppContext} from '@/components/shared/layout/in-app';
import {cn} from '@/utils/cn';

type AccessStepProps = {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
};

let accessPageShown = false;

function AccessStep({title, intro, children}: AccessStepProps) {
  // Chrome: counts text as the largest contentful paint only once it is painted visibly.
  const [follows] = useState(() => accessPageShown);
  const introId = useId();
  const step = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    accessPageShown = true;
    if (!follows || step.current!.matches(':focus-within')) return;
    window.scrollTo(0, 0);
    heading.current!.focus({preventScroll: true});
  }, [follows]);
  return (
    <section
      ref={step}
      aria-labelledby='auth-title'
      data-testid='auth-content'
      className={cn('access-grid', follows && 'motion-safe:animate-arrive')}
    >
      <div>
        <h1
          id='auth-title'
          ref={heading}
          tabIndex={-1}
          aria-describedby={intro ? introId : undefined}
          className='font-display text-access-title text-balance wrap-anywhere outline-none wide:max-w-[11ch]'
        >
          {title}
        </h1>
        {intro && (
          <div
            id={introId}
            className='mt-3 max-w-[34ch] space-y-2 font-text text-access-intro text-pretty wrap-anywhere text-ink-quiet'
          >
            {intro}
          </div>
        )}
      </div>
      <div>{children}</div>
    </section>
  );
}

export function AccessPage({onBack, ...step}: AccessStepProps & {onBack?: () => void}) {
  const isInApp = useContext(InAppContext);
  return (
    <div data-testid='auth-page' className='min-h-dvh bg-paper text-ink'>
      <div className='access-page'>
        <header className='flex h-access-top shrink-0 items-center'>
          {onBack ? (
            <Button variant='text' icon={<ArrowLeft aria-hidden />} onClick={onBack}>
              Back
            </Button>
          ) : (
            !isInApp && <Wordmark />
          )}
        </header>
        <AccessStep key={step.title} {...step} />
      </div>
    </div>
  );
}

export function AccessLinks({children}: {children: ReactNode}) {
  return (
    <div className='mt-4 flex flex-col items-center gap-2 text-center font-text text-copy text-ink-quiet'>
      {children}
    </div>
  );
}

export const Address = ({children, ...data}: {children: string; 'data-testid'?: string}) => (
  <strong className='font-medium text-ink' {...data}>
    {children}
  </strong>
);

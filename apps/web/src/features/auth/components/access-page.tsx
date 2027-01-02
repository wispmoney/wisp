import {ArrowLeft} from 'lucide-react';
import {type ComponentProps, type ReactNode, useContext, useEffect, useState} from 'react';

import {Button, TextLink} from '@/components/core/button';
import {StepPage, StepSheet} from '@/components/core/step-page';
import {Wordmark} from '@/components/core/wordmark';
import {EmailAddress} from '@/components/shared/email-address';
import {InAppContext} from '@/components/shared/layout/in-app';
import {useHeightAboveKeyboard} from '@/hooks/use-height-above-keyboard';

type AccessStepProps = Pick<
  ComponentProps<typeof StepPage>,
  'title' | 'intro' | 'ribbon' | 'children'
>;

let accessPageShown = false;

function AccessStep({children, ...page}: AccessStepProps) {
  // Chrome: counts text as the largest contentful paint only once it is painted visibly.
  const [follows] = useState(() => accessPageShown);
  const isKeyboardOpen = useHeightAboveKeyboard() !== null;
  useEffect(() => {
    accessPageShown = true;
    if (!follows) return;
    window.scrollTo(0, 0);
    document.querySelector('input:focus')?.scrollIntoView({block: 'nearest'});
  }, [follows]);
  return (
    <StepPage
      hidesRibbon={isKeyboardOpen}
      opensVisit={!follows}
      arrives={follows}
      data-testid='auth-content'
      {...page}
    >
      {children}
    </StepPage>
  );
}

type AccessPageProps = Omit<AccessStepProps, 'ribbon'> & {
  hasRibbon?: boolean;
  onBack?: () => void;
  onHelp?: () => void;
};

export function AccessPage({hasRibbon = false, onBack, onHelp, ...page}: AccessPageProps) {
  const isInApp = useContext(InAppContext);
  const top = !isInApp && (
    <>
      {onBack ? (
        <Button variant='text' icon={<ArrowLeft aria-hidden />} onClick={onBack}>
          Back
        </Button>
      ) : (
        <Wordmark />
      )}
      <TextLink look='quiet' to='/help' onClick={onHelp}>
        Help
      </TextLink>
    </>
  );
  return (
    <StepSheet top={top}>
      <AccessStep key={page.title} ribbon={hasRibbon ? 'edge' : 'room'} {...page} />
    </StepSheet>
  );
}

export const Address = ({
  children,
  end,
  ...data
}: {
  children: string;
  end?: string;
  'data-testid'?: string;
}) => (
  <strong className='font-medium text-ink' {...data}>
    <EmailAddress end={end}>{children}</EmailAddress>
  </strong>
);

export const Paragraphs = ({children}: {children: ReactNode}) => (
  <div className='space-y-2'>{children}</div>
);

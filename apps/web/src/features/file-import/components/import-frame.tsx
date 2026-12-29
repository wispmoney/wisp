import type {ComponentProps, ReactNode} from 'react';

import {StepPage} from '@/components/core/step-page';
import {useIsSetupVisit} from '@/hooks/use-first-setup';

const useKicker = (setupStep?: 1 | 2 | 3) =>
  useIsSetupVisit() && setupStep ? `Step ${setupStep} of 3` : 'Statements';

export function ImportFrame({
  setupStep,
  title,
  description,
  body,
  ...page
}: {
  setupStep?: 1 | 2 | 3;
  title: string;
  description?: ReactNode;
  body?: ReactNode;
} & Pick<ComponentProps<typeof StepPage>, 'art' | 'side' | 'room' | 'foot' | 'holdsFoot'>) {
  const kicker = useKicker(setupStep);
  return (
    <StepPage kicker={kicker} title={title} intro={description} data-testid='import-step' {...page}>
      {body}
    </StepPage>
  );
}

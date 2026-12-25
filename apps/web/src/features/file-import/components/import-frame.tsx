import type {ReactNode} from 'react';

import {StepPage} from '@/components/core/step-page';

export function ImportFrame({
  title,
  description,
  body,
  footer,
}: {
  title: string;
  description?: string;
  body?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <StepPage
      kicker='Statements'
      title={title}
      intro={description}
      data-testid='import-step'
      foot={
        footer && (
          <div className='flex w-full flex-col gap-2 md:flex-row md:items-center md:justify-end'>
            {footer}
          </div>
        )
      }
    >
      {body}
    </StepPage>
  );
}

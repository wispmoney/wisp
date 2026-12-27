import type {ComponentProps, ReactNode} from 'react';

import {StepPage} from '@/components/core/step-page';

export function ImportFrame({
  title,
  description,
  body,
  footer,
  ...page
}: {
  title: string;
  description?: ReactNode;
  body?: ReactNode;
  footer?: ReactNode;
} & Pick<ComponentProps<typeof StepPage>, 'art' | 'side' | 'foot' | 'holdsFoot'>) {
  return (
    <StepPage
      kicker='Statements'
      title={title}
      intro={description}
      data-testid='import-step'
      foot={
        footer && (
          <div className='flex w-full flex-col gap-2 wide:flex-row wide:items-center wide:justify-end'>
            {footer}
          </div>
        )
      }
      {...page}
    >
      {body}
    </StepPage>
  );
}

import type {ReactNode} from 'react';

import {LayerStep} from '@/components/core/layer-step';

export function ImportFrame({
  title,
  description,
  onBack,
  body,
  footer,
}: {
  title: string;
  description?: string;
  onBack?: () => void;
  body: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <LayerStep title={title} onBack={onBack} footer={footer}>
      <div className='flex flex-col gap-4' data-testid='bank-import-dialog-body'>
        {description && <p className='text-copy text-ink-soft'>{description}</p>}
        {body}
      </div>
    </LayerStep>
  );
}

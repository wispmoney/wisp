import {StepFrame} from '@/components/shared/step-frame';

export function ImportFrame({
  backLabel = 'Back to the summary',
  ...props
}: Parameters<typeof StepFrame>[0]) {
  return (
    <StepFrame
      testId='bank-import-dialog-body'
      srDescription='Statement files from your bank, imported into your accounts.'
      backLabel={backLabel}
      {...props}
    />
  );
}

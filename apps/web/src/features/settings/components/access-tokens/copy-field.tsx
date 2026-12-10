import {Check, CircleAlert, Copy} from 'lucide-react';

import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {fieldVariants} from '@/components/ui/field';
import {Label} from '@/components/ui/label';
import {cn} from '@/utils/cn';

import {useCopy} from './use-copy';

type CopyFieldProps = {
  id: string;
  label: string;
  value: string;
  copyLabel: string;
  errorMessage: string;
};

export function CopyField({id, label, value, copyLabel, errorMessage}: CopyFieldProps) {
  const {copy, copied, failed: copyError} = useCopy(value);

  return (
    <div className='space-y-2'>
      <Label htmlFor={id}>{label}</Label>
      <div className={cn(fieldVariants(), 'flex h-11 px-0 max-sm:h-12')}>
        <input
          id={id}
          readOnly
          value={value}
          spellCheck={false}
          autoComplete='off'
          onFocus={(event) => event.currentTarget.select()}
          className='min-w-0 flex-1 bg-transparent px-3 font-mono text-body text-ellipsis text-foreground outline-none selection:bg-primary selection:text-primary-foreground'
        />
        <Button
          type='button'
          variant='ghost'
          onClick={() => void copy()}
          className='h-full shrink-0 rounded-l-none border-l px-3'
        >
          {copied ? (
            <Check className='size-4 text-success' aria-hidden='true' />
          ) : (
            <Copy className='size-4' aria-hidden='true' />
          )}
          {copied ? 'Copied' : copyLabel}
        </Button>
      </div>
      {copyError && (
        <Alert variant='destructive' role='alert'>
          <CircleAlert aria-hidden='true' />
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

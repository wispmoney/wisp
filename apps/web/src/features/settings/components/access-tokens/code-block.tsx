import {Check, Copy} from 'lucide-react';

import {Button} from '@/components/ui/button';

import {useCopy} from './use-copy';

/** A command or config to paste elsewhere: its name and Copy in a bar above monospace text that scrolls sideways. */
export function CodeBlock({label, code}: {label: string; code: string}) {
  const {copy, copied, failed} = useCopy(code);
  return (
    <figure aria-label={label} className='overflow-hidden rounded-md border bg-background'>
      <div className='flex min-h-9 items-center justify-between gap-2 border-b pr-1 pl-3 max-sm:min-h-12'>
        <figcaption className='min-w-0 truncate text-label text-muted-foreground'>
          {label}
        </figcaption>
        <Button
          variant='ghost'
          size='sm'
          onClick={() => void copy()}
          aria-label={`Copy ${label}`}
          className='shrink-0 max-sm:h-11'
        >
          {copied ? (
            <Check className='size-4 text-success' aria-hidden='true' />
          ) : (
            <Copy className='size-4' aria-hidden='true' />
          )}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className='overflow-x-auto px-3 py-2.5 font-mono text-body-small leading-relaxed text-foreground'>
        <code>{code}</code>
      </pre>
      {failed && (
        <p role='alert' className='border-t px-3 py-2 text-body-small text-destructive'>
          Could not copy. Select the text and copy it manually.
        </p>
      )}
    </figure>
  );
}

import {Check, Copy} from 'lucide-react';

import {Button} from './button';
import {WidestLabel} from './widest-label';

export type CopyState = {copied: boolean; refused: boolean; onCopy: () => void};

type CopyButtonProps = Omit<CopyState, 'refused'> & {label?: string; of?: string};

export function CopyButton({copied, onCopy, label = 'Copy', of}: CopyButtonProps) {
  const says = copied ? 'Copied' : label;
  return (
    <span className='-mr-1.5 flex shrink-0'>
      <Button variant='text' bleeds='start' aria-label={of && `${says} ${of}`} onClick={onCopy}>
        <WidestLabel
          labels={[label, 'Copied']}
          icon={copied ? <Check /> : <Copy />}
          className='justify-items-end'
        >
          {says}
        </WidestLabel>
      </Button>
      <span role='status' className='sr-only font-text'>
        {copied && 'Copied'}
      </span>
    </span>
  );
}

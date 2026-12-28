import {useId, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer} from '@/components/core/layer';
import {RowLine} from '@/components/core/row';

import type {ListedGroup} from '../utils/scope-notes';

type AccountsButtonProps = {
  title: string;
  groups: ListedGroup[];
  live?: boolean;
  height?: 'row' | 'line';
  'data-report-opener'?: string;
};

export function AccountsButton({title, groups, live = true, ...props}: AccountsButtonProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={button}
        variant='text'
        aria-haspopup='dialog'
        onClick={() => setOpen(true)}
        {...props}
      >
        {title}
      </Button>
      {live && (
        <Layer
          open={open}
          title={title}
          onClose={() => setOpen(false)}
          opener={() => button.current}
          startsAtOpener
        >
          {groups.map((group, i) => (
            <AccountGroup key={i} {...group} onLeave={() => setOpen(false)} />
          ))}
        </Layer>
      )}
    </>
  );
}

function AccountGroup({
  title,
  accounts,
  note,
  action,
  onLeave,
}: ListedGroup & {onLeave: () => void}) {
  const headingId = useId();
  const listed = [...accounts].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section aria-labelledby={title && headingId} className='not-first:pt-6'>
      {title && (
        <h3 id={headingId} className='pb-1 font-text text-group text-ink-quiet'>
          {title}
        </h3>
      )}
      <ul>
        {listed.map(({id, name, detail}) => (
          <li key={id}>
            <RowLine
              look='wrapped'
              title={name}
              value={<span className='text-detail text-ink-quiet'>{detail}</span>}
            />
          </li>
        ))}
      </ul>
      {note && <p className='pt-1 text-detail text-balance text-ink-quiet'>{note}</p>}
      {action && (
        <div className='pt-1'>
          <Button
            variant='soft'
            onClick={() => {
              onLeave();
              action.onPress();
            }}
          >
            {action.label}
          </Button>
        </div>
      )}
    </section>
  );
}

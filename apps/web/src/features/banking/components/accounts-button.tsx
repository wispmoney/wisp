import {type ReactNode, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {Layer} from '@/components/core/layer';

import type {ListedAccount} from '../utils/scope-notes';

type AccountsButtonProps = {
  title: string;
  accounts: ListedAccount[];
  note?: ReactNode;
  action?: {label: string; onPress: () => void};
  live?: boolean;
  height?: 'row' | 'line';
  bleeds?: 'words';
  children?: string;
  'data-report-opener'?: string;
};

export function AccountsButton({
  title,
  accounts,
  note,
  action,
  live = true,
  children = title,
  ...props
}: AccountsButtonProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const listed = [...accounts].sort((a, b) => a.name.localeCompare(b.name));
  const act = () => {
    setOpen(false);
    action!.onPress();
  };
  return (
    <>
      <Button
        ref={button}
        variant='text'
        aria-haspopup='dialog'
        onClick={() => setOpen(true)}
        {...props}
      >
        {children}
      </Button>
      {live && (
        <Layer
          open={open}
          title={title}
          onClose={() => setOpen(false)}
          opener={() => button.current}
          footer={action && <Button onClick={act}>{action.label}</Button>}
        >
          <ul className='flex flex-col gap-3 text-copy text-ink-soft'>
            {listed.map(({id, name, detail}) => (
              <li key={id} className='wrap-anywhere'>
                {name}
                {detail && <span className='block text-detail text-ink-quiet'>{detail}</span>}
              </li>
            ))}
          </ul>
          {note && <p className='pt-3 text-copy text-balance text-ink-quiet'>{note}</p>}
        </Layer>
      )}
    </>
  );
}

import type {LinkComponentProps} from '@tanstack/react-router';
import {X} from 'lucide-react';
import type {ComponentProps, MouseEventHandler, ReactNode, Ref} from 'react';

import {Button, TextLink} from './button';
import {IconButton} from './icon-button';
import {WordBone} from './line-bone';
import {Mark} from './mark';

type Press = Pick<
  ComponentProps<typeof Button>,
  'onClick' | 'busy' | 'busyLabel' | 'locked' | 'aria-haspopup' | 'aria-expanded'
>;

type TaskAction = {label: string} & (
  | {link: Omit<LinkComponentProps<'a'>, 'children' | 'className' | 'disabled'>}
  | {press: Press}
  | {isBone: true}
);

type TaskRowProps = {
  icon: ReactNode;
  urgent?: boolean;
  title: ReactNode;
  detail?: ReactNode;
  action?: TaskAction;
  onClose?: MouseEventHandler<HTMLButtonElement>;
  closeRef?: Ref<HTMLButtonElement>;
};

export function TaskRow({
  icon,
  urgent = false,
  title,
  detail,
  action,
  onClose,
  closeRef,
}: TaskRowProps) {
  return (
    <div className='flex min-h-row items-center gap-x-row-gap py-2 font-text text-row text-ink'>
      <Mark icon={icon} tone={urgent ? 'var(--color-attention)' : undefined} />
      <div className='flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5'>
        <div className='min-w-0 flex-[1_1_9rem]'>
          <p className='text-balance wrap-anywhere'>{title}</p>
          {detail && (
            <p className='mt-0.75 text-detail text-balance wrap-anywhere text-ink-quiet'>
              {detail}
            </p>
          )}
        </div>
        {(action ?? onClose) && (
          <div className='ml-auto flex items-center gap-4'>
            {action && <Action {...action} />}
            {onClose && (
              <IconButton
                ref={closeRef}
                label={typeof title === 'string' ? `Close task: ${title}` : 'Close'}
                icon={<X />}
                className='-mr-2.5'
                onClick={onClose}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Action({label, ...kind}: TaskAction) {
  if ('link' in kind) return <TextLink {...kind.link}>{label}</TextLink>;
  if ('press' in kind)
    return (
      <Button variant='text' bleeds='end' waitsAt='middle' {...kind.press}>
        {label}
      </Button>
    );
  return (
    <span className='flex min-h-link items-center text-link'>
      <WordBone words={label} />
    </span>
  );
}

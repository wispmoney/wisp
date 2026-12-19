import type {ComponentProps, ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {ICON_BUTTON} from './icon-button-look';

type IconButtonProps = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> & {
  label: string;
  icon: ReactNode;
};

export function IconButton({label, icon, className, type = 'button', ...props}: IconButtonProps) {
  return (
    <button type={type} aria-label={label} className={cn(ICON_BUTTON, className)} {...props}>
      {icon}
    </button>
  );
}

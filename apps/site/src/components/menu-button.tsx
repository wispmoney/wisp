import {Menu, X} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';

export const MenuButton = () => (
  <IconButton
    label='Menu'
    popoverTarget='site-menu'
    className='-mr-site-menu-edge links-fit:hidden'
    icon={
      <>
        <Menu aria-hidden className='menu-open:hidden' />
        <X aria-hidden className='hidden menu-open:block' />
      </>
    }
  />
);

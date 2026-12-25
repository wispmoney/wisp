import {Plus} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';

import {useAddData} from '../use-add-data';

export function AddDataButton({className}: {className?: string}) {
  const {openMenu} = useAddData();
  return (
    <IconButton
      label='Add data'
      icon={<Plus />}
      onClick={openMenu}
      data-add-data
      className={className}
    />
  );
}

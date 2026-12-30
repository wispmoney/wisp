import {Plus} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';
import {cn} from '@/utils/cn';

import {useAddData} from '../use-add-data';
import {useStartData} from '../use-start-data';

export function AddDataButton({className}: {className?: string}) {
  const {openMenu} = useAddData();
  const {mayBeEmpty} = useStartData();
  if (mayBeEmpty) return <span aria-hidden className={cn('size-control shrink-0', className)} />;
  return <IconButton label='Add data' icon={<Plus />} onClick={openMenu} className={className} />;
}

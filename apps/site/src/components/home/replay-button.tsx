import {RotateCcw} from 'lucide-react';

import {IconButton} from '@/components/core/icon-button';

export const ReplayButton = ({label}: {label: string}) => (
  <IconButton label={label} icon={<RotateCcw aria-hidden />} />
);

import type {LucideIcon} from 'lucide-react';

export const RowIcon = ({icon: Icon}: {icon: LucideIcon}) => (
  <Icon aria-hidden data-row-icon className='size-4.5 shrink-0 icon-stroke text-ink-quiet' />
);

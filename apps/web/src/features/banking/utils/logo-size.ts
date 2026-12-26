import {cn} from '@/utils/cn';

const SIZES = {
  row: 'size-mark',
  cell: 'size-cell-mark',
  preview: 'size-preview-mark',
} as const;

export type LogoSize = keyof typeof SIZES;

export const logoSize = (size: LogoSize) => cn(SIZES[size], 'border-0');

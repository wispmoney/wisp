import {formatCount} from '@/utils/count';

export const badgeCount = (count: number) => (count > 99 ? '99+' : formatCount(count));

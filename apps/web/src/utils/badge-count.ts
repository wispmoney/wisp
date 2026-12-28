import {countText} from '@/utils/counts';

export const badgeCount = (count: number) => (count > 99 ? '99+' : countText(count));

import {countText} from '@/utils/count-label';

export const badgeCount = (count: number) => (count > 99 ? '99+' : countText(count));

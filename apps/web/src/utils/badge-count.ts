/** A count as badges show it: past 99, 99+. */
export const badgeCount = (count: number) => (count > 99 ? '99+' : count.toLocaleString());

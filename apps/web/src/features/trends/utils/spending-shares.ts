export const sharedTotal = (cents: number[]) =>
  cents.reduce((sum, part) => sum + Math.max(0, part), 0);

const isShare = (share: number) => share > 0 && share <= 1;

function shareLabel(share: number) {
  const percent = Math.round(share * 100);
  return percent === 0 && share > 0 ? '<1%' : `${percent}%`;
}

export const shareText = (share: number) => (isShare(share) ? shareLabel(share) : undefined);

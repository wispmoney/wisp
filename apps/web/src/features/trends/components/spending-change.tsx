import {signed} from '@/features/dashboard/utils/format';

export function SpendingChange({cents, currency}: {cents: number; currency: string | null}) {
  return (
    <span className={cents > 0 ? 'text-warning' : 'text-success'}>{signed(cents, currency)}</span>
  );
}

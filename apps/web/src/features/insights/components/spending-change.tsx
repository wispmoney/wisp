import {signed} from '@/features/dashboard/utils/format';

/** A category's change in money: amber when more was spent, green when less. */
export function SpendingChange({cents, currency}: {cents: number; currency: string | null}) {
  return (
    <span className={cents > 0 ? 'text-warning' : 'text-success'}>{signed(cents, currency)}</span>
  );
}

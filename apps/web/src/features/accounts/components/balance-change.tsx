import {Comparison, DELTA} from '@/features/banking/components/spending-comparison';
import {ROOM_CENTS} from '@/features/banking/utils/spending-days';

type BalanceChangeProps = {through: number; compared: number; since: string; currency: string};

export const BalanceChange = ({since, ...figures}: BalanceChangeProps) => (
  <Comparison
    moreIsGood
    joins='on'
    {...figures}
    newAccounts={[]}
    names={String}
    against={{value: 'previous', name: since, title: since}}
  />
);

export const BalanceChangeRoom = ({currency}: {currency: string}) => (
  <p className={DELTA}>
    <BalanceChange through={0} compared={ROOM_CENTS} since='28 Sep 2025' currency={currency} />
  </p>
);

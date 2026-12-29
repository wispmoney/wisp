import {Comparison, DELTA} from '@/features/banking/components/spending-comparison';

export const LONGEST_DATE = '28 Sep 2025';
export const USUAL_CENTS = 9_999_999;

type BalanceChangeProps = {through: number; compared: number; since: string; currency: string};

export const BalanceChange = ({since, ...figures}: BalanceChangeProps) => (
  <Comparison
    moreIsGood
    isBalance
    {...figures}
    newAccounts={[]}
    names={String}
    against={{value: 'previous', name: since, title: since}}
  />
);

export const NoBalance = ({date}: {date: string}) => `No balance known for ${date}`;

export const BalanceChangeRoom = ({
  most = USUAL_CENTS,
  currency,
}: {
  most?: number;
  currency: string;
}) => (
  <div className='grid *:col-start-1 *:row-start-1'>
    <p className={DELTA}>
      <BalanceChange through={most} compared={0} since={LONGEST_DATE} currency={currency} />
    </p>
    <p className={DELTA}>
      <NoBalance date={LONGEST_DATE} />
    </p>
  </div>
);

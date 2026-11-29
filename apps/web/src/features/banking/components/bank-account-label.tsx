type BankAccountLabelProps = {
  accountName: string;
  bankName: string;
  currency: string;
};

/** The account's name, with "Bank · Currency" under it. */
export function BankAccountLabel({accountName, bankName, currency}: BankAccountLabelProps) {
  return (
    <div className='min-w-0'>
      <p className='truncate'>{accountName}</p>
      <p className='flex min-w-0 items-center gap-1.5 text-body-small text-muted-foreground'>
        <span className='truncate'>{bankName}</span>
        <span aria-hidden='true'>·</span>
        <span className='shrink-0'>{currency}</span>
      </p>
    </div>
  );
}

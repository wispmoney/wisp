import {InlineAnchor} from '@/components/core/button';
import {FactsList} from '@/components/core/facts-list';
import {BankConnectionLine} from '@/components/shared/bank-connection-line';

const ADDRESSES = [
  {label: 'Website', name: 'wispmoney.com', href: 'https://wispmoney.com'},
  {label: 'App', name: 'app.wispmoney.com', href: 'https://app.wispmoney.com'},
  {
    label: 'Emails come from',
    name: 'no-reply@wispmoney.com',
    href: 'mailto:no-reply@wispmoney.com',
  },
  {label: 'Support', name: 'support@wispmoney.com', href: 'mailto:support@wispmoney.com'},
];

export function OfficialAddresses() {
  return (
    <>
      <p>
        Wisp uses only these addresses. Wisp never asks for your bank password. You log in to your
        bank only on your bank&apos;s own site.
      </p>
      <FactsList
        facts={ADDRESSES.map(({label, name, href}) => [
          label,
          <InlineAnchor key={href} href={href}>
            {name}
          </InlineAnchor>,
        ])}
      />
      <BankConnectionLine>
        Wisp can only read your accounts. It can&apos;t move money.
      </BankConnectionLine>
    </>
  );
}

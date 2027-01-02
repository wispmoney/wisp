import {BankMarkFace} from '@/features/banking/components/bank-mark-face';

type BankPillProps = {name: string; logo: string; href: string};

export const BankPill = ({name, logo, href}: BankPillProps) => (
  <a
    href={href}
    className='site-link flex min-h-control items-center gap-2.25 rounded-full border border-rule py-1.5 pr-4 pl-2 text-site-note text-ink'
  >
    <BankMarkFace name={name} src={logo} />
    {name}
  </a>
);

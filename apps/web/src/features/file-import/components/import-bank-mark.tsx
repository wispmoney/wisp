import {type Bank, bankShortName} from '@wisp/contracts';

import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {BankMark} from '@/features/banking/components/bank-mark';
import type {BankMarkSize} from '@/features/banking/components/bank-mark-face';
import {catalogMatch} from '@/features/banking/utils/listed-banks';

export function ImportBankMark({bank, size}: {bank: Bank | null; size?: BankMarkSize}) {
  const {supportedBanks} = useGetSupportedBanks(true, {asArtwork: true});
  const match = bank && supportedBanks ? catalogMatch(bank, supportedBanks) : undefined;
  return (
    <BankMark
      size={size}
      name={bank && bankShortName(bank)}
      artwork={match && {logo: match.logo, logoUrl: match.logoUrl}}
    />
  );
}

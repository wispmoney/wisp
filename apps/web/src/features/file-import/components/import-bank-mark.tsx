import {type Bank, bankShortName} from '@wisp/contracts';

import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {BankMark} from '@/features/banking/components/bank-mark';
import {catalogMatch} from '@/features/banking/utils/listed-banks';

export function ImportBankMark({bank, large}: {bank: Bank | null; large?: boolean}) {
  const {supportedBanks} = useGetSupportedBanks(true, {asArtwork: true});
  const match = bank && supportedBanks ? catalogMatch(bank, supportedBanks) : undefined;
  return (
    <BankMark
      round
      large={large}
      name={bank && bankShortName(bank)}
      artwork={match && {logo: match.logo, logoUrl: match.logoUrl}}
    />
  );
}

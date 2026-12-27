import {type BankImportLayoutErrorCode, bankImportLayoutErrorMessage} from '@wisp/contracts';

import {FormMessage} from '@/components/core/form-message';
import {HoldRoom} from '@/components/core/hold-room';

export function LayoutFailure({
  text,
  longest,
}: {
  text: string | undefined;
  longest: BankImportLayoutErrorCode;
}) {
  const saying = (words: string) => <FormMessage message={{kind: 'failure', text: words}} />;
  return (
    <HoldRoom room={[saying(bankImportLayoutErrorMessage({code: longest}))]}>
      {text ? saying(text) : <FormMessage message={null} />}
    </HoldRoom>
  );
}

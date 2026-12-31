import {AccountSteps} from '@/features/accounts/components/details/account-details';

import {type DetailsContentProps, InDetailsSlot} from './details-frame';
import {useLeftDetails} from './use-left-details';

export function AccountContent({
  id,
  open,
  slot,
  headerRef,
  onBack,
  onOpen,
  onMoved,
  onGone,
  onClose,
}: DetailsContentProps) {
  const kept = useLeftDetails();
  return (
    <AccountSteps
      key={id}
      accountId={id}
      open={open}
      onMoved={(into) => onMoved({kind: 'account', id: into})}
      onGone={onGone}
      onClose={onClose}
      onOpenTransaction={(next) => onOpen({kind: 'transaction', id: next}, kept.left())}
    >
      {({children, ...header}) => (
        <InDetailsSlot
          slot={slot}
          headerRef={headerRef}
          header={{...header, onBack: header.onBack ?? onBack}}
          kept={kept}
        >
          {children}
        </InDetailsSlot>
      )}
    </AccountSteps>
  );
}

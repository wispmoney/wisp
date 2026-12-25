import {Button} from '@/components/core/button';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import type {FailureInPlace} from '@/components/core/gives-way';
import {LayerStep} from '@/components/core/layer-step';

import type {ConnectStep, ConnectingBank, ReturnedResult} from './connect-steps';

export function ReturnedStep({
  step: {result, bank},
  onPickBank,
  onConnect,
  isStarting,
  startFailure,
  onImportInstead,
}: {
  step: Extract<ConnectStep, {kind: 'returned'}>;
  onPickBank: () => void;
  onConnect: (bank: ConnectingBank) => void;
  isStarting: boolean;
  startFailure: FailureInPlace;
  onImportInstead?: () => void;
}) {
  const {title, message} = returnedCopy(result, bank);
  const failed = (text: string): FormMessageContent => ({kind: 'failure', text});
  const lockedWhileStarting = (onClick: () => void) =>
    isStarting ? {'aria-disabled': true} : {onClick};
  const other = bank ? 'Choose another bank' : 'Choose a bank';
  return (
    <LayerStep
      title={title}
      footer={
        <>
          {bank ? (
            <>
              <Button
                width='content-when-wide'
                busy={isStarting}
                busyLabel={`Taking you to ${bank.name}…`}
                onClick={() => onConnect(bank)}
              >
                Try again
              </Button>
              <Button variant='text' {...lockedWhileStarting(onPickBank)}>
                {other}
              </Button>
            </>
          ) : (
            <Button width='content-when-wide' onClick={onPickBank}>
              {other}
            </Button>
          )}
          {result !== 'cancelled' && onImportInstead && (
            <Button variant='text' {...lockedWhileStarting(onImportInstead)}>
              Import a file instead
            </Button>
          )}
        </>
      }
    >
      <FormMessage
        message={startFailure.text === undefined ? message : failed(startFailure.text)}
        room={bank ? [message, ...startFailure.room.map(failed)] : undefined}
      />
    </LayerStep>
  );
}

function returnedCopy(
  result: ReturnedResult,
  bank: ConnectingBank | null,
): {title: string; message: FormMessageContent} {
  const shownName = bank?.name ?? 'Your bank';
  switch (result) {
    case 'cancelled':
      return {
        title: `You didn't finish at ${bank?.name ?? 'your bank'}`,
        message: {
          kind: 'warning',
          title: 'Nothing was connected',
          text: `You left ${bank ? `${bank.name}'s` : "your bank's"} site before approving access.`,
        },
      };
    case 'no_accounts':
      return {
        title: `${shownName} didn't share any accounts`,
        message: {
          kind: 'warning',
          title: 'Nothing was connected',
          text: 'Try again and choose at least one account to share.',
        },
      };
    case 'error':
      return {
        title: `${shownName} didn't connect`,
        message: {
          kind: 'failure',
          title: "Couldn't finish the connection",
          text: 'Nothing was connected. Try again in a moment.',
        },
      };
  }
}

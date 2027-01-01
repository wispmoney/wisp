import {DEMO_ERROR_COPY} from '@wisp/contracts';
import {CalendarClock, LogIn, ReceiptText} from 'lucide-react';

import {BrandSymbol} from '@/components/core/brand-symbol';
import {Button} from '@/components/core/button';
import {FailingLine, type FailureInPlace} from '@/components/core/gives-way';
import {StepAction} from '@/components/core/step-form';
import {StepPage, StepPoint} from '@/components/core/step-page';
import {BankConnectionLine} from '@/components/shared/bank-connection-line';
import {DemoSignUpButton} from '@/components/shared/demo-sign-up';
import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {BankMark} from '@/features/banking/components/bank-mark';
import type {ConnectingBank} from '@/utils/connecting-bank';

import type {ReturnedResult} from '../use-add-data';
import {returnedWords} from '../utils/returned-words';

const KICKER = 'Bank sync';
const taking = (name: string) => `Taking you to ${name}…`;

export type StartProps = {isStarting: boolean; failure: FailureInPlace};

export function BankMarkOf({bank}: {bank: ConnectingBank | null}) {
  const {supportedBanks} = useGetSupportedBanks(true, {asArtwork: true});
  const listed = supportedBanks?.find(
    ({name, country}) => name === bank?.name && country === bank.country,
  );
  return <BankMark size='way' name={bank?.name ?? null} artwork={listed} />;
}

export function Joined({bank}: {bank: ConnectingBank | null}) {
  return (
    <span aria-hidden className='joined-marks'>
      <BankMarkOf bank={bank} />
      <span className='w-8 border-b border-rule' />
      <span className='grid size-way-mark place-items-center rounded-full bg-surface'>
        <BrandSymbol size='link' />
      </span>
    </span>
  );
}

export function ConfirmConnect({
  bank,
  onContinue,
  isStarting,
  failed,
  failure,
}: StartProps & {bank: ConnectingBank; failed: boolean; onContinue: () => void}) {
  return (
    <StepPage
      kicker={KICKER}
      title={`Connect ${bank.name}`}
      art={<Joined bank={bank} />}
      foot={
        <>
          <StepAction
            message={failed ? {kind: 'failure', text: failure.text} : null}
            room={failure.room}
          >
            <Button
              busy={isStarting}
              busyLabel={taking(bank.name)}
              failed={failed}
              onClick={onContinue}
            >
              Continue to {bank.name}
            </Button>
          </StepAction>
          <div className='w-full pt-2.5'>
            <BankConnectionLine />
          </div>
        </>
      }
    >
      <StepPoint icon={<ReceiptText />} title='Wisp reads balances and transactions'>
        They become your spending, income and upcoming payments.
      </StepPoint>
      <StepPoint icon={<CalendarClock />} title='Access ends by itself'>
        Your bank sets the date. Wisp reminds you before then, and you can reconnect, even after it
        has ended. You can remove the bank at any time in Accounts.
      </StepPoint>
      <StepPoint icon={<LogIn />} title='You approve it with your bank'>
        Enable Banking&apos;s page opens first and takes you to your bank. Wisp never asks for your
        bank password.
      </StepPoint>
    </StepPage>
  );
}

export function NotConnected({
  bank,
  result,
  onRetry,
  onPickBank,
  onImportInstead,
  awaitsImportAnswer,
  isStarting,
  failure,
}: StartProps & {
  bank: ConnectingBank | null;
  result: ReturnedResult;
  onRetry: () => void;
  onPickBank: () => void;
  onImportInstead?: () => void;
  awaitsImportAnswer: boolean;
}) {
  const {title, text} = returnedWords(result, bank);
  return (
    <StepPage
      kicker={KICKER}
      title={title}
      art={<BankMarkOf bank={bank} />}
      intro={
        <FailingLine failure={failure}>
          <span role='status'>{text}</span>
        </FailingLine>
      }
      foot={
        <>
          {bank ? (
            <>
              <Button busy={isStarting} busyLabel={taking('your bank')} onClick={onRetry}>
                Try again
              </Button>
              <Button variant='text' locked={isStarting} onClick={onPickBank}>
                Choose another bank
              </Button>
            </>
          ) : (
            <Button onClick={onPickBank}>Choose a bank</Button>
          )}
          {(onImportInstead || awaitsImportAnswer) && (
            <Button
              variant='text'
              locked={isStarting}
              onClick={onImportInstead}
              className={onImportInstead ? undefined : 'invisible'}
            >
              Add a statement instead
            </Button>
          )}
        </>
      }
    />
  );
}

export function BankSyncNeedsRealAccount() {
  const {title, description} = DEMO_ERROR_COPY.needs_real_account;
  return (
    <StepPage
      kicker='Connect a bank'
      title={title}
      intro={description}
      foot={<DemoSignUpButton />}
    />
  );
}

export function NoBankSync({
  onImport,
  awaitsImportAnswer,
}: {
  onImport?: () => void;
  awaitsImportAnswer: boolean;
}) {
  const offersImport = onImport || awaitsImportAnswer;
  const untilKnown = onImport ? undefined : 'invisible';
  return (
    <StepPage
      kicker='Connect a bank'
      title="Bank sync isn't available yet"
      intro={offersImport && <span className={untilKnown}>You can add statements until then.</span>}
      foot={
        offersImport && (
          <Button onClick={onImport} className={untilKnown}>
            Add a statement
          </Button>
        )
      }
    />
  );
}

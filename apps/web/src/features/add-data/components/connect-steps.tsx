import {CalendarClock, Check, LogIn, ReceiptText, RefreshCw} from 'lucide-react';

import {BrandSymbol} from '@/components/core/brand-symbol';
import {Button} from '@/components/core/button';
import {FailingLine, type FailureInPlace} from '@/components/core/gives-way';
import {StepPage, StepPoint} from '@/components/core/step-page';
import {BankConnectionLine} from '@/components/shared/bank-connection-line';
import {useGetSupportedBanks} from '@/features/banking/api/use-get-supported-banks';
import {BankMark} from '@/features/banking/components/bank-mark';

import type {ConnectingBank, ReturnedResult} from '../use-add-data';

const KICKER = 'Bank sync';
const taking = (name: string) => `Taking you to ${name}…`;

type StartProps = {isStarting: boolean; failure: FailureInPlace};

export function BankMarkOf({bank}: {bank: ConnectingBank | null}) {
  const {supportedBanks} = useGetSupportedBanks(true, {asArtwork: true});
  const listed = supportedBanks?.find(
    ({name, country}) => name === bank?.name && country === bank.country,
  );
  return (
    <BankMark
      round
      large
      name={bank?.name ?? null}
      artwork={listed && {logo: listed.logo, logoUrl: listed.logoUrl}}
    />
  );
}

export function Joined({bank}: {bank: ConnectingBank | null}) {
  return (
    <span aria-hidden className='flex items-center'>
      <BankMarkOf bank={bank} />
      <span className='relative mx-2.25 w-12.5 border-b border-dashed border-usual after:absolute after:-top-0.75 after:left-1/2 after:size-1.75 after:-translate-x-1/2 after:rounded-full after:bg-spending' />
      <BrandSymbol size='link' />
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
          <Button
            busy={isStarting}
            busyLabel={taking(bank.name)}
            failed={failed}
            onClick={onContinue}
          >
            Continue to {bank.name}
          </Button>
          <div className='w-full pt-1 text-detail'>
            <FailingLine failure={failure}>
              <BankConnectionLine />
            </FailingLine>
          </div>
        </>
      }
    >
      <StepPoint icon={<ReceiptText />} title='Wisp reads balances and transactions'>
        They become your spending, income and upcoming payments.
      </StepPoint>
      <StepPoint icon={<CalendarClock />} title='Access ends by itself'>
        Your bank sets the date, and Wisp asks you before then. You can disconnect at any time from
        Accounts.
      </StepPoint>
      <StepPoint icon={<LogIn />} title='You log in at your bank'>
        Wisp never asks for your bank password.
      </StepPoint>
    </StepPage>
  );
}

export function SyncUnavailable({onImport}: {onImport?: () => void}) {
  return (
    <StepPage
      kicker={KICKER}
      title="Automatic updates aren't available yet"
      foot={onImport && <Button onClick={onImport}>Import a statement</Button>}
    >
      <StepPoint icon={<RefreshCw />} title='What it will do'>
        A connected bank sends new transactions to Wisp by itself.
      </StepPoint>
      {onImport && (
        <StepPoint icon={<Check />} title='What you can do now'>
          Import a statement file from your bank. You get the same overview, and you can add a new
          file whenever you like.
        </StepPoint>
      )}
    </StepPage>
  );
}

export function NotConnected({
  bank,
  result,
  onRetry,
  onPickBank,
  onImportInstead,
  isStarting,
  failure,
}: StartProps & {
  bank: ConnectingBank | null;
  result: ReturnedResult;
  onRetry: () => void;
  onPickBank: () => void;
  onImportInstead?: () => void;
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
              <Button
                variant='text'
                aria-disabled={isStarting || undefined}
                onClick={isStarting ? undefined : onPickBank}
              >
                Choose another bank
              </Button>
            </>
          ) : (
            <Button onClick={onPickBank}>Choose a bank</Button>
          )}
          {onImportInstead && (
            <Button
              variant='text'
              aria-disabled={isStarting || undefined}
              onClick={isStarting ? undefined : onImportInstead}
            >
              Import a statement instead
            </Button>
          )}
        </>
      }
    />
  );
}

function returnedWords(result: ReturnedResult, bank: ConnectingBank | null) {
  const name = bank?.name ?? 'Your bank';
  switch (result) {
    case 'cancelled':
      return {
        title: `You didn't finish at ${bank?.name ?? 'your bank'}`,
        text: `You left ${bank ? `${bank.name}'s` : "your bank's"} website before approving access. Nothing was connected.`,
      };
    case 'no_accounts':
      return {
        title: `${name} didn't share any accounts`,
        text: 'Nothing was connected. Try again and choose at least one account to share.',
      };
    case 'error':
      return {
        title: `${name} didn't connect`,
        text: "Couldn't finish the connection. Nothing was connected. Try again in a moment.",
      };
  }
}

import type {BankAccount, BankAccountJoinCandidate, BankConnection} from '@wisp/contracts';
import {ArrowDown, Link2} from 'lucide-react';
import {type ReactNode, useState} from 'react';

import {FailureAlert} from '@/components/shared/failure-alert';
import {PendingLabel} from '@/components/shared/pending-label';
import {Badge} from '@/components/ui/badge';
import {Button} from '@/components/ui/button';
import {Checkbox} from '@/components/ui/checkbox';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {bankLogoKey, useBankLogos} from '@/features/banking/api/use-bank-logos';
import {ImportedFilesTile} from '@/features/banking/components/account-tiles';
import {BankLogo} from '@/features/banking/components/bank-logo';
import {accountName, formatAccountType} from '@/features/banking/utils/bank-account-name';
import {plural} from '@/features/file-import/utils/import-format';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {wasToasted} from '@/utils/api';
import {cn} from '@/utils/cn';

import {useJoinAccounts} from '../api/use-join-accounts';
import {shortDate} from '../utils/account-freshness';
import {BankLine, BankLineButton} from './bank-line';

function dayRange(from: string | null, through: string | null) {
  if (!from || !through) return null;
  return from === through ? shortDate(through) : `${shortDate(from)} to ${shortDate(through)}`;
}

/** "You may already import 2 of these accounts" under a bank's heading, until the owner answers. */
export function JoinReviewLine({count, onReview}: {count: number; onReview: () => void}) {
  return (
    <BankLine
      data-testid='join-review-line'
      icon={<Link2 aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />}
      action={<BankLineButton onClick={onReview}>Review</BankLineButton>}
    >
      <span className='text-muted-foreground'>
        You may already import {count} of these accounts
      </span>
    </BankLine>
  );
}

/**
 * Asks once which imported accounts to join into the bank's synced ones, one choice per imported account: a pair with
 * the same IBAN comes chosen, others not. Not now answers nothing; Join joins the chosen pairs and keeps the rest apart.
 */
export function JoinDialog({
  open,
  onOpenChange,
  connection,
  candidates,
  connections,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connection: BankConnection | null;
  candidates: BankAccountJoinCandidate[];
  connections: BankConnection[];
}) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      {/* Only the list scrolls: the question stays above it and the answer below, however many pairs there are. */}
      <ResponsiveDialogContent
        dismiss='cancel'
        ownScroll
        className='overflow-hidden md:w-120 md:grid-cols-1 md:grid-rows-[auto_minmax(0,1fr)_auto_auto] md:gap-0 md:p-0'
      >
        {connection && (
          <JoinStep
            key={String(open)}
            connection={connection}
            candidates={candidates}
            connections={connections}
            onClose={() => onOpenChange(false)}
          />
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

type Entry = {importedAccountId: string; candidates: BankAccountJoinCandidate[]};

const ROW = 'flex min-h-11 cursor-pointer gap-3 px-3 py-3 hover:wash-hover';

function PairsScroll({children}: {children: ReactNode}) {
  const isMobile = useIsMobile();
  // vaul tells a scroll from a swipe to close only on a native scroller.
  if (isMobile)
    return (
      <div
        data-testid='join-pairs-scroll'
        className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
      >
        {children}
      </div>
    );
  return (
    <ScrollArea
      type='auto'
      data-testid='join-pairs-scroll'
      className='[&_[data-radix-scroll-area-viewport]>div]:block!'
    >
      {children}
    </ScrollArea>
  );
}

function JoinStep({
  connection,
  candidates,
  connections,
  onClose,
}: {
  connection: BankConnection;
  candidates: BankAccountJoinCandidate[];
  connections: BankConnection[];
  onClose: () => void;
}) {
  const entries = candidates.reduce<Entry[]>((all, candidate) => {
    const entry = all.find(
      ({importedAccountId}) => importedAccountId === candidate.importedAccountId,
    );
    if (entry) entry.candidates.push(candidate);
    else all.push({importedAccountId: candidate.importedAccountId, candidates: [candidate]});
    return all;
  }, []);
  // The synced account each imported account joins; none keeps it apart. The API joins an imported account once.
  const [chosen, setChosen] = useState<Record<string, string | null>>(() =>
    Object.fromEntries(
      entries.map(({importedAccountId, candidates}) => [
        importedAccountId,
        candidates.find(({match}) => match === 'iban')?.syncedAccountId ?? null,
      ]),
    ),
  );
  const choose = (importedAccountId: string, syncedAccountId: string | null) =>
    setChosen((current) => ({...current, [importedAccountId]: syncedAccountId}));
  const [failed, setFailed] = useState(false);
  const {joinAccounts, isPending} = useJoinAccounts();
  const logos = useBankLogos(true);
  const accounts = new Map(
    connections.flatMap(({bankAccounts}) => bankAccounts.map((account) => [account.id, account])),
  );
  const joins = candidates.filter(
    ({importedAccountId, syncedAccountId}) => chosen[importedAccountId] === syncedAccountId,
  );
  const count = joins.length;

  const answer = async () => {
    if (isPending) return;
    setFailed(false);
    const pair = ({importedAccountId, syncedAccountId}: BankAccountJoinCandidate) => ({
      importedAccountId,
      syncedAccountId,
    });
    try {
      await joinAccounts({
        join: joins.map(pair),
        keepApart: candidates.filter((candidate) => !joins.includes(candidate)).map(pair),
      });
      onClose();
    } catch (error) {
      setFailed(!wasToasted(error));
    }
  };

  const importedSide = ({importedAccountId, candidates: [first]}: Entry) => {
    const account = accounts.get(importedAccountId);
    const range = dayRange(first.importedFrom, first.importedThrough);
    return (
      <AccountSide
        tile={<ImportedFilesTile />}
        name={account ? accountName(account) : 'Imported account'}
        detail={`Imported · ${plural(first.importedTransactionCount, 'transaction')}${range ? `, ${range}` : ''}`}
      />
    );
  };
  const syncedSide = (syncedAccountId: string) => {
    const account = accounts.get(syncedAccountId);
    return (
      <AccountSide
        tile={
          <BankLogo
            bank={{
              name: connection.aspspName,
              ...logos[bankLogoKey(connection.aspspName, connection.aspspCountry)],
            }}
            className='size-9 text-body-small shadow-none'
            imageClassName='p-1'
          />
        }
        name={account ? syncedName(account) : connection.aspspName}
        detail='Synced'
      />
    );
  };

  return (
    <>
      <ResponsiveDialogHeader className='shrink-0 text-start md:mb-0 md:px-6 md:pt-6 md:pb-4'>
        <ResponsiveDialogTitle>Join accounts you already import?</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {`Joining turns the two into one account. Your imported transactions stay, and new ones come from ${connection.aspspName}. For days that are in both, Wisp keeps ${connection.aspspName}'s transactions, with your categories, notes and tags.`}
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <PairsScroll>
        <ResponsiveDialogBody className='md:px-6'>
          <ul className='divide-y overflow-hidden rounded-md border' data-testid='join-pairs'>
            {entries.map((entry) => {
              const {importedAccountId, candidates: offered} = entry;
              if (offered.length === 1) {
                const [candidate] = offered;
                const checked = chosen[importedAccountId] === candidate.syncedAccountId;
                return (
                  <li key={importedAccountId}>
                    <label
                      className={cn(ROW, checked && 'wash-selection hover:wash-selection-hover')}
                    >
                      <Checkbox
                        className='mt-2.5'
                        checked={checked}
                        disabled={isPending}
                        onCheckedChange={(value) =>
                          choose(importedAccountId, value ? candidate.syncedAccountId : null)
                        }
                      />
                      <span className='grid min-w-0 flex-1 justify-items-start gap-1'>
                        {importedSide(entry)}
                        <JoinArrow />
                        {syncedSide(candidate.syncedAccountId)}
                        <Badge variant='secondary' size='sm' className='mt-1 font-normal'>
                          {candidate.match === 'iban' ? 'Same IBAN' : 'Same bank and currency'}
                        </Badge>
                      </span>
                    </label>
                  </li>
                );
              }
              const name = accounts.get(importedAccountId);
              const options: {value: string | null; label: ReactNode}[] = [
                ...offered.map(({syncedAccountId}) => ({
                  value: syncedAccountId,
                  label: syncedSide(syncedAccountId),
                })),
                {value: null, label: <span className='self-center text-body'>Keep apart</span>},
              ];
              return (
                <li key={importedAccountId} className='grid gap-2 py-3'>
                  <div className='px-3'>{importedSide(entry)}</div>
                  <fieldset disabled={isPending} className='grid min-w-0'>
                    <legend className='sr-only'>
                      Join {name ? accountName(name) : 'the imported account'} into
                    </legend>
                    <p aria-hidden='true' className='px-3 text-label text-muted-foreground'>
                      Join into
                    </p>
                    {options.map(({value, label}) => {
                      const checked = chosen[importedAccountId] === value;
                      return (
                        <label
                          key={value ?? 'apart'}
                          className={cn(
                            ROW,
                            'py-2 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring',
                            checked && 'wash-selection hover:wash-selection-hover',
                          )}
                        >
                          <input
                            type='radio'
                            name={`join-${importedAccountId}`}
                            checked={checked}
                            onChange={() => choose(importedAccountId, value)}
                            className='sr-only'
                          />
                          <span
                            aria-hidden='true'
                            className={cn(
                              'grid size-4 shrink-0 place-items-center self-center rounded-full border border-muted-foreground',
                              checked && 'border-primary',
                            )}
                          >
                            {checked && <span className='size-2 rounded-full bg-primary' />}
                          </span>
                          {label}
                        </label>
                      );
                    })}
                  </fieldset>
                </li>
              );
            })}
          </ul>
        </ResponsiveDialogBody>
      </PairsScroll>
      <ResponsiveDialogBody className='grid shrink-0 grid-cols-1 gap-3 pt-3 md:px-6 md:pt-4'>
        <p className='text-body-small text-muted-foreground'>
          Joining can&apos;t be undone. Accounts you leave unticked stay apart, and Wisp won&apos;t
          ask about them again.
        </p>
        {failed && (
          <FailureAlert>Couldn&apos;t join the accounts. Try again in a moment.</FailureAlert>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter className='shrink-0 gap-2 md:px-6 md:pt-4 md:pb-6'>
        <Button disabled={isPending} onClick={() => void answer()} className='md:order-2'>
          {isPending && <PendingLabel>{count === 0 ? 'Saving…' : 'Joining…'}</PendingLabel>}
          {!isPending && (count === 0 ? 'Keep all apart' : `Join ${plural(count, 'account')}`)}
        </Button>
        <Button variant='ghost' type='button' onClick={onClose} className='md:order-1'>
          Not now
        </Button>
      </ResponsiveDialogFooter>
    </>
  );
}

/**
 * A bank often names every account for its holder, so the synced side goes by its type and last digits, as
 * "Current account ••4300"; by its name only when the bank gives no type.
 */
function syncedName(account: BankAccount) {
  const type = formatAccountType(account.cashAccountType);
  if (!type) return accountName(account);
  const digits = account.maskedIdentifier?.replace(/[^0-9A-Za-z]/g, '').slice(-4);
  return digits ? `${type} ••${digits}` : type;
}

function AccountSide({tile, name, detail}: {tile: ReactNode; name: string; detail: string}) {
  return (
    <span className='flex min-w-0 items-center gap-3'>
      {tile}
      <span className='min-w-0'>
        <span className='block text-body font-medium wrap-anywhere'>{name}</span>
        <span className='block text-body-small wrap-anywhere text-muted-foreground'>{detail}</span>
      </span>
    </span>
  );
}

/** Centred under the 36px tile above it. */
function JoinArrow() {
  return <ArrowDown aria-hidden='true' className='ml-2.5 size-4 text-muted-foreground' />;
}

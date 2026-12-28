import type {BankImportDoubtfulRow} from '@wisp/contracts';
import {Info} from 'lucide-react';
import {useId, useState} from 'react';

import {Button} from '@/components/core/button';
import {ChoiceRows} from '@/components/core/choice-rows';
import {Figure, FigureRoom, MoneyWords} from '@/components/core/figure';
import {StepHint} from '@/components/core/step-page';
import {formatBankTransactionCompactDate} from '@/features/banking/utils/formatters';
import {withoutIbans} from '@/utils/account-numbers';
import {cn} from '@/utils/cn';
import {formatCount} from '@/utils/count';

import {
  type DuplicateAnswer,
  amountOf,
  dayGap,
  fileRowDate,
  fileRowName,
  matchDate,
  matchName,
} from '../utils/duplicate-answers';
import {ImportFrame} from './import-frame';

function matchesTitle({candidates, importedTransactionId}: BankImportDoubtfulRow) {
  if (candidates.length > 0)
    return importedTransactionId ? 'Your bank also sent' : 'Already in Wisp';
  return importedTransactionId
    ? 'Nothing from your bank matches it now'
    : 'Nothing already in Wisp matches it now';
}

function separateLabel({candidates, importedTransactionId}: BankImportDoubtfulRow) {
  if (candidates.length > 0) return "No, it's another one";
  return importedTransactionId ? 'Keep it' : 'Add separately';
}

function Payment({
  name,
  amount,
  details,
}: {
  name: string;
  amount: string;
  details: readonly (string | false | null)[];
}) {
  return (
    <div className='text-ink'>
      <p className='text-nav-title wrap-anywhere'>{name}</p>
      <FigureRoom longest={{text: amount}} className='mt-1'>
        <Figure size='step-count' longest={{text: amount}}>
          {amount}
        </Figure>
      </FigureRoom>
      <p className='mt-1 text-copy wrap-anywhere text-ink-quiet'>
        {details.filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}

export function DuplicateQuestion({
  row,
  answer,
  at,
  total,
  canSkip,
  onAnswer,
  onPrevious,
  onLater,
}: {
  row: BankImportDoubtfulRow;
  answer: DuplicateAnswer | undefined;
  at: number;
  total: number;
  canSkip: boolean;
  onAnswer: (answer: DuplicateAnswer) => void;
  onPrevious: () => void;
  onLater: () => void;
}) {
  const {row: fileRow, candidates} = row;
  const matchesId = useId();
  const only = candidates.length === 1 ? candidates[0] : undefined;
  const isInWisp = row.importedTransactionId !== null;
  const name = fileRowName(fileRow);
  const otherParty = withoutIbans(fileRow.counterpartyName ?? '');
  const date = fileRowDate(fileRow);
  const [choice, setChoice] = useState<{rowId: string; matchId: string}>();
  const chosen = choice?.rowId === row.id ? choice.matchId : answer?.transactionId;
  const picked = only?.id ?? chosen ?? null;
  const separate = (
    <Button
      variant={candidates.length > 0 ? 'field' : 'primary'}
      onClick={() => onAnswer({decision: 'new'})}
    >
      {separateLabel(row)}
    </Button>
  );
  return (
    <ImportFrame
      title='Is this the same transaction?'
      side={
        <div className='border-y border-rule py-4.5 font-text'>
          <h2 className='text-detail text-ink-quiet'>
            {isInWisp ? 'In the file, already in Wisp' : 'In the file'}
          </h2>
          <div className='mt-2'>
            <Payment
              name={name}
              amount={amountOf(fileRow)}
              details={[formatBankTransactionCompactDate(date), otherParty !== name && otherParty]}
            />
          </div>
        </div>
      }
      body={
        <div className='wide:min-h-question'>
          <div className='flex items-baseline justify-between gap-4 pb-2.5'>
            <h2
              id={matchesId}
              className={cn(
                'min-w-0',
                candidates.length > 0 ? 'text-detail text-ink-quiet' : 'text-nav-title text-ink',
              )}
            >
              {matchesTitle(row)}
            </h2>
            <span className='shrink-0 text-detail text-ink-quiet tabular-nums'>
              {formatCount(at)} of {formatCount(total)}
            </span>
          </div>
          {only && (
            <div
              role='group'
              aria-labelledby={matchesId}
              className='border-y border-rule py-4.5 font-text'
            >
              <Payment
                name={matchName(only)}
                amount={amountOf(only)}
                details={[
                  formatBankTransactionCompactDate(matchDate(only)),
                  dayGap(matchDate(only), date),
                ]}
              />
            </div>
          )}
          {candidates.length > 1 && (
            <ChoiceRows
              label={`Which transaction is ${name}?`}
              value={picked}
              onValueChange={(matchId) => setChoice({rowId: row.id, matchId})}
              rows={candidates.map((candidate) => {
                const day = matchDate(candidate);
                return {
                  value: candidate.id,
                  title: matchName(candidate),
                  detail: (
                    <MoneyWords size='detail'>
                      {[
                        amountOf(candidate),
                        formatBankTransactionCompactDate(day),
                        dayGap(day, date),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </MoneyWords>
                  ),
                };
              })}
            />
          )}
          {candidates.length > 1 && (
            <p className='pt-2 text-detail text-ink-quiet'>Choose the one it matches.</p>
          )}
          {(isInWisp || canSkip) && (
            <div className='pt-3.5'>
              <StepHint icon={<Info aria-hidden />}>
                {isInWisp
                  ? "It's in Wisp twice, from the file and from your bank. Until you answer, both count in your totals."
                  : "Your bank has usually sent these already, so you can skip any you're unsure of."}
              </StepHint>
            </div>
          )}
        </div>
      }
      foot={
        <>
          <div className='grid w-full grid-cols-[repeat(auto-fit,minmax(var(--container-answer),1fr))] gap-2.5'>
            {candidates.length > 0 && (
              <Button
                disabled={picked === null}
                onClick={() => onAnswer({decision: 'duplicate', transactionId: picked!})}
              >
                Yes, the same
              </Button>
            )}
            {separate}
          </div>
          <div className='flex w-full items-center justify-between gap-4'>
            <Button variant='text' disabled={at === 1} onClick={onPrevious}>
              Previous
            </Button>
            <Button variant='text' onClick={onLater}>
              Check later
            </Button>
          </div>
          <p className='w-full text-center text-detail text-balance text-ink-quiet'>
            Nothing is saved until the end.
          </p>
        </>
      }
    />
  );
}

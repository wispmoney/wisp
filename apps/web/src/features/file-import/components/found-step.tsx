import {Info} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {CountStrip} from '@/components/core/count-strip';
import {FailingLine} from '@/components/core/gives-way';
import {StepHint} from '@/components/core/step-page';
import {accountName} from '@/features/banking/utils/bank-account-name';
import {bringIntoView} from '@/utils/bring-into-view';
import {cn} from '@/utils/cn';

import {formatCount, formatDateRange, plural} from '../utils/import-format';
import {pickedBank} from '../utils/picked-bank';
import {countsIn, hasNothingNew, totalIn} from '../utils/preview-counts';
import {type ShownFailure, failureMark, problemWords} from '../utils/refusal-copy';
import {ChosenFiles, FileWords} from './file-words';
import {FoundAccounts} from './found-accounts';
import {ImportBankMark} from './import-bank-mark';
import {ImportFrame} from './import-frame';
import {FOUND_TITLE, type ImportStep} from './use-file-import';

const TRUST = 'No transactions are saved until you import.';

function useLastFailure(failure: ShownFailure | undefined, names: readonly string[]) {
  const [last, setLast] = useState(failure);
  if (failure && failure !== last) setLast(failure);
  if (!last) return null;
  const {title, text, code} = problemWords(last, names, 'names');
  return {text: `${title}. ${text}`, mark: failureMark(last, code)};
}

export function FoundStep({
  step,
  isImporting,
  onNames,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'found'}>;
  isImporting: boolean;
  onNames: (names: readonly string[]) => void;
  onImport: (names: readonly string[]) => void;
}) {
  const {preview, files, failure} = step;
  const names = step.names ?? preview.accounts.map((account) => accountName(account));
  const counts = countsIn(preview);
  const range = formatDateRange(preview.dateFrom, preview.dateTo);
  const fails = failure !== undefined && !isImporting;
  const last = useLastFailure(
    failure,
    files.map(({name}) => name),
  );
  const reason = useRef<HTMLDivElement>(null);
  const opensFailed = useRef(fails);
  useEffect(() => {
    if (opensFailed.current) bringIntoView(reason.current!);
  }, []);
  const importWords = () => {
    if (failure) return 'Try again';
    if (preview.rowsAdded > 0) return `Import ${plural(preview.rowsAdded, 'transaction')}`;
    return files.length === 1 ? 'Import this file' : 'Import these files';
  };
  return (
    <ImportFrame
      title={FOUND_TITLE}
      art={<ImportBankMark large bank={pickedBank(step.bankId)} />}
      description={
        <FileWords files={files}>
          {[counts.length < 2 && plural(totalIn(preview), 'transaction'), range]
            .filter(Boolean)
            .join(' · ')}
        </FileWords>
      }
      side={counts.length > 1 && <CountStrip counts={counts} />}
      body={
        <>
          {hasNothingNew(preview) && (
            <StepHint icon={<Info aria-hidden />}>
              Everything in {files.length === 1 ? 'this file' : 'these files'} is already in Wisp.
              Importing only updates the day your statements run to.
            </StepHint>
          )}
          <FoundAccounts
            accounts={preview.accounts}
            names={names}
            busy={isImporting}
            onName={(index, name) =>
              onNames(names.map((value, at) => (at === index ? name : value)))
            }
          />
          {preview.rowsDoubtful > 0 && (
            <StepHint icon={<Info aria-hidden />}>
              {formatCount(preview.rowsDoubtful)} may already be in Wisp. You compare{' '}
              {preview.rowsDoubtful === 1 ? 'it' : 'them'} after importing.
            </StepHint>
          )}
          {preview.rowsNotInBank > 0 && (
            <StepHint icon={<Info aria-hidden />}>
              {formatCount(preview.rowsNotInBank)}{' '}
              {preview.rowsNotInBank === 1 ? "isn't" : "aren't"} in your bank&apos;s own records.
              You can add {preview.rowsNotInBank === 1 ? 'it' : 'them'} after importing.
            </StepHint>
          )}
          <ChosenFiles files={files} />
        </>
      }
      foot={
        <>
          <Button
            busy={isImporting}
            busyLabel='Importing…'
            failed={failure !== undefined}
            onClick={() => onImport(names)}
          >
            {importWords()}
          </Button>
          <div
            ref={reason}
            className='w-full pt-1 text-center font-text text-detail text-balance text-ink-quiet'
          >
            <FailingLine
              failure={{
                text: fails ? last?.text : undefined,
                room: last ? [TRUST, last.text] : [TRUST],
              }}
            >
              {TRUST}
            </FailingLine>
            {last?.mark && (
              <span className={cn('block tabular-nums', !fails && 'invisible')}>{last.mark}</span>
            )}
          </div>
        </>
      }
    />
  );
}

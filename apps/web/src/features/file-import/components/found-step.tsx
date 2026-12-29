import {Info} from 'lucide-react';
import {useEffect, useRef} from 'react';

import {CountStrip} from '@/components/core/count-strip';
import {StepAction} from '@/components/core/step-form';
import {StepHint} from '@/components/core/step-page';
import {bringIntoView} from '@/utils/bring-into-view';
import {formatCount} from '@/utils/count';
import {countLabel} from '@/utils/count-label';

import {namesIn} from '../utils/found-accounts';
import {fileRowsTitle, formatDateRange} from '../utils/import-format';
import {FOUND_TITLE, type ImportStep, type LeftList} from '../utils/import-step';
import {pickedBank} from '../utils/picked-bank';
import {countsIn, hasNothingNew, totalIn} from '../utils/preview-counts';
import {LOST_IMPORTS, type ShownFailure, problemWords} from '../utils/refusal-copy';
import {ChosenFiles, FileWords} from './file-words';
import {FoundAccounts} from './found-accounts';
import {ImportBankMark} from './import-bank-mark';
import {ImportButton} from './import-button';
import {ImportFrame} from './import-frame';
import {RowsWay} from './rows-page';

export function FoundStep({
  step,
  isImporting,
  leftList,
  onNames,
  onRows,
  onImport,
}: {
  step: Extract<ImportStep, {kind: 'found'}>;
  isImporting: boolean;
  leftList: LeftList | null;
  onNames: (names: readonly string[]) => void;
  onRows: () => void;
  onImport: (names: readonly string[]) => void;
}) {
  const {preview, files, failure} = step;
  const names = namesIn(step);
  const counts = countsIn(preview);
  const range = formatDateRange(preview.dateFrom, preview.dateTo);
  const saidOf = (one: ShownFailure) => {
    const {title, text} = problemWords(
      one,
      files.map(({name}) => name),
      'names',
    );
    return `${title}. ${text}`;
  };
  const said = failure && !isImporting && saidOf(failure);
  const action = useRef<HTMLDivElement>(null);
  const opensFailed = useRef(Boolean(said));
  useEffect(() => {
    if (opensFailed.current) bringIntoView(action.current!);
  }, []);
  return (
    <ImportFrame
      setupStep={3}
      title={FOUND_TITLE}
      art={<ImportBankMark size='way' bank={pickedBank(step.bankId)} />}
      description={
        <FileWords files={files}>
          {[counts.length < 2 && countLabel(totalIn(preview), 'transaction'), range]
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
              {preview.rowsNotInBank === 1 ? "wasn't" : "weren't"} sent by your bank. You can add{' '}
              {preview.rowsNotInBank === 1 ? 'it' : 'them'} after importing.
            </StepHint>
          )}
          <RowsWay
            look='way'
            title={fileRowsTitle(files)}
            wasLeft={leftList === 'rows'}
            onOpen={onRows}
          />
          <ChosenFiles files={files} />
        </>
      }
      foot={
        <div ref={action} className='w-full'>
          <StepAction
            message={said ? {kind: 'failure', text: said} : null}
            room={LOST_IMPORTS.map(saidOf)}
          >
            <ImportButton step={step} isImporting={isImporting} onImport={() => onImport(names)} />
          </StepAction>
        </div>
      }
    />
  );
}

import {FileUp, History, Landmark} from 'lucide-react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Mark} from '@/components/core/mark';
import {Row} from '@/components/core/row';
import {WayBone} from '@/components/core/row-bones';
import {StepPage} from '@/components/core/step-page';
import {BankMark} from '@/features/banking/components/bank-mark';
import {ImportBankMark} from '@/features/file-import/components/import-bank-mark';
import type {ImportStep} from '@/features/file-import/components/use-file-import';
import {pickedBank} from '@/features/file-import/utils/picked-bank';
import type {Failure} from '@/hooks/use-held-failure';
import type {Opener} from '@/hooks/use-return-focus';

import {READ_ONLY, SETUP_TITLE, continueWithFile} from '../utils/first-setup-copy';
import {leftImport} from '../utils/left-import';

type StartPageProps = {
  importStep: ImportStep;
  importState: 'on' | 'off' | 'waiting' | 'unknown';
  importFailure?: Failure;
  hasImports: boolean;
  isInSetup: boolean;
  statementBankId: string | null;
  leftBank: string | null;
  onContinue: () => void;
  onBankFile: (bankId: string) => void;
  onResume: () => void;
  onConnect: (event: Opener) => void;
  onImport: () => void;
  onHistory: () => void;
};

const wayMark = (icon: React.ReactNode) => (
  <Mark size='way' tone='var(--color-action)' icon={icon} />
);

const ADD_STATEMENT = {title: 'Add a statement', detail: 'Use a file from your bank'};

export function StartPage({
  importStep,
  importState,
  importFailure,
  hasImports,
  isInSetup,
  statementBankId,
  leftBank,
  onContinue,
  onBankFile,
  onResume,
  onConnect,
  onImport,
  onHistory,
}: StartPageProps) {
  const left = leftImport(importStep);
  const bankFile =
    !left && importState !== 'off' && statementBankId ? continueWithFile(statementBankId) : null;
  return (
    <StepPage ribbon='sweep' isRibbonTall={isInSetup} title={isInSetup ? SETUP_TITLE : 'Add data'}>
      <div>
        {left && (
          <Row
            look='way'
            leading={wayMark(<FileUp />)}
            title={`Continue: ${left.files}`}
            detail={<span role='status'>{left.state}</span>}
            onClick={onContinue}
          />
        )}
        {bankFile && statementBankId && (
          <Row
            look='way'
            leading={<ImportBankMark size='way' bank={pickedBank(statementBankId)} />}
            title={bankFile.title}
            detail={bankFile.detail}
            disabled={importState !== 'on'}
            onClick={() => onBankFile(statementBankId)}
          />
        )}
        {leftBank && (
          <Row
            look='way'
            leading={<BankMark size='way' name={leftBank} />}
            title={`Resume ${leftBank}`}
            detail='Finish connecting'
            onClick={onResume}
          />
        )}
        <Row
          look='way'
          leading={wayMark(<Landmark />)}
          title='Connect a bank'
          detail={
            isInSetup ? (
              <>
                New transactions arrive by themselves
                <span className='mt-0.75 block'>{READ_ONLY}</span>
              </>
            ) : (
              'New transactions arrive by themselves'
            )
          }
          onClick={onConnect}
        />
        {importState === 'on' && (
          <Row look='way' leading={wayMark(<FileUp />)} {...ADD_STATEMENT} onClick={onImport} />
        )}
        {importState === 'waiting' && <WayBone {...ADD_STATEMENT} />}
        {importState === 'unknown' && importFailure && (
          <FailedLoad size='line' title="Couldn't load your imports" failure={importFailure} />
        )}
      </div>
      {hasImports && (
        <div className='mt-2 flex'>
          <Button variant='text' icon={<History aria-hidden />} onClick={onHistory}>
            Import history
          </Button>
        </div>
      )}
    </StepPage>
  );
}

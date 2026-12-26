import {FileUp, History, Landmark} from 'lucide-react';

import {Button} from '@/components/core/button';
import {Mark} from '@/components/core/mark';
import {Ribbon} from '@/components/core/ribbon';
import {Row} from '@/components/core/row';
import {WayBone} from '@/components/core/row-bones';
import {StepPage} from '@/components/core/step-page';
import {BankMark} from '@/features/banking/components/bank-mark';
import type {ImportStep} from '@/features/file-import/components/use-file-import';

import {leftImport} from '../utils/left-import';

type StartPageProps = {
  importStep: ImportStep;
  importState: 'on' | 'off' | 'waiting';
  hasImports: boolean;
  leftBank: string | null;
  onContinue: () => void;
  onResume: () => void;
  onConnect: () => void;
  onImport: () => void;
  onHistory: () => void;
};

const wayMark = (icon: React.ReactNode) => (
  <Mark size='way' tone='var(--color-action)' icon={icon} />
);

export function StartPage({
  importStep,
  importState,
  hasImports,
  leftBank,
  onContinue,
  onResume,
  onConnect,
  onImport,
  onHistory,
}: StartPageProps) {
  const left = leftImport(importStep);
  return (
    <StepPage opens art={<Ribbon look='weave' />} title='Add data'>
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
        {leftBank && (
          <Row
            look='way'
            leading={<BankMark round large name={leftBank} />}
            title={`Resume ${leftBank}`}
            detail='Finish connecting'
            onClick={onResume}
          />
        )}
        <Row
          look='way'
          leading={wayMark(<Landmark />)}
          title='Connect a bank'
          detail='Automatic updates'
          onClick={onConnect}
        />
        {importState === 'on' && (
          <Row
            look='way'
            leading={wayMark(<FileUp />)}
            title='Import statements'
            detail='Upload a file from your bank'
            onClick={onImport}
          />
        )}
        {importState === 'waiting' && <WayBone />}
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

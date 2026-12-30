import {type Bank, bankShortName} from '@wisp/contracts';
import {ExternalLink} from 'lucide-react';
import type {ReactNode} from 'react';

import {ACTION_LINK} from '@/components/core/action-link';
import {FactsList} from '@/components/core/facts-list';
import {Fold} from '@/components/core/fold';
import {NumberedSteps} from '@/components/core/numbered-steps';
import {useWide} from '@/components/core/use-wide';

import {useOwnBanksOnArrival} from '../api/use-own-banks';
import {exportWays} from '../utils/export-ways';
import {UNTESTED_NOTE} from '../utils/picked-bank';
import {SupportedFiles, type SupportedFilesFold} from './supported-files';

export function ExportSteps({
  bank,
  fold,
  computerLink,
}: {
  bank: Bank | null;
  fold: SupportedFilesFold;
  computerLink?: ReactNode;
}) {
  const wide = useWide();
  const own = useOwnBanksOnArrival();
  const {first, other} = exportWays(bank, !wide);
  const name = bank ? bankShortName(bank) : 'your bank';
  const title = `How to get the file from ${name}`;
  const steps = <NumberedSteps label={title} steps={first.steps} />;
  const hasImported = own.some(({bank: {id}}) => id === bank?.id);
  const address = bank?.exportSteps.address;
  const website = address && (
    <div className='flex pb-1'>
      <a className={ACTION_LINK} href={address} target='_blank' rel='noreferrer'>
        Open {name}&apos;s website
        <ExternalLink aria-hidden className='size-4 icon-stroke' />
      </a>
    </div>
  );
  return (
    <>
      {hasImported ? <Fold title={title}>{steps}</Fold> : steps}
      {first.place !== 'app' && website}
      {other && (
        <Fold
          title={other.place === 'app' ? `In the ${name} app instead` : 'On a computer instead'}
        >
          <NumberedSteps
            label={other.place === 'app' ? 'In the app' : 'On a computer'}
            steps={other.steps}
          />
          {other.place !== 'app' && website}
        </Fold>
      )}
      {computerLink}
      <FileHints
        file={bank?.exportSteps.file}
        isUntested={bank?.status === 'unverified'}
        fold={fold}
      />
    </>
  );
}

export function FileHints({
  file,
  isUntested = false,
  fold,
}: {
  file?: string;
  isUntested?: boolean;
  fold: SupportedFilesFold;
}) {
  return (
    <>
      {file && (
        <div className='border-t border-rule pt-3'>
          <FactsList facts={[['File to choose', file]]} />
        </div>
      )}
      {isUntested && (
        <p className='pb-3.5 font-text text-detail text-pretty text-ink-quiet'>{UNTESTED_NOTE}</p>
      )}
      <SupportedFiles fold={fold} />
    </>
  );
}

import {type Bank, bankShortName} from '@wisp/contracts';
import {ExternalLink, Info} from 'lucide-react';
import type {ReactNode} from 'react';

import {ACTION_LINK} from '@/components/core/action-link';
import {FactsList} from '@/components/core/facts-list';
import {Fold} from '@/components/core/fold';
import {NumberedSteps} from '@/components/core/numbered-steps';
import {StepHint} from '@/components/core/step-page';
import {useWide} from '@/components/core/use-wide';

import {useOwnBanksOnArrival} from '../api/use-own-banks';
import {exportWays, isOnlyOnWebsite, mayBeCsv} from '../utils/export-ways';
import {UNTESTED_NOTE} from '../utils/picked-bank';
import {useCanDropFiles} from './drop-files';
import {SupportedFiles, type SupportedFilesFold} from './supported-files';

const ONLY_ON_WEBSITE =
  "You download the file from your bank's website, which is easiest on a computer.";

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
        isOnWebsiteOnly={isOnlyOnWebsite(bank)}
        isUntested={bank?.status === 'unverified'}
        fold={fold}
      />
    </>
  );
}

export function FileHints({
  file,
  isOnWebsiteOnly = false,
  isUntested = false,
  fold,
}: {
  file?: string;
  isOnWebsiteOnly?: boolean;
  isUntested?: boolean;
  fold: SupportedFilesFold;
}) {
  const canDrop = useCanDropFiles();
  return (
    <>
      {file && (
        <div className='border-t border-rule pt-3'>
          <FactsList facts={[['File to choose', file]]} />
        </div>
      )}
      {!canDrop && isOnWebsiteOnly && (
        <StepHint icon={<Info aria-hidden />}>{ONLY_ON_WEBSITE}</StepHint>
      )}
      {mayBeCsv(file) && (
        <StepHint icon={<Info aria-hidden />}>
          If you open the file in Excel, don&apos;t save it. Excel can change the dates.
        </StepHint>
      )}
      {isUntested && (
        <p className='pb-3.5 font-text text-detail text-balance text-ink-quiet'>{UNTESTED_NOTE}</p>
      )}
      <SupportedFiles fold={fold} />
    </>
  );
}

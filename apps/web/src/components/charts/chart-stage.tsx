import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

type ChartStageProps = {
  loading: ReactNode;
  loadingLabel: string;
  instead?: ReactNode;
  children?: ReactNode;
};

export function ChartStage({loading, loadingLabel, instead, children}: ChartStageProps) {
  return (
    // Safari: scrolls the page on by the height of what is swapped here, though the room stays the same.
    <div className='@container font-text [overflow-anchor:none]'>
      {children && !instead ? (
        children
      ) : (
        <div className='grid *:col-start-1 *:row-start-1'>
          <div aria-hidden={!instead} className={cn(instead && 'invisible')}>
            {loading}
          </div>
          {instead ?? (
            <p role='status' className='sr-only'>
              {loadingLabel}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

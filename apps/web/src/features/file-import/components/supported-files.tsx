import {type BankImportLayout, bankImportRefusalCopy} from '@wisp/contracts';
import {type RefObject, useRef, useState} from 'react';

import {Button} from '@/components/core/button';
import {FailedLoad} from '@/components/core/failed-load';
import {Fold} from '@/components/core/fold';
import {FailingLine} from '@/components/core/gives-way';
import {ShowRest} from '@/components/shared/show-rest';
import {useFailureInPlace} from '@/hooks/use-failure-report';
import {useHeldFailure} from '@/hooks/use-held-failure';
import {canTakeFocusBack} from '@/utils/is-shown';

import {useBankImportLayouts, useRemoveLayout} from '../api/use-layout-proposals';
import {formatImportedDay} from '../utils/import-format';
import {STANDARD_FORMATS, SUPPORTED_FILES} from '../utils/supported-files';

const LAYOUTS_SHOWN = 3;
const NO_PDF = bankImportRefusalCopy({code: 'pdf_not_supported', file: null}).title;

export type SupportedFilesFold = {
  shown: boolean;
  onShownChange: (shown: boolean) => void;
};

export function SupportedFiles({fold}: {fold: SupportedFilesFold}) {
  const query = useBankImportLayouts(true);
  const failure = useHeldFailure(query);
  const {data: layouts = []} = query;
  const words = useRef<HTMLDivElement>(null);
  return (
    <Fold title={SUPPORTED_FILES} {...fold}>
      <div
        ref={words}
        tabIndex={-1}
        className='grid grid-cols-1 gap-2 pt-1 pb-4 font-text text-copy text-pretty text-ink-soft outline-none'
      >
        <p>{STANDARD_FORMATS.join(', ')}, and CSV or Excel files from most banks.</p>
        <p>Several files or a zip at once work too. {NO_PDF}.</p>
        <p>If you open the file in Excel, don&apos;t save it. Excel can change the dates.</p>
        {failure && (
          <FailedLoad
            size='line'
            title="Couldn't load the file types you added"
            failure={failure}
          />
        )}
        {layouts.length > 0 && <YourLayouts layouts={layouts} emptied={words} />}
      </div>
    </Fold>
  );
}

export function YourLayouts({
  layouts,
  emptied,
}: {
  layouts: readonly BankImportLayout[];
  emptied: RefObject<HTMLElement | null>;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? layouts : layouts.slice(0, LAYOUTS_SHOWN);
  const neighbourOf = (index: number) => {
    const buttons = list.current!.querySelectorAll('button');
    const neighbour = buttons[index + 1] ?? buttons[index - 1];
    return () => (canTakeFocusBack(neighbour) ? neighbour : emptied.current)?.focus();
  };
  return (
    <section aria-labelledby='your-layouts'>
      <h2 id='your-layouts' className='pt-2 text-detail text-ink-quiet'>
        Added by you
      </h2>
      <ul ref={list} aria-labelledby='your-layouts' className='divide-y divide-rule'>
        {shown.map((layout, index) => (
          <LayoutRow key={layout.id} layout={layout} focusNext={() => neighbourOf(index)} />
        ))}
      </ul>
      <ShowRest count={layouts.length - shown.length} list={list} onShow={() => setIsWhole(true)} />
    </section>
  );
}

function addedDay(createdAt: string) {
  const day = formatImportedDay(createdAt);
  return day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day;
}

function LayoutRow({layout, focusNext}: {layout: BankImportLayout; focusNext: () => () => void}) {
  const {bankName} = layout;
  const {removeLayout} = useRemoveLayout();
  const [isRemoving, setIsRemoving] = useState(false);
  const failure = useFailureInPlace(`Couldn't remove ${bankName}. Try again.`);
  const remove = async () => {
    const reportFailure = failure.attempt();
    const moveFocus = focusNext();
    setIsRemoving(true);
    try {
      await removeLayout(layout.id);
      moveFocus();
    } catch (error) {
      setIsRemoving(false);
      reportFailure(error);
    }
  };
  return (
    <li className='flex items-center justify-between gap-3 py-1.5'>
      <span className='min-w-0'>
        <span className='block truncate text-ink'>{bankName}</span>
        <span className='block text-detail text-ink-quiet'>
          <FailingLine failure={failure.inPlace}>Added {addedDay(layout.createdAt)}</FailingLine>
        </span>
      </span>
      <Button
        variant='text'
        bleeds='end'
        aria-label={isRemoving ? undefined : `Remove ${bankName}`}
        busy={isRemoving}
        busyLabel='Removing…'
        className='shrink-0'
        onClick={() => void remove()}
      >
        Remove
      </Button>
    </li>
  );
}

import {Switch as BaseSwitch} from '@base-ui/react/switch';
import {type ReactNode, useId, useState} from 'react';

import {cn} from '@/utils/cn';
import {withoutText} from '@/utils/save-failure';

import {BONE} from './bone-look';
import {type FailureInPlace, FailureWords, GivesWay} from './gives-way';
import {HoldRoom} from './hold-room';
import {LineBone} from './line-bone';

type SwitchProps = {[data: `data-${string}`]: string | undefined} & {
  label: ReactNode;
  mark?: ReactNode;
  action?: ReactNode;
  failure?: FailureInPlace;
  holdsFailureRoom?: boolean;
  lineRoom?: string;
} & ({detail: string; waitsFor?: string} | {detail?: undefined; waitsFor: string}) &
  (
    | {
        loading: true;
        still?: boolean;
        checked?: undefined;
        onCheckedChange?: undefined;
        disabled?: undefined;
        saving?: undefined;
        whyOff?: undefined;
      }
    | {
        loading?: false;
        still?: undefined;
        checked: boolean;
        onCheckedChange: (checked: boolean) => void;
        disabled?: boolean;
        saving?: boolean;
        whyOff?: string;
      }
  );

const ROW =
  'grid w-full grid-rows-[auto_var(--spacing-switch-line)_auto] gap-x-2.5 text-left font-text text-ink [&_svg]:icon-stroke';
const COLUMNS = {
  marked: 'grid-cols-[auto_minmax(0,1fr)_auto]',
  plain: 'grid-cols-[minmax(0,1fr)_auto]',
};
const WORDS = '-col-start-3 wrap-anywhere';
const BESIDE = 'row-start-1 row-end-3 self-center';
const TRACK = cn('-col-start-2 h-switch-height w-switch-width rounded-full', BESIDE);

const LINE = 'row-start-2 row-end-4 pt-0.75 text-detail text-pretty text-ink-quiet';

const Words = ({words}: {words: string}) => (
  <span data-words={words} className='after:content-[attr(data-words)]' />
);

export const SwitchRoom = ({label, detail}: {label: string; detail: string}) => (
  <div className={cn(ROW, COLUMNS.plain, 'py-3.5')}>
    <span className={cn(WORDS, 'row-start-1 text-row text-balance')}>
      <Words words={label} />
    </span>
    <span className={cn(WORDS, LINE)}>
      <Words words={detail} />
    </span>
    <span className={TRACK} />
  </div>
);

const DIMMED_WHILE_OFF = 'group-disabled/switch:opacity-50 group-aria-disabled/switch:opacity-50';

const SAVING = 'Saving…';

const NOT_LOADED = Symbol('not loaded');

function useChanged(detail: string | undefined, loading: boolean) {
  const shown = loading ? NOT_LOADED : detail;
  const [last, setLast] = useState(shown);
  const [changed, setChanged] = useState<string>();
  if (shown !== last) {
    setLast(shown);
    if (last !== NOT_LOADED && shown !== NOT_LOADED) setChanged(shown);
  }
  return changed;
}

export function Switch({
  label,
  detail,
  waitsFor,
  mark,
  action,
  failure,
  holdsFailureRoom = false,
  loading = false,
  still = false,
  checked,
  onCheckedChange,
  disabled,
  saving = false,
  whyOff,
  lineRoom,
  ...data
}: SwitchProps) {
  const id = useId();
  const labelId = useId();
  const detailId = useId();
  const failed = saving || whyOff !== undefined ? undefined : failure?.text;
  const changed = useChanged(detail, loading);
  const loadingLine = waitsFor && (
    <>
      <span className='sr-only'>{waitsFor}</span>
      <span className='block w-0 min-w-full'>
        <LineBone className='h-[1lh] w-40' />
      </span>
    </>
  );
  const shownLine = () => {
    if (saving) return SAVING;
    if (failed === undefined) return whyOff ?? detail;
    return (
      <span className='text-negative'>
        <FailureWords text={failed} />
      </span>
    );
  };
  const line = (
    <HoldRoom as='text' room={[detail, lineRoom].filter((words) => words !== undefined)}>
      {loadingLine ?? shownLine()}
    </HoldRoom>
  );
  const words = (
    <>
      {mark && <span className={cn('col-start-1', BESIDE, DIMMED_WHILE_OFF)}>{mark}</span>}
      <span
        id={labelId}
        className={cn(WORDS, 'row-start-1 text-row text-balance', DIMMED_WHILE_OFF)}
      >
        {label}
      </span>
      <span id={detailId} className={cn(WORDS, LINE)}>
        {failed !== undefined && <span className='sr-only'>{detail} </span>}
        {holdsFailureRoom && failure ? (
          <GivesWay failure={withoutText(failure)} announced={false} className='items-start'>
            {line}
          </GivesWay>
        ) : (
          line
        )}
      </span>
    </>
  );
  const room = cn(ROW, mark ? COLUMNS.marked : COLUMNS.plain, action ? 'pt-3.5' : 'py-3.5');
  const row = () => {
    if (loading)
      return (
        <div
          aria-busy={!still || undefined}
          className={cn(room, still && '**:animate-none')}
          {...data}
        >
          {words}
          <span data-switch-bone className={cn(TRACK, BONE)} />
        </div>
      );
    return (
      <BaseSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={(next: boolean) => onCheckedChange?.(next)}
        disabled={disabled || whyOff !== undefined}
        readOnly={saving}
        aria-disabled={saving || undefined}
        nativeButton
        render={<button type='button' />}
        aria-labelledby={labelId}
        aria-describedby={detailId}
        {...data}
        className={cn('group/switch row-surface outline-none', room)}
      >
        {words}
        <span
          aria-hidden
          data-switch-track
          className={cn(
            TRACK,
            DIMMED_WHILE_OFF,
            'bg-ink-quiet p-0.75 transition-colors duration-change group-data-checked/switch:bg-action forced-colors:outline-1 forced-colors:outline-forced-edge forced-colors:outline-solid',
          )}
        >
          <BaseSwitch.Thumb className='block size-thumb rounded-full bg-thumb transition-transform duration-change ease-settle data-checked:translate-x-[calc(var(--spacing-switch-width)-var(--spacing-thumb)-2*--spacing(0.75))] forced-colors:bg-forced-edge' />
        </span>
      </BaseSwitch.Root>
    );
  };
  return (
    <>
      {row()}
      {action && (
        <div
          className={cn(
            'flex items-center gap-2.5 wide:pt-1.25',
            mark && 'pl-[calc(var(--spacing-bank-mark)+--spacing(2.5))]',
          )}
        >
          {action}
          <label
            htmlFor={id}
            aria-hidden
            className={cn(
              'min-w-0 flex-1 self-stretch',
              !disabled && !whyOff && !loading && 'cursor-pointer',
            )}
          />
        </div>
      )}
      <span role='status' className='sr-only font-text'>
        {saving ? SAVING : changed}
      </span>
      {failure && (
        <span role='alert' className='sr-only font-text'>
          {failed}
        </span>
      )}
    </>
  );
}

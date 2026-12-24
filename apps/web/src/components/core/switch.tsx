import {Switch as BaseSwitch} from '@base-ui/react/switch';
import {type ReactNode, useId, useState} from 'react';

import {cn} from '@/utils/cn';

type SwitchProps = {[data: `data-${string}`]: string | undefined} & {
  label: ReactNode;
  detail?: ReactNode;
  mark?: ReactNode;
  action?: ReactNode;
} & (
    | {loading: true; checked?: undefined; onCheckedChange?: undefined; disabled?: undefined}
    | {
        loading?: false;
        checked: boolean;
        onCheckedChange: (checked: boolean) => void;
        disabled?: boolean;
      }
  );

const ROW = 'flex w-full items-center gap-2.5 text-left font-text text-ink';
const TRACK = 'h-switch-height w-switch-width shrink-0 rounded-full';

const NOT_LOADED = Symbol('not loaded');

function useChanged(detail: ReactNode, loading: boolean) {
  const words = typeof detail === 'string' ? detail : null;
  const shown = loading ? NOT_LOADED : words;
  const [last, setLast] = useState<string | null | typeof NOT_LOADED>(shown);
  const [changed, setChanged] = useState<string | null>(null);
  if (shown !== last) {
    setLast(shown);
    if (last !== NOT_LOADED && shown !== NOT_LOADED) setChanged(shown);
  }
  return changed;
}

export function Switch({
  label,
  detail,
  mark,
  action,
  loading = false,
  checked,
  onCheckedChange,
  disabled,
  ...data
}: SwitchProps) {
  const id = useId();
  const labelId = useId();
  const detailId = useId();
  const changed = useChanged(detail, loading);
  const words = (
    <>
      {mark}
      <span className='min-w-0 flex-1'>
        <span id={labelId} className='block text-row text-pretty wrap-anywhere'>
          {label}
        </span>
        {detail && (
          <span
            id={detailId}
            className='mt-0.75 block text-detail text-pretty wrap-anywhere text-ink-quiet'
          >
            {detail}
          </span>
        )}
      </span>
    </>
  );
  const padding = action ? 'pt-3.5' : 'py-3.5';
  const row = () => {
    if (loading)
      return (
        <div aria-busy className={cn(ROW, padding)} {...data}>
          {words}
          <span data-switch-bone className={cn(TRACK, 'bg-bone motion-safe:animate-breathe')} />
        </div>
      );
    return (
      <BaseSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={(next: boolean) => onCheckedChange?.(next)}
        disabled={disabled}
        nativeButton
        render={<button type='button' />}
        aria-labelledby={labelId}
        aria-describedby={detail ? detailId : undefined}
        {...data}
        className={cn(
          'group/switch row-surface cursor-pointer outline-none disabled:cursor-default disabled:opacity-50',
          ROW,
          padding,
        )}
      >
        {words}
        <span
          aria-hidden
          data-switch-track
          className={cn(
            TRACK,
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
          <label htmlFor={id} aria-hidden className='min-w-0 flex-1 cursor-pointer self-stretch' />
        </div>
      )}
      <span role='status' className='sr-only'>
        {changed}
      </span>
    </>
  );
}

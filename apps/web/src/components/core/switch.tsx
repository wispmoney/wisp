import {Switch as BaseSwitch} from '@base-ui/react/switch';
import {type ReactNode, useId} from 'react';

type SwitchProps = {[data: `data-${string}`]: string | undefined} & {
  label: ReactNode;
  detail?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
};

export function Switch({label, detail, checked, onCheckedChange, disabled, ...props}: SwitchProps) {
  const labelId = useId();
  const detailId = useId();
  return (
    <BaseSwitch.Root
      checked={checked}
      onCheckedChange={(next: boolean) => onCheckedChange(next)}
      disabled={disabled}
      nativeButton
      render={<button type='button' />}
      aria-labelledby={labelId}
      aria-describedby={detail ? detailId : undefined}
      {...props}
      className='group/switch row-surface flex w-full cursor-pointer items-center gap-2.5 py-3.5 text-left font-text text-ink outline-none disabled:cursor-default disabled:opacity-50'
    >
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
      <span
        aria-hidden
        data-switch-track
        className='h-switch-height w-switch-width shrink-0 rounded-full bg-ink-quiet p-0.75 transition-colors duration-change group-data-checked/switch:bg-action forced-colors:outline-1 forced-colors:outline-[CanvasText] forced-colors:outline-solid'
      >
        <BaseSwitch.Thumb className='block size-thumb rounded-full bg-thumb transition-transform duration-change ease-settle data-checked:translate-x-[calc(var(--spacing-switch-width)-var(--spacing-thumb)-2*--spacing(0.75))] forced-colors:bg-[CanvasText]' />
      </span>
    </BaseSwitch.Root>
  );
}

import type {ComponentProps, ReactNode} from 'react';

export function JoinedRow({row, action}: {row: ReactNode; action: ReactNode}) {
  return (
    <div className='flex'>
      <div className='min-w-0 flex-1 [--fill-inset:0_0_0_calc(var(--spacing-past-row)*-1)] [--fill-radius-right:0px] *:pr-1.5'>
        {row}
      </div>
      <div className='grid w-touch shrink-0 [--fill-inset:0_calc(var(--spacing-past-row)*-1)_0_0] [--fill-radius-left:0px]'>
        {action}
      </div>
    </div>
  );
}

export function RowAction({
  label,
  icon,
  ...props
}: Omit<ComponentProps<'button'>, 'children' | 'aria-label' | 'className' | 'type'> & {
  label: string;
  icon: ReactNode;
}) {
  return (
    <button
      type='button'
      aria-label={label}
      className='row-surface grid place-items-center text-ink [&_svg]:size-glyph [&_svg]:icon-stroke'
      {...props}
    >
      {icon}
    </button>
  );
}

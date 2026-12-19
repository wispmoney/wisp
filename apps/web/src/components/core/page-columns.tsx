import type {ReactNode} from 'react';

type PageColumnsProps = {
  main: ReactNode;
  side?: ReactNode;
  sideLabel?: string;
};

export function PageColumns({main, side, sideLabel}: PageColumnsProps) {
  return (
    <div className='mx-auto w-full max-w-page px-edge wide:grid wide:grid-cols-[minmax(0,1.75fr)_minmax(var(--spacing-side),1fr)] wide:gap-columns'>
      <div className='min-w-0'>{main}</div>
      {side && (
        <aside
          aria-label={sideLabel}
          className='hidden wide:sticky wide:top-6 wide:flex wide:max-h-side-height wide:min-w-0 wide:flex-col wide:self-start wide:border-l wide:border-rule wide:pl-columns'
        >
          {side}
        </aside>
      )}
    </div>
  );
}

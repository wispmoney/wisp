import type {ReactNode} from 'react';

export function SettingsFormActions({children}: {children: ReactNode}) {
  return (
    <div className='flex flex-col gap-2 pt-1 md:flex-row-reverse md:justify-start'>{children}</div>
  );
}

import {useState} from 'react';

import {cn} from '@/utils/cn';

// apps/web/docs/pwa.md, "Offline shell": the offline shell leaves these flags out.
const FLAGS = import.meta.glob<string>('./*.svg', {
  base: '/node_modules/flag-icons/flags/4x3/',
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

const SHAPE = 'inline-flex aspect-4/3 w-7 shrink-0 overflow-clip rounded-check';

export function CountryFlag({code}: {code: string}) {
  const src = FLAGS[`./${code.toLowerCase()}.svg`];
  const [failedSrc, setFailedSrc] = useState<string>();
  if (!src || failedSrc === src)
    return (
      <span
        aria-hidden
        className={cn(SHAPE, 'items-center justify-center bg-surface text-group text-ink-soft')}
      >
        {code.toUpperCase()}
      </span>
    );
  return (
    <span
      aria-hidden
      className={cn(
        SHAPE,
        'relative after:absolute after:inset-0 after:rounded-check after:inset-ring after:inset-ring-ink/15',
      )}
    >
      <img src={src} alt='' className='size-full object-cover' onError={() => setFailedSrc(src)} />
    </span>
  );
}

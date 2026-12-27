import {Share, SquarePlus} from 'lucide-react';
import type {ReactNode} from 'react';

import {iosVersion} from '@/utils/installed-app';

function BrowserControl({icon, children}: {icon: ReactNode; children: ReactNode}) {
  return (
    <span className='rounded-field bg-surface box-decoration-clone px-2 py-0.5 [&_svg]:mr-1 [&_svg]:inline [&_svg]:size-[1.1em] [&_svg]:icon-stroke [&_svg]:align-[-0.19em]'>
      {icon}
      {children}
    </span>
  );
}

const STEPS: ReactNode[] = [
  <>
    Tap <BrowserControl icon={<Share aria-hidden />}>Share</BrowserControl> in the browser&apos;s
    toolbar
  </>,
  <>
    Scroll and tap{' '}
    <BrowserControl icon={<SquarePlus aria-hidden />}>Add to Home Screen</BrowserControl>
  </>,
  <>Tap Add.</>,
];

export function HomeScreenSteps() {
  return (
    <div className='flex flex-col gap-4 font-text text-copy text-ink'>
      <p className='text-balance text-ink-quiet'>
        It opens from its own icon, without the browser&apos;s address bar.
      </p>
      {/* Safari: a list without markers loses its list role unless the role is set. */}
      <ol role='list' className='flex flex-col gap-3.5'>
        {STEPS.map((step, index) => (
          <li key={index} className='flex items-start gap-3'>
            <span
              aria-hidden
              className='grid size-[1.6em] shrink-0 place-items-center rounded-full bg-tint text-action tabular-nums'
            >
              {index + 1}
            </span>
            <span className='min-w-0 pt-px wrap-anywhere'>{step}</span>
          </li>
        ))}
      </ol>
      {/* iOS: before 16.4 only Safari adds to the Home Screen; from 16.4 every browser's Share menu does. */}
      {(iosVersion() ?? Infinity) < 1604 && (
        <p className='text-balance text-ink-quiet'>
          On this iOS version, only Safari can do this. If you use another browser, open this page
          in Safari.
        </p>
      )}
    </div>
  );
}

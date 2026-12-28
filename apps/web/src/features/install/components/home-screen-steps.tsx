import {Ellipsis, EllipsisVertical, type LucideIcon, Menu, Share, SquarePlus} from 'lucide-react';
import {Fragment} from 'react';

import {cn} from '@/utils/cn';

import {installGuide} from '../utils/install-guide';

const ICONS: Partial<Record<string, LucideIcon>> = {
  Share,
  'Add to Home Screen': SquarePlus,
};

const UNNAMED: Partial<Record<string, LucideIcon>> = {
  '•••': Ellipsis,
  '≡': Menu,
  '⋮': EllipsisVertical,
};

const CHIP =
  'rounded-field bg-surface box-decoration-clone px-2 py-0.5 [&_svg]:inline [&_svg]:size-[1.1em] [&_svg]:icon-stroke [&_svg]:align-[-0.19em]';

function BrowserControl({name}: {name: string}) {
  const Unnamed = UNNAMED[name];
  if (Unnamed)
    return (
      <span aria-hidden className={CHIP}>
        <Unnamed />
      </span>
    );
  const Icon = ICONS[name];
  return (
    <span className={CHIP}>
      {Icon && <Icon aria-hidden className='mr-1' />}
      {name}
    </span>
  );
}

function Step({text}: {text: string}) {
  return text
    .split(/[{}]/)
    .map((part, index) =>
      index % 2 ? (
        <BrowserControl key={index} name={part} />
      ) : (
        <Fragment key={index}>{part}</Fragment>
      ),
    );
}

export function HomeScreenSteps() {
  const guide = installGuide();
  if (!guide) return null;
  return (
    <div className='flex flex-col gap-4 font-text text-copy text-ink'>
      {!guide.mayBeShortcut && (
        <p className='text-balance text-ink-quiet'>
          It opens from its own icon, without the browser&apos;s address bar.
        </p>
      )}
      {guide.steps.length > 0 && (
        // Safari: a list without markers loses its list role unless the role is set.
        <ol role='list' className='flex flex-col gap-3.5'>
          {guide.steps.map((step, index) => (
            <li key={step} className='flex items-start gap-3'>
              <span
                aria-hidden
                className='grid size-[1.6em] shrink-0 place-items-center rounded-full bg-tint text-action tabular-nums'
              >
                {index + 1}
              </span>
              <span className='min-w-0 pt-px wrap-anywhere'>
                <Step text={step} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {guide.note && (
        <p className={cn('text-balance', !guide.elsewhere && 'text-ink-quiet')}>{guide.note}</p>
      )}
    </div>
  );
}

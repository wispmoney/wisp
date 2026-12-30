import {Megaphone} from 'lucide-react';

import {cn} from '@/utils/cn';

import {useSupportBanner} from '../api/use-support-banner';

export function SupportBanner({className}: {className?: string}) {
  const text = useSupportBanner().data?.text;
  return text ? <BannerText className={className}>{text}</BannerText> : null;
}

export function BannerText({className, children}: {className?: string; children: string}) {
  return (
    <div
      role='status'
      className={cn(
        'flex gap-3 rounded-field mark-tone p-4 font-text text-copy [--tone:var(--color-attention)]',
        className,
      )}
    >
      <span className='flex h-[1lh] shrink-0 items-center'>
        <Megaphone aria-hidden className='size-4.5 icon-stroke' />
      </span>
      <p className='min-w-0 flex-1 text-pretty wrap-anywhere whitespace-pre-line text-ink'>
        {children}
      </p>
    </div>
  );
}

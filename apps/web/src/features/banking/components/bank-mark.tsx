import {useQuery} from '@tanstack/react-query';
import type {BankConnectionAspsp} from '@wisp/contracts';
import {Building2, Landmark} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {Mark} from '@/components/core/mark';
import {cn} from '@/utils/cn';

import {bankLogoQueryOptions} from '../api/bank-logo';
import {bankInitials} from '../utils/mark-letter';

const SIZES = {
  row: {mark: 'size-mark text-bank-mark', image: 'p-mark-logo'},
  bank: {mark: 'size-bank-mark text-bank-mark', image: 'p-1.25'},
  way: {mark: 'size-way-mark text-nav-title', image: 'p-1.75'},
  identity: {
    mark: 'size-identity-mark text-nav-title wide:size-identity-mark-wide',
    image: 'p-2',
  },
} as const;

export type BankMarkSize = keyof typeof SIZES;
export type BankArtwork = Pick<BankConnectionAspsp, 'logoUrl' | 'logo'>;

type BankMarkProps = {name: string | null; artwork?: BankArtwork; size?: BankMarkSize};

export function BankMark({name, artwork, size = 'bank'}: BankMarkProps) {
  if (!name?.trim()) return <Mark size={size} icon={<Landmark />} />;
  return <NamedBankMark name={name} artwork={artwork} size={size} />;
}

function NamedBankMark({
  name,
  artwork,
  size,
}: {
  name: string;
  artwork: BankArtwork | undefined;
  size: BankMarkSize;
}) {
  const metadataUrl = artwork?.logo?.metadataUrl;
  const slot = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!metadataUrl || visible || !slot.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(slot.current);
    return () => observer.disconnect();
  }, [metadataUrl, visible]);
  const {data: logo} = useQuery({
    ...bankLogoQueryOptions(metadataUrl),
    enabled: !!metadataUrl && visible,
  });

  const [failed, setFailed] = useState<string>();
  const src = logo?.url ?? (metadataUrl ? undefined : artwork?.logoUrl);
  const url = src && (src.startsWith('/') ? `${import.meta.env.VITE_API_URL}${src}` : src);
  const initials = bankInitials(name);
  return (
    <span
      ref={slot}
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface font-text font-semibold text-ink-soft has-[img]:bg-bank-mark-plate',
        SIZES[size].mark,
      )}
      aria-hidden
      data-testid='account-bank-logo'
    >
      {url && src !== failed ? (
        <img
          key={url}
          src={url}
          alt=''
          className={cn('size-full object-contain', SIZES[size].image)}
          loading='lazy'
          referrerPolicy='no-referrer'
          onError={() => setFailed(src)}
        />
      ) : (
        (initials ?? <Building2 className='size-4' />)
      )}
    </span>
  );
}

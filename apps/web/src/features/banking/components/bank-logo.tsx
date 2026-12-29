import {useQuery} from '@tanstack/react-query';
import type {BankConnectionAspsp} from '@wisp/contracts';
import {Building2} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';

import {bankLogoQueryOptions} from '../api/bank-logo';
import {bankInitials} from '../utils/mark-letter';

export type BankArtwork = Pick<BankConnectionAspsp, 'logoUrl' | 'logo'>;
type BankLogoProps = {
  bank: BankArtwork & {name: string};
  className?: string;
  imageClassName?: string;
  testId?: string;
};

export function BankLogo({bank, className, imageClassName, testId = 'bank-logo'}: BankLogoProps) {
  const metadataUrl = bank.logo?.metadataUrl;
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
  const src = logo?.url ?? (!metadataUrl ? bank.logoUrl : undefined);
  const url = src && (src.startsWith('/') ? `${import.meta.env.VITE_API_URL}${src}` : src);
  const artwork = () => {
    if (url && src !== failed)
      return (
        <img
          key={url}
          src={url}
          alt=''
          className={cn('h-full w-full object-contain p-1', imageClassName)}
          loading='lazy'
          referrerPolicy='no-referrer'
          onError={() => setFailed(src)}
        />
      );
    const initials = bankInitials(bank.name);
    return initials ? <span>{initials}</span> : <Building2 className='h-4 w-4' />;
  };
  return (
    <span
      ref={slot}
      className={cn(
        'flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-bank-logo-plate-border bg-bank-logo-plate text-body font-semibold text-bank-logo-plate-foreground',
        className,
      )}
      aria-hidden='true'
      data-testid={testId}
    >
      {artwork()}
    </span>
  );
}

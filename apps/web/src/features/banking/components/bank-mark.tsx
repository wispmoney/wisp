import {useQuery} from '@tanstack/react-query';
import type {BankConnectionAspsp} from '@wisp/contracts';
import {Landmark} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {Mark} from '@/components/core/mark';

import {bankLogoQueryOptions} from '../api/bank-logo';
import {BankMarkFace, type BankMarkSize} from './bank-mark-face';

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

  const src = logo?.url ?? (metadataUrl ? undefined : artwork?.logoUrl);
  const url = src && (src.startsWith('/') ? `${import.meta.env.VITE_API_URL}${src}` : src);
  return <BankMarkFace ref={slot} name={name} src={url} size={size} />;
}

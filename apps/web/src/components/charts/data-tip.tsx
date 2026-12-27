import {useRef, useState} from 'react';

import {Tooltip, TooltipContent, TooltipPortal, TooltipTrigger} from '@/components/ui/tooltip';

const TIP = 'max-w-[min(--spacing(80),calc(100vw-(--spacing(8))))] text-body-small';

const isCut = (element: HTMLElement | null) =>
  !!element &&
  (element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight);

export function TruncatedText({children, className}: {children: string; className?: string}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={(next) => setOpen(next && isCut(ref.current))}>
      <TooltipTrigger asChild>
        <span ref={ref} className={className}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipPortal>
        <TooltipContent className={TIP}>{children}</TooltipContent>
      </TooltipPortal>
    </Tooltip>
  );
}

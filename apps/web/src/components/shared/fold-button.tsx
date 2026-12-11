import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';

/** A quiet line under a panel's properties that opens more of them in place, under a hairline like theirs. */
export function FoldButton({
  expanded,
  controls,
  onClick,
  children,
}: {
  expanded: boolean;
  controls: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type='button'
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={onClick}
      className='flex min-h-11 w-full items-center gap-1 border-b border-border/60 py-1.5 text-left text-body-small text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring'
    >
      <ChevronRight
        aria-hidden='true'
        className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-90' : ''}`}
      />
      {children}
    </button>
  );
}

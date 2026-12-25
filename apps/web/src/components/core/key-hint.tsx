import type {ReactNode} from 'react';

export function KeyHint({children}: {children: ReactNode}) {
  return (
    <span
      aria-hidden
      data-key-hint
      className='hidden h-key min-w-key shrink-0 place-items-center rounded-check px-1 font-text text-count text-ink-quiet inset-ring inset-ring-handle wide:pointer-fine:grid'
    >
      {children}
    </span>
  );
}

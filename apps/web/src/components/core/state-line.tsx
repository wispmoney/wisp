import {CloudOff, RefreshCwOff} from 'lucide-react';

const LOOKS = {
  offline: {Icon: CloudOff, state: 'Offline'},
  stale: {Icon: RefreshCwOff, state: "Couldn't update"},
} as const;

type StateLineProps = {
  look: keyof typeof LOOKS;
  parts: string[];
};

export function StateLine({look, parts}: StateLineProps) {
  const {Icon, state} = LOOKS[look];
  return (
    <span className='flex items-start gap-soft-gap font-text text-message text-ink-quiet tabular-nums'>
      <Icon aria-hidden className='mt-px size-soft-glyph shrink-0 icon-stroke' />
      <span>
        {[state, ...parts].map((part, index) => (
          <span key={part}>
            {index > 0 && ' · '}
            <span className='inline-block'>{part}</span>
          </span>
        ))}
      </span>
    </span>
  );
}

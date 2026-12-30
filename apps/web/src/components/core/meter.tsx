import {cn} from '@/utils/cn';

const TONES = {usual: 'bg-ink-faint', ink: 'bg-ink-soft', problem: 'bg-negative'} as const;

type ShareBarProps = {share: number; tone?: keyof typeof TONES};

export function ShareBar({share, tone = 'usual'}: ShareBarProps) {
  return (
    <span
      aria-hidden
      data-share-bar
      className='block h-impact-track overflow-hidden rounded-full bg-surface forced-colors:border forced-colors:border-forced-edge'
    >
      <span
        className={cn(
          'block h-full rounded-full forced-colors:bg-forced-edge',
          share > 0 && 'min-w-impact-track',
          TONES[tone],
        )}
        style={{width: `${Math.min(1, share) * 100}%`}}
      />
    </span>
  );
}

type MeterProps = {
  label: string;
  value: number;
  max: number;
  valueText: string;
  tone?: keyof typeof TONES;
};

export function Meter({label, value, max, valueText, tone}: MeterProps) {
  const share = max > 0 ? value / max : 0;
  return (
    <div
      role='meter'
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(1, share) * 100)}
      aria-valuetext={valueText}
    >
      <ShareBar share={share} tone={tone} />
    </div>
  );
}

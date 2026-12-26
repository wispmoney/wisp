import {WordBone} from './line-bone';

const STEP = 'flex gap-3 py-1.75 font-text text-copy text-ink first:pt-0';

export function NumberedSteps({label, steps}: {label: string; steps: readonly string[]}) {
  return (
    <ol role='list' aria-label={label} className='pb-1.5'>
      {steps.map((step, index) => (
        <li key={step} className={STEP}>
          {steps.length > 1 && (
            <span className='grid size-7 shrink-0 place-items-center rounded-full bg-tint text-detail font-semibold text-action tabular-nums'>
              {index + 1}
            </span>
          )}
          <span className='min-w-0 flex-1 pt-0.75 text-pretty wrap-anywhere'>{step}</span>
        </li>
      ))}
    </ol>
  );
}

export function NumberedStepBones({label, count}: {label: string; count: number}) {
  return (
    <div role='status' className='pb-1.5'>
      <span className='sr-only'>{label}</span>
      {Array.from({length: count}, (_, index) => (
        <span key={index} className={STEP}>
          <span className='size-7 shrink-0 rounded-full bg-surface motion-safe:animate-breathe' />
          <WordBone className='flex-1 pt-0.75' />
        </span>
      ))}
    </div>
  );
}

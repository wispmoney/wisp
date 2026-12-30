import {FIELD_LOOK} from '@/components/core/field';
import {WordBone} from '@/components/core/line-bone';
import {cn} from '@/utils/cn';

export const FieldBones = ({
  words,
  action,
  hint,
}: {
  words: string;
  action?: string;
  hint?: string;
}) => (
  <div className='font-text text-field-label'>
    <div className='flex items-end gap-x-3'>
      <span className='flex-1 pb-1.5'>
        <WordBone words={words} />
      </span>
      {action && (
        <span className='flex h-label-row items-end pb-1.5 text-link'>
          <WordBone words={action} />
        </span>
      )}
    </div>
    <div data-part='field' className={cn(FIELD_LOOK, 'min-h-field')} />
    {hint && (
      <p className='pt-1.5 text-detail text-pretty'>
        <WordBone words={hint} />
      </p>
    )}
  </div>
);

import {useCopy} from '@/hooks/use-copy';
import {cn} from '@/utils/cn';

import {CopyButton, type CopyState} from './copy-button';
import {copyFailure} from './copy-failure';
import {FIELD_LOOK} from './field';
import {GivesWay} from './gives-way';
import {ScrollArea} from './scroll-area';

type CodeBlockProps = {label: string; code: string};

export function CodeBlock(props: CodeBlockProps) {
  const {copy, copied, failed} = useCopy(props.code);
  return <CodeBlockLook {...props} copied={copied} refused={failed} onCopy={() => void copy()} />;
}

export function CodeBlockLook({label, code, refused, ...copy}: CodeBlockProps & CopyState) {
  return (
    <figure aria-label={label} className={cn(FIELD_LOOK, 'font-text')}>
      <div className='flex min-h-touch flex-wrap items-center justify-end gap-x-3'>
        <figcaption className='min-w-0 flex-[1_1_8rem] text-detail text-ink-quiet'>
          <GivesWay failure={copyFailure(refused)}>{label}</GivesWay>
        </figcaption>
        <CopyButton {...copy} of={label} />
      </div>
      <ScrollArea
        sideways
        label={label}
        className='-mx-3 overflow-clip rounded-b-field'
        viewportClassName='px-3 pb-3'
      >
        <pre className='w-fit text-detail leading-relaxed text-ink'>
          <code className='font-mono'>{code}</code>
        </pre>
      </ScrollArea>
    </figure>
  );
}

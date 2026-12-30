import {BrandSymbol} from './brand-symbol';
import {StateBlock, type StateBlockProps} from './state-block';

export type PageMessageProps = Pick<StateBlockProps, 'title' | 'detail' | 'note' | 'action'>;

export function FullPageMessage(message: PageMessageProps) {
  return (
    <div className='flex min-h-dvh flex-col items-center justify-center bg-paper px-edge pb-8'>
      <div className='w-full max-w-message'>
        <StateBlock announced titleAs='h1' icon={<BrandSymbol size='message' />} {...message} />
      </div>
    </div>
  );
}

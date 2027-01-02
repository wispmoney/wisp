import {addressParts} from '@/utils/address-parts';

export function EmailAddress({children: address, end = ''}: {children: string; end?: string}) {
  const [name, domain] = addressParts(address);
  return (
    <span className='inline-block max-w-full min-w-0 wrap-anywhere'>
      {name}
      <wbr />
      {domain.slice(0, -1)}
      <span className='whitespace-nowrap'>
        {domain.slice(-1)}
        {end}
      </span>
    </span>
  );
}

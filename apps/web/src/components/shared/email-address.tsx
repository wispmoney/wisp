import {addressParts} from '@/utils/address-parts';

export function EmailAddress({children: address, end}: {children: string; end?: string}) {
  const [name, domain] = addressParts(address);
  return (
    <span className='inline-block max-w-full min-w-0 wrap-anywhere'>
      {name}
      <wbr />
      {domain.slice(0, -1)}
      <span data-end={end} className='whitespace-nowrap data-end:after:content-[attr(data-end)]'>
        {domain.slice(-1)}
      </span>
    </span>
  );
}

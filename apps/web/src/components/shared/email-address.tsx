import {addressParts} from '@/utils/address-parts';

export function EmailAddress({children: address, end}: {children: string; end?: string}) {
  const [name, domain] = addressParts(address);
  return (
    <span className='inline-block max-w-full min-w-0'>
      <span className='wrap-anywhere'>
        {name}
        <wbr />
        {domain}
      </span>
      {end}
    </span>
  );
}

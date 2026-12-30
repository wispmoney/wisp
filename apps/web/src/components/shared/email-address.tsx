import {addressParts} from '@/utils/address-parts';

export function EmailAddress({children: address}: {children: string}) {
  const [name, domain] = addressParts(address);
  return (
    <span className='inline-block max-w-full min-w-0 wrap-anywhere'>
      {name}
      <wbr />
      {domain}
    </span>
  );
}

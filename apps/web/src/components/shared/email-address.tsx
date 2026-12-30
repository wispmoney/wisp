import {addressParts} from '@/utils/address-parts';

export function EmailAddress({children: address}: {children: string}) {
  const [name, domain] = addressParts(address);
  return (
    <span className='min-w-0 wrap-break-word'>
      {name}
      <wbr />
      {domain}
    </span>
  );
}

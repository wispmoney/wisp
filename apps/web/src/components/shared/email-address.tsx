export function addressParts(address: string) {
  const domainAt = address.lastIndexOf('@') + 1;
  return [address.slice(0, domainAt), address.slice(domainAt)] as const;
}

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

export function EmailAddress({children: address}: {children: string}) {
  const domainAt = address.lastIndexOf('@') + 1;
  return (
    <span className='min-w-0 wrap-break-word'>
      {address.slice(0, domainAt)}
      <wbr />
      {address.slice(domainAt)}
    </span>
  );
}

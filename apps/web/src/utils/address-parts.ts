export function addressParts(address: string) {
  const domainAt = address.lastIndexOf('@') + 1;
  return [address.slice(0, domainAt), address.slice(domainAt)] as const;
}

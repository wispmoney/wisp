export const signedInAccount = ({user, ip}: {user?: {id: string}; ip?: string}) => user?.id ?? String(ip);

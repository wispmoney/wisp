import Logo from '@/assets/logo';

/** Shown instead of the app where the browser withholds APIs it needs, such as on plain HTTP. */
export function SecureConnectionRequired() {
  return (
    <div className='flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center'>
      <Logo split className='h-16 w-16 text-primary' />
      <h1 className='text-page-title'>Wisp needs a secure connection</h1>
      <p className='max-w-sm text-body-small text-muted-foreground'>
        On this connection, this browser can&apos;t log out all your Wisp tabs at once. Open Wisp
        over HTTPS.
      </p>
    </div>
  );
}

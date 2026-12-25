import {FullPageMessage} from '@/components/core/full-page-message';

export function SecureConnectionRequired() {
  return (
    <main>
      <FullPageMessage
        title='Wisp needs a secure connection'
        detail="On this connection, this browser can't log out all your Wisp tabs at once. Open Wisp over HTTPS."
      />
    </main>
  );
}

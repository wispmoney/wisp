import {FullPageMessage} from '@/components/core/full-page-message';

export function SecureConnectionRequired() {
  return (
    <main>
      <FullPageMessage
        title='Wisp needs a secure connection'
        detail="This address isn't secure. Open Wisp with an address that starts with https://."
      />
    </main>
  );
}

import {CircleAlert} from 'lucide-react';
import {useContext} from 'react';

import {Button, TextLink} from '@/components/core/button';

import {InAppContext} from './in-app';
import {PageMessage} from './page-message';

export function BrokenPage() {
  const isInApp = useContext(InAppContext);
  return (
    <PageMessage
      icon={<CircleAlert />}
      title='This page stopped working'
      detail='Reload it, or go back to Home.'
      action={
        <>
          <Button width='content' onClick={() => location.reload()}>
            Reload
          </Button>
          {isInApp ? (
            <TextLink to='/'>Back to Home</TextLink>
          ) : (
            <Button variant='text' onClick={() => location.assign(import.meta.env.BASE_URL)}>
              Back to Home
            </Button>
          )}
        </>
      }
    />
  );
}

export const BrokenApp = () => (
  <main>
    <BrokenPage />
  </main>
);

import {useNavigate} from '@tanstack/react-router';
import {type FormEvent, useEffect, useEffectEvent, useRef, useState} from 'react';

import {Button, InlineLink} from '@/components/core/button';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepForm, StepLinks} from '@/components/core/step-form';
import {useCurrentAccount} from '@/hooks/use-current-account';
import {cameFromSite} from '@/utils/arrived-from';
import {type SourceTagSearch, sourceTagOf} from '@/utils/source-tag';

import {useStartDemo} from '../api/use-start-demo';
import {accessFailure} from '../utils/access-failure';
import {AccessPage, Address} from './access-page';

const START_FAILED = "Couldn't start the demo. Try again.";
const OFFER = {
  title: 'Try the demo',
  intro: "Look around Wisp with made-up data. You don't need an account.",
  start: 'Try the demo',
};
const ENDED = {
  title: 'Your demo has ended',
  intro:
    "A demo ends when you close the browser or don't use it for an hour. Its changes are deleted.",
  start: 'Start a new demo',
};

export function DemoPage({
  search,
}: {
  search: {ended?: boolean; redirect?: string} & SourceTagSearch;
}) {
  const {currentAccount} = useCurrentAccount({skipFetch: true});
  const navigate = useNavigate();
  const {startDemo, isStarting} = useStartDemo();
  const [failure, setFailure] = useState<FormMessageContent | null>(null);
  const {ended = false, redirect} = search;
  const [isAskedFor] = useState(() => !ended && cameFromSite());

  const start = async () => {
    setFailure(null);
    try {
      await startDemo({leavesAccount: currentAccount ? true : undefined});
    } catch (error) {
      setFailure(accessFailure(error, START_FAILED));
    }
  };
  const press = (event: FormEvent) => {
    event.preventDefault();
    void start();
  };

  const hasStarted = useRef(false);
  const startAtOnce = useEffectEvent(() => {
    if (isAskedFor && !currentAccount) void start();
  });
  useEffect(() => {
    if (hasStarted.current) return;
    hasStarted.current = true;
    startAtOnce();
  }, []);

  if (currentAccount && !currentAccount.isDemo)
    return (
      <AccessPage
        title='Leave your account for the demo?'
        intro={
          <p>
            You&apos;re logged in as <Address end='.'>{currentAccount.email ?? ''}</Address>{' '}
            Starting the demo logs you out in this browser.
          </p>
        }
      >
        <StepForm
          onSubmit={press}
          message={failure}
          action={
            <Button type='submit' busy={isStarting} busyLabel='Starting the demo…'>
              Log out and try the demo
            </Button>
          }
        />
        <StepLinks>
          <Button
            variant='text'
            locked={isStarting}
            onClick={() => void navigate({to: '/', replace: true})}
          >
            Stay logged in
          </Button>
        </StepLinks>
      </AccessPage>
    );

  const {title, intro, start: label} = ended ? ENDED : OFFER;
  return (
    <AccessPage title={title} intro={intro} hasRibbon>
      <StepForm
        onSubmit={press}
        message={failure}
        action={
          <Button type='submit' busy={isStarting} busyLabel='Starting the demo…'>
            {label}
          </Button>
        }
      />
      <StepLinks>
        <p>
          Ready to add your own data?{' '}
          <InlineLink to='/signup' search={sourceTagOf(search)}>
            Sign up free
          </InlineLink>
        </p>
        {ended && (
          <p>
            Already have an account?{' '}
            <InlineLink to='/login' search={{redirect, ...sourceTagOf(search)}}>
              Log in
            </InlineLink>
          </p>
        )}
      </StepLinks>
    </AccessPage>
  );
}

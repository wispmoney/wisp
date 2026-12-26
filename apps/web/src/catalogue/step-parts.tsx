import {CalendarClock, FileUp, Landmark, LogIn} from 'lucide-react';
import {useRef, useState} from 'react';

import {Button, InlineLink, TextLink} from '@/components/core/button';
import {TextField} from '@/components/core/field';
import type {FormMessageContent} from '@/components/core/form-message';
import {FailingLine} from '@/components/core/gives-way';
import {Mark} from '@/components/core/mark';
import {Ribbon} from '@/components/core/ribbon';
import {Row} from '@/components/core/row';
import {WayBone} from '@/components/core/row-bones';
import {SearchList} from '@/components/core/search-list';
import {StepForm, StepLinks, StepNote, StepPhrase} from '@/components/core/step-form';
import {StepFrame, StepPage, StepPoint, StepSheet} from '@/components/core/step-page';
import {Wordmark} from '@/components/core/wordmark';

import {Chapter, LONG_NAME, Specimen, Specimens, UNBROKEN} from './parts';

const nothing = () => undefined;
const LAND = <Mark size='way' tone='var(--color-action)' icon={<Landmark />} />;
const FILE = <Mark size='way' tone='var(--color-action)' icon={<FileUp />} />;

type Shown = {
  second?: boolean;
  holdsFoot?: boolean;
  roomy?: boolean;
  busy?: boolean;
  failed?: boolean;
  long?: boolean;
};

const FIRST: Shown = {};
const STATES: readonly [sample: string, words: string, state: Shown][] = [
  ['step-page-open', 'First step, then the next', FIRST],
  ['step-page-busy-open', 'On its way: Back and Close wait', {second: true, busy: true}],
  ['step-page-failed-open', 'Failed in place', {second: true, failed: true}],
  ['step-page-roomy-open', 'Room kept for a longer title', {second: true, roomy: true}],
  [
    'step-page-holds-foot-open',
    'The way on stays while content arrives',
    {second: true, holdsFoot: true},
  ],
  ['step-page-long-open', 'A long name', {second: true, long: true}],
];

function StepSample({initial, onClose}: {initial: Shown; onClose: () => void}) {
  const [{second, busy = false, failed, long}, setShown] = useState(initial);
  const {roomy, holdsFoot} = initial;
  const name = long ? `${LONG_NAME} ${UNBROKEN}` : 'Example Bank';
  return (
    <div data-sample='step-page' className='fixed inset-0 z-50'>
      <StepFrame
        label='Sample steps'
        step={second ? 'second' : 'first'}
        place={second ? 1 : 0}
        leave={
          second
            ? {label: 'Back', onLeave: () => setShown(FIRST)}
            : {label: 'Catalogue', onLeave: onClose}
        }
        onClose={onClose}
        locked={busy}
        quiet={
          <Button variant='text' tone='quiet'>
            What happens with your data
          </Button>
        }
      >
        {second ? (
          <StepPage
            kicker='Bank sync'
            holdsFoot={holdsFoot}
            title={`Connect ${name}`}
            art={LAND}
            intro='You approve access there, then come back here.'
            room={
              roomy
                ? [{title: LONG_NAME, intro: 'New transactions arrive by themselves.'}]
                : undefined
            }
            foot={
              <>
                <Button busy={busy} busyLabel={`Taking you to ${name}…`} failed={failed}>
                  Continue to {name}
                </Button>
                <div className='w-full pt-2.5 text-detail'>
                  <FailingLine
                    failure={{
                      text: failed ? "Couldn't start. Try again in a moment." : undefined,
                      room: ["Couldn't start. Try again in a moment."],
                    }}
                  >
                    You can stop at any time.
                  </FailingLine>
                </div>
              </>
            }
          >
            <StepPoint icon={<CalendarClock />} title='Access ends by itself'>
              Your bank sets the date.
            </StepPoint>
            <StepPoint icon={<LogIn />} title='You approve it with your bank'>
              Enable Banking&apos;s page opens first and takes you to your bank. Wisp never asks for
              your bank password.
            </StepPoint>
          </StepPage>
        ) : (
          <StepPage ribbon='weave' title='Add data'>
            <Row
              look='way'
              leading={LAND}
              title='Connect a bank'
              detail='Automatic updates'
              onClick={() => setShown({second: true})}
            />
          </StepPage>
        )}
      </StepFrame>
    </div>
  );
}

function StepPages() {
  const [shown, setShown] = useState<Shown | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  return (
    <div className='flex flex-wrap gap-2.5'>
      {STATES.map(([sample, words, state]) => (
        <Button
          key={sample}
          variant='soft'
          data-sample={sample}
          onClick={(event) => {
            opener.current = event.currentTarget;
            setShown(state);
          }}
        >
          {words}
        </Button>
      ))}
      {shown && (
        <StepSample
          initial={shown}
          onClose={() => {
            setShown(null);
            opener.current?.focus();
          }}
        />
      )}
    </div>
  );
}

const FORM_STATES = {
  'step-form-open': 'A form with a ribbon and a note',
  'step-form-intro-open': 'An intro and a form that failed',
  'step-form-links-open': 'An intro and links alone',
} as const;
const FORM_FAILED: FormMessageContent = {kind: 'failure', text: "Couldn't save it. Try again."};

function FormSample({shown, onClose}: {shown: keyof typeof FORM_STATES; onClose: () => void}) {
  const hasRibbon = shown === 'step-form-open';
  const isLinksAlone = shown === 'step-form-links-open';
  return (
    <div data-sample='step-form' className='fixed inset-0 z-50 overflow-auto bg-paper'>
      <StepSheet
        top={
          <>
            <Wordmark />
            <Button variant='text' onClick={onClose}>
              Catalogue
            </Button>
          </>
        }
      >
        <StepPage
          arrives
          title={hasRibbon ? 'Create your account' : 'Check your email'}
          ribbon={hasRibbon ? 'edge' : 'room'}
          intro={hasRibbon ? undefined : `A link is on its way to ${UNBROKEN}@example.com.`}
        >
          {!isLinksAlone && (
            <StepForm
              message={hasRibbon ? null : FORM_FAILED}
              action={<Button>Create account</Button>}
            >
              <TextField label='Email' />
              <TextField label='Name' />
            </StepForm>
          )}
          <StepLinks
            isAlone={isLinksAlone}
            above={
              hasRibbon && (
                <StepNote>
                  <StepPhrase>
                    By signing up, you agree to the <InlineLink to='/terms'>Terms</InlineLink>
                  </StepPhrase>{' '}
                  <StepPhrase>
                    and have read the <InlineLink to='/privacy'>Privacy notice</InlineLink>.
                  </StepPhrase>
                </StepNote>
              )
            }
          >
            <p>
              Already have an account? <InlineLink to='/login'>Log in</InlineLink>
            </p>
            {isLinksAlone && <TextLink to='/login'>Use a different email</TextLink>}
          </StepLinks>
        </StepPage>
      </StepSheet>
    </div>
  );
}

function StepForms() {
  const [shown, setShown] = useState<keyof typeof FORM_STATES | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  return (
    <div className='flex flex-wrap gap-2.5'>
      {(Object.keys(FORM_STATES) as (keyof typeof FORM_STATES)[]).map((sample) => (
        <Button
          key={sample}
          variant='soft'
          data-sample={sample}
          onClick={(event) => {
            opener.current = event.currentTarget;
            setShown(sample);
          }}
        >
          {FORM_STATES[sample]}
        </Button>
      ))}
      {shown && (
        <FormSample
          shown={shown}
          onClose={() => {
            setShown(null);
            opener.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function Ribbons() {
  return (
    <Specimens>
      {(['weave', 'edge'] as const).map((look) => (
        <Specimen key={look} state={look === 'weave' ? 'Opens a page of steps' : 'Along an edge'}>
          <div
            data-sample={`ribbon-${look}`}
            className='flex h-56 flex-col justify-end [contain:paint]'
          >
            <div className='relative'>
              <Ribbon look={look} />
            </div>
          </div>
        </Specimen>
      ))}
    </Specimens>
  );
}

function Ways() {
  return (
    <Specimens>
      <Specimen state='Ways to start'>
        <div data-sample='row-way'>
          <Row
            look='way'
            leading={LAND}
            title='Connect a bank'
            detail='Automatic updates'
            onClick={nothing}
          />
          <Row
            look='way'
            leading={FILE}
            title='Import statements'
            detail='Upload a file from your bank'
            onClick={nothing}
          />
        </div>
      </Specimen>
      <Specimen state='Long, unbroken and while the second way loads'>
        <div data-sample='row-way-long'>
          <Row
            look='way'
            leading={FILE}
            title={`Continue: ${UNBROKEN}.xml`}
            detail={LONG_NAME}
            onClick={nothing}
          />
          <div data-sample='way-bone'>
            <WayBone />
          </div>
        </div>
      </Specimen>
      <Specimen state='A list whose choices lead on, with a note at the end'>
        <div data-sample='search-list-leads-on'>
          <SearchList
            leadsOn
            label='Search sample banks'
            value={null}
            onValueChange={nothing}
            empty='No bank with this name'
            items={['Example Bank', LONG_NAME, UNBROKEN].map((label) => ({
              value: label,
              label,
              note: 'Netherlands',
            }))}
          />
        </div>
      </Specimen>
    </Specimens>
  );
}

export function StepParts() {
  return (
    <>
      <Chapter id='step-pages' title='Page of steps'>
        <StepPages />
      </Chapter>
      <Chapter id='step-forms' title='Page with a form'>
        <StepForms />
      </Chapter>
      <Chapter id='ribbons' title='Ribbon'>
        <Ribbons />
      </Chapter>
      <Chapter id='ways' title='Ways to start'>
        <Ways />
      </Chapter>
    </>
  );
}
